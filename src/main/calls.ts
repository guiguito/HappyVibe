/**
 * Per-API-call ledger, parsed from Pi's own session file. PURE + electron-free
 * so vitest can drive it (tests/calls.test.ts).
 *
 * WHY the session file and not the RPC: `get_messages` returns
 * `agent.state.messages` (rpc-mode.js:515) — the LIVE context, so everything
 * compaction dropped is gone from it. Pi's own `get_session_stats` instead
 * iterates the whole session file (agent-session.js getSessionStats), which is
 * why a ledger built from the file totals to exactly the number Pi reports,
 * before and after a compaction. Two sources would drift; there is one.
 *
 * Entry shape (verified against real session files, 2026-07-30):
 *   {type:"message", message:{role:"assistant", timestamp, provider, model,
 *     usage:{input,output,cacheRead,cacheWrite,cost:{input,output,cacheRead,
 *     cacheWrite,total}}}}
 * Round 27 (Pi 1.0): getSessionStats also sums three more shapes, and so does
 * this — a toolResult carrying `usage` (a tool that spends money itself), a
 * `{type:"usage", kind, provider, model, usage}` entry (cache_warm refreshes),
 * and a compaction/branch_summary entry carrying `usage` (the summary call).
 * Everything else — user messages, tool results without `usage`, model_change
 * and friends — is skipped.
 *
 * The `cost` numbers are Pi's, computed from a price table pinned at the
 * vendored pi-ai version (models.js calculateCost × models.generated.js). They
 * are an ESTIMATE and can diverge from a provider's invoice — most sharply when
 * that table prices cacheRead at 0 while the provider bills for cache hits, and
 * cache reads are the bulk of a coding agent's prompt tokens. That is why the
 * ledger keeps cacheRead/cacheWrite as their own columns instead of folding
 * them into one "input" figure: the divergence has to be visible to be
 * diagnosable.
 *
 * SCOPE: this function parses ONE session file. A sub-agent child is a separate
 * Pi process with its own session file — which, since 2026-08-22, is exactly
 * why its spend belongs in the same ledger rather than outside it: the one
 * source is "a Pi session file", and a child writes an ordinary one. See
 * sessionLedger.ts, which composes the parent's file with its children's, and
 * PRD §19.
 */

/**
 * How a call was paid for. Three states, not a boolean — a boolean forced
 * subscription calls into "priced: true" and rendered API-rate dollars the user
 * does not owe (see PLAN_PROVIDERS).
 *
 *  metered — billed per token; `cost` is the (estimated) amount owed.
 *  plan    — covered by a flat subscription; tokens are real, `cost` is NOT owed
 *            and is excluded from the total.
 *  unknown — burned tokens at a $0 rate because no price exists; $0.00 here
 *            means UNKNOWN, not free.
 */
export type Billing = "metered" | "plan" | "unknown";

/**
 * The four token classes Pi prices a call in — `usage.cost.{input,output,
 * cacheRead,cacheWrite}`, each computed from its own rate in the pinned table
 * (pi-ai models.js `calculateCost`).
 *
 * They exist as a list because `cost.total` alone CANNOT answer "do we know
 * what this cost?". A table that prices input and output but leaves `cacheRead`
 * at 0 produces a non-zero total, which the three-state rule below then reads
 * as fully `metered` — a confident dollar figure understated by the bulk of the
 * spend, since cache reads are most of a coding agent's prompt tokens. Measured
 * at this pin: **91 of the 340 input-priced OpenRouter models price cacheRead
 * at 0.** So the classification is per-component, and `unpriced` names the gap.
 */
export const COST_COMPONENTS = ["input", "output", "cacheRead", "cacheWrite"] as const;
export type CostComponent = (typeof COST_COMPONENTS)[number];

/**
 * Round 27: what a row is when it is not the model answering. Pi 1.0's getSessionStats sums
 * these too; the ledger read only assistant messages, so the pill stopped agreeing with Pi.
 */
export type CallKind = "image" | "cache-refresh" | "compaction" | "tool";

/**
 * Providers that are ALWAYS a flat subscription, so per-token dollars are
 * meaningless. These are the OAuth-ONLY ids in providers.ts OAUTH_PROVIDERS —
 * they never appear in BYOK_PROVIDERS, so the provider id alone classifies them
 * with certainty.
 *
 * `anthropic` is deliberately ABSENT: it is in BOTH lists (API key → metered,
 * "Claude" Pro/Max sign-in → plan) and the session file records only
 * provider:"anthropic". It is resolved by the caller — see planProvidersFor.
 *
 * Pi prices openai-codex models at full API rates ($1.25/$10 per Mtok for
 * gpt-5.1), which is why this list has to exist at all: without it a ChatGPT
 * subscription session reports several dollars of spend that was never charged.
 */
export const PLAN_PROVIDERS: ReadonlySet<string> = new Set(["openai-codex", "github-copilot", "google-ai-ultra"]);

/**
 * Providers that are a subscription sign-in AND accept an API key, so which one
 * paid can only be told from key presence. Upstream marks each of these
 * `isSubscription` while also offering them as a one-key catalog row — the
 * combination IS the rule, and `tests/provider-catalog.test.ts` re-derives it
 * from Pi's registry so a pin that adds a fourth fails there rather than
 * quietly billing a subscription as metered.
 *
 * `openai-codex` and `github-copilot` are absent because neither is resolvable:
 * codex offers no key at all, and Copilot's token is one HappyVibe never asks
 * for — both are unconditional above.
 */
export const KEY_RESOLVED_PLAN_PROVIDERS: readonly string[] = ["anthropic", "xai", "kimi-coding", "meta", "openai"];

/**
 * The plan-provider set for a given key configuration. `anthropic` and (since
 * the 2026-08-29 providers round) `xai`, `kimi-coding`, — with Pi 0.86.1 —
 * `meta` (Muse) and — with Pi 0.99 — `openai` (Sign in with ChatGPT) count as plan-billed
 * exactly when no API key is configured for them — with no key Pi falls back to
 * the subscription OAuth in auth.json (Claude Pro/Max, Grok/X, Kimi Code, Meta Muse, ChatGPT), so
 * those calls cost nothing per token. The set is exactly the providers upstream
 * marks `isSubscription` that ALSO accept a key; a sign-in that mints a metered
 * key (OpenRouter) is not one of them.
 *
 * ponytail: this reads key presence at QUERY time, not at call time, because the
 * session file does not record which auth resolved. Ceiling: a session billed
 * against an API key, viewed after that key is removed, is relabelled "plan".
 * Upgrade path = have the bridge stamp the resolved auth mode per call.
 */
export function planProvidersFor(keyStatus: Record<string, string | null>): ReadonlySet<string> {
  const s = new Set(PLAN_PROVIDERS);
  // Providers that are BOTH a subscription sign-in and a plain API key: with no
  // key, Pi falls back to the OAuth credential in auth.json and the tokens cost
  // nothing per call. `openrouter` is deliberately NOT here — its PKCE flow
  // mints a user-controlled key billed from OpenRouter credits, so it is
  // metered however it arrived, and calling it "plan" would hide real spend.
  for (const id of KEY_RESOLVED_PLAN_PROVIDERS) if (!keyStatus?.[id]) s.add(id);
  return s;
}

export interface ApiCall {
  /** ISO 8601, from Pi's epoch-ms `timestamp`. */
  ts: string;
  provider: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /**
   * Pi's `usage.cost.total`. Owed only when `billing` is "metered" — and a
   * FLOOR rather than the amount owed whenever `unpriced` is present.
   */
  cost: number;
  billing: Billing;
  /**
   * Token classes this call burned that the pinned table does not price, on an
   * otherwise-metered call. Absent in the common case, and absent when the
   * WHOLE call priced to zero — that is already `billing: "unknown"`.
   *
   * ponytail: a rate of exactly 0 is indistinguishable from "genuinely free",
   * and we do not try — no mainstream provider bills input while giving cache
   * reads away, so a 0 beside a priced input is a table gap in practice. The
   * copy says "not priced in this build's table", which is true either way.
   */
  unpriced?: readonly CostComponent[];
  /**
   * The sub-agent that made this call. Absent for the session's own calls —
   * which is how a reader tells a delegation's row from the session's.
   */
  agent?: string;
  /** Absent for a model reply. Set for a tool's own spend, a cache refresh or a compaction summary. */
  kind?: CallKind;
}

export interface LedgerTotal {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** USD estimate for METERED calls only — plan dollars are not owed. */
  cost: number;
  metered: number;
  /** Calls covered by a subscription — named, not silently priced. */
  plan: number;
  /** Calls whose price is unknown — surfaced, never silently summed as $0. */
  unknown: number;
  /**
   * Metered calls carrying at least one unpriced token class. They ARE summed
   * into `cost` — we owe at least that — which is exactly why the count has to
   * travel with it: without it the total reads as exact.
   */
  partial: number;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const tsOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) || 0 : num(v));
const strOr = (v: unknown, d: string): string => (typeof v === "string" ? v : d);

/**
 * The four shapes a Pi 1.0 session file bills in. A compaction entry names no model, so it is
 * priced under the session's last model — Pi summarises with the session model.
 * ponytail: an extension-driven compaction on another model would be mislabelled; Pi records
 * nothing better.
 */
function billedOf(
  entry: Record<string, unknown>,
  last: { provider: string; model: string },
): { ts: number; provider: string; model: string; usage: Record<string, unknown>; kind?: CallKind } | null {
  const m = entry.type === "message" ? (entry.message as Record<string, unknown> | undefined) : undefined;
  if (m?.role === "assistant") {
    return { ts: num(m.timestamp), provider: strOr(m.provider, "?"), model: strOr(m.model, "?"), usage: (m.usage ?? {}) as Record<string, unknown> };
  }
  if (m?.role === "toolResult" && m.usage) {
    const d = (m.details ?? {}) as Record<string, unknown>;
    return {
      ts: num(m.timestamp), provider: strOr(d.provider, "?"), model: strOr(d.model, strOr(m.toolName, "?")),
      usage: m.usage as Record<string, unknown>, kind: m.toolName === "generate_image" ? "image" : "tool",
    };
  }
  if (entry.type === "usage" && entry.usage) {
    return {
      ts: tsOf(entry.timestamp), provider: strOr(entry.provider, "?"), model: strOr(entry.model, "?"),
      usage: entry.usage as Record<string, unknown>, kind: entry.kind === "cache_warm" ? "cache-refresh" : "tool",
    };
  }
  if ((entry.type === "compaction" || entry.type === "branch_summary") && entry.usage) {
    return { ts: tsOf(entry.timestamp), ...last, usage: entry.usage as Record<string, unknown>, kind: "compaction" };
  }
  return null;
}

/**
 * Parse a Pi session file's JSONL into the call ledger. Tolerant by design: the
 * file is appended live, so the last line can be torn mid-write — a bad line is
 * skipped, never thrown (same contract as EventLog.read).
 */
export function parseCalls(
  jsonl: string | null | undefined,
  planProviders: ReadonlySet<string> = PLAN_PROVIDERS,
  agent?: string,
): ApiCall[] {
  if (!jsonl) return [];
  const calls: ApiCall[] = [];
  let last = { provider: "?", model: "?" };
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue; // torn tail or a line Pi wrote in a shape we don't know
    }
    const b = billedOf(entry, last);
    if (!b) continue;
    if (!b.kind) last = { provider: b.provider, model: b.model };

    const usage = b.usage;
    const input = num(usage.input);
    const output = num(usage.output);
    const cacheRead = num(usage.cacheRead);
    const cacheWrite = num(usage.cacheWrite);
    const costs = (usage.cost ?? {}) as Record<string, unknown>;
    const cost = num(costs.total);
    const tokens = input + output + cacheRead + cacheWrite;
    const provider = b.provider;
    const burned: Record<CostComponent, number> = { input, output, cacheRead, cacheWrite };
    // Plan wins over everything: a subscription call's dollars are wrong
    // whether Pi computed them (openai-codex, API rates) or zeroed them
    // (github-copilot). Otherwise tokens-at-$0 means the price is unknown; no
    // tokens at all really was free (an aborted or empty turn).
    const billing: Billing = planProviders.has(provider)
      ? "plan"
      : cost === 0 && tokens > 0
        ? "unknown"
        : "metered";
    // Per-component, and ONLY for metered: a plan call's arithmetic is not
    // shown at all, and an `unknown` call is already fully flagged.
    //
    // `typeof === "number"` is load-bearing, not defensive noise: if a Pi pin
    // ever stops writing the per-component breakdown, an absent field would
    // read as 0 and flag EVERY class on EVERY call as unpriced. Missing means
    // "cannot tell", which is the current behaviour, not "free".
    const unpriced =
      billing === "metered"
        ? COST_COMPONENTS.filter((k) => burned[k] > 0 && typeof costs[k] === "number" && costs[k] === 0)
        : [];
    calls.push({
      ts: new Date(b.ts).toISOString(),
      provider,
      model: b.model,
      input,
      output,
      cacheRead,
      cacheWrite,
      cost,
      billing,
      ...(unpriced.length ? { unpriced } : {}),
      ...(agent ? { agent } : {}),
      ...(b.kind ? { kind: b.kind } : {}),
    });
  }
  return calls;
}

export function ledgerTotal(calls: ApiCall[]): LedgerTotal {
  const t: LedgerTotal = {
    calls: calls.length, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0,
    metered: 0, plan: 0, unknown: 0, partial: 0,
  };
  for (const c of calls) {
    // Tokens are real whoever pays for them.
    t.input += c.input;
    t.output += c.output;
    t.cacheRead += c.cacheRead;
    t.cacheWrite += c.cacheWrite;
    t[c.billing] += 1;
    // Only metered dollars are owed. A plan call's cost is Pi's API-rate
    // arithmetic on a flat subscription — adding it would invent spend.
    if (c.billing === "metered") {
      t.cost += c.cost;
      if (c.unpriced?.length) t.partial += 1;
    }
  }
  return t;
}
