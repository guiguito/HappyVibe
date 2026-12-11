import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { ledgerTotal, parseCalls, PLAN_PROVIDERS, planProvidersFor } from "../src/main/calls";
import { readSessionFile } from "../src/main/store";

// Line shapes are copied from a real Pi session file (verified 2026-07-30 against
// ~/Library/Application Support/HappyVibe/sessions/*.jsonl): every entry is
// {type, ...} and a billed API call is type:"message" with message.role
// "assistant", carrying timestamp/provider/model + the full usage breakdown.
const line = (o: unknown): string => JSON.stringify(o);

const assistant = (over: Record<string, unknown> = {}): string =>
  line({
    type: "message",
    message: {
      role: "assistant",
      timestamp: 1785395073769,
      provider: "openrouter",
      model: "z-ai/glm-5.2",
      usage: {
        input: 1000,
        output: 200,
        cacheRead: 9000,
        cacheWrite: 0,
        totalTokens: 10200,
        cost: { input: 0.00088, output: 0.00056, cacheRead: 0.00151, cacheWrite: 0, total: 0.00295 },
      },
      ...over,
    },
  });

describe("parseCalls", () => {
  test("extracts one call per assistant message, in file order", () => {
    const jsonl = [
      line({ type: "session", sessionId: "s1" }),
      line({ type: "message", message: { role: "user", timestamp: 1, content: [] } }),
      assistant(),
      line({ type: "message", message: { role: "toolResult", timestamp: 2, toolName: "read" } }),
      assistant({ timestamp: 1785395999999, usage: { input: 5, output: 7, cacheRead: 0, cacheWrite: 3, totalTokens: 15, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 4, total: 7 } } }),
      line({ type: "model_change" }),
    ].join("\n");

    const calls = parseCalls(jsonl);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({
      ts: "2026-07-30T07:04:33.769Z",
      provider: "openrouter",
      model: "z-ai/glm-5.2",
      input: 1000,
      output: 200,
      cacheRead: 9000,
      cacheWrite: 0,
      cost: 0.00295,
      billing: "metered",
    });
    expect(calls[1].ts).toBe("2026-07-30T07:19:59.999Z");
    expect(calls[1].cacheWrite).toBe(3);
    expect(calls[1].cost).toBe(7);
  });

  test("a call with tokens but zero cost is UNKNOWN, not free", () => {
    // The real hv-nvidia-cloud case: modelsJson wrote no `cost`, so Pi's
    // provider-composer defaulted every rate to 0 and billed 60k tokens at $0.
    const jsonl = assistant({
      provider: "hv-nvidia-cloud",
      usage: {
        input: 60023, output: 74, cacheRead: 0, cacheWrite: 0, totalTokens: 60097,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
    const [call] = parseCalls(jsonl);
    expect(call.billing).toBe("unknown");
    expect(call.cost).toBe(0);
  });

  test("a genuinely free call (no tokens at all) is metered, not unknown", () => {
    const jsonl = assistant({
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    });
    expect(parseCalls(jsonl)[0].billing).toBe("metered");
  });

  /**
   * The defect this three-state model exists to kill. `openai-codex` is a flat
   * ChatGPT subscription (OAuth-only — providers.ts OAUTH_PROVIDERS, absent from
   * BYOK_PROVIDERS), but Pi prices its models at full API rates ($1.25/$10 per
   * Mtok for gpt-5.1). A boolean `priced` flag called that "priced: true" and
   * rendered dollars the user does not owe.
   */
  describe("plan-billed providers", () => {
    test("a subscription provider is 'plan' even though Pi computed a cost", () => {
      const jsonl = assistant({
        provider: "openai-codex",
        model: "gpt-5.1",
        usage: { input: 346000, output: 12000, cacheRead: 25300000, cacheWrite: 0, cost: { total: 4.22 } },
      });
      const [call] = parseCalls(jsonl);
      expect(call.billing).toBe("plan");
      // Tokens are still real and still shown; the dollars are not owed.
      expect(call.input).toBe(346000);
      expect(call.cost).toBe(4.22);
    });

    test("github-copilot is 'plan', not 'unknown' — zero rates there are a fact", () => {
      const jsonl = assistant({
        provider: "github-copilot",
        model: "claude-sonnet-4.5",
        usage: { input: 5000, output: 200, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
      });
      expect(parseCalls(jsonl)[0].billing).toBe("plan");
    });

    test("PLAN_PROVIDERS holds only the OAuth-ONLY ids — never ambiguous anthropic", () => {
      expect([...PLAN_PROVIDERS].sort()).toEqual(["github-copilot", "google-ai-ultra", "openai-codex"]);
      expect(PLAN_PROVIDERS.has("anthropic")).toBe(false);
    });

    test("caller-supplied plan providers extend the set (anthropic via OAuth)", () => {
      const jsonl = assistant({ provider: "anthropic", model: "claude-opus-4.6", usage: { input: 100, output: 10, cacheRead: 0, cacheWrite: 0, cost: { total: 2.5 } } });
      expect(parseCalls(jsonl)[0].billing).toBe("metered");
      expect(parseCalls(jsonl, new Set(["anthropic"]))[0].billing).toBe("plan");
    });
  });
});

/**
 * anthropic is in BOTH BYOK_PROVIDERS (API key -> metered) and OAUTH_PROVIDERS
 * ("Claude" subscription -> plan), and the session file records only
 * provider:"anthropic". Absence of a key is the only signal main has.
 */
describe("planProvidersFor", () => {
  test("no anthropic key -> anthropic billed via the Claude subscription", () => {
    const s = planProvidersFor({ anthropic: null, openai: "stored", deepseek: null, google: null, openrouter: null });
    expect(s.has("anthropic")).toBe(true);
    expect(s.has("openai-codex")).toBe(true);
  });

  test("an anthropic key present -> metered, keep dollars", () => {
    for (const src of ["env", "stored"] as const) {
      const s = planProvidersFor({ anthropic: src, openai: null, deepseek: null, google: null, openrouter: null });
      expect(s.has("anthropic")).toBe(false);
      // The OAuth-only ids are unconditional.
      expect(s.has("github-copilot")).toBe(true);
    }
  });

  test("always includes the unconditional plan providers", () => {
    const s = planProvidersFor({} as never);
    expect(s.has("openai-codex")).toBe(true);
    expect(s.has("github-copilot")).toBe(true);
  });

  // 2026-08-29 providers round: xAI ships OAuth (Grok/X subscription) BESIDE a
  // plain XAI_API_KEY, so it is the second provider after anthropic that is
  // both BYOK and plan — same key-presence resolution, same known ceiling.
  test("no xai key -> xai billed via the Grok/X subscription", () => {
    expect(planProvidersFor({ xai: null }).has("xai")).toBe(true);
  });

  test("an xai key present -> metered, keep dollars", () => {
    for (const src of ["env", "stored"] as const) {
      expect(planProvidersFor({ xai: src }).has("xai")).toBe(false);
    }
  });

  test("no kimi key -> kimi-coding billed via the Kimi Code subscription", () => {
    expect(planProvidersFor({ "kimi-coding": null }).has("kimi-coding")).toBe(true);
    expect(planProvidersFor({ "kimi-coding": "stored" }).has("kimi-coding")).toBe(false);
  });

  test("openrouter OAuth mints a METERED key — never plan", () => {
    // The PKCE flow mints a user-controlled key billed from OpenRouter credits.
    // Treating it as plan would hide real spend, the inverse of the openai-codex
    // defect this whole set exists to prevent.
    expect(planProvidersFor({ openrouter: null }).has("openrouter")).toBe(false);
    expect(planProvidersFor({ openrouter: "stored" }).has("openrouter")).toBe(false);
  });
});

describe("ledgerTotal billing split", () => {
  test("plan calls are counted and their tokens summed, but never their dollars", () => {
    const calls = parseCalls([
      assistant({ usage: { input: 100, output: 10, cacheRead: 0, cacheWrite: 0, cost: { total: 0.5 } } }),
      assistant({ provider: "openai-codex", usage: { input: 200, output: 20, cacheRead: 5, cacheWrite: 0, cost: { total: 9.99 } } }),
      assistant({ provider: "hv-x", usage: { input: 300, output: 30, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } }),
    ].join("\n"));

    const t = ledgerTotal(calls);
    // Dollars: ONLY the metered call. 9.99 is not owed; 0 is not known.
    expect(t.cost).toBe(0.5);
    expect(t.calls).toBe(3);
    expect(t.metered).toBe(1);
    expect(t.plan).toBe(1);
    expect(t.unknown).toBe(1);
    // Tokens are real regardless of who pays.
    expect(t.input).toBe(600);
    expect(t.output).toBe(60);
    expect(t.cacheRead).toBe(5);
  });

  test("an all-plan session totals to $0 owed with zero unknowns", () => {
    const calls = parseCalls(assistant({ provider: "github-copilot", usage: { input: 9, output: 9, cacheRead: 0, cacheWrite: 0, cost: { total: 3 } } }));
    const t = ledgerTotal(calls);
    expect(t.cost).toBe(0);
    expect(t.plan).toBe(1);
    expect(t.unknown).toBe(0);
  });

  // The partial-price bug, fixed 2026-09-19. Before it, `cost.total > 0` was
  // taken as "fully priced", so a call whose cache reads priced to zero rendered
  // a confident figure understated by the bulk of its spend. Measured at this
  // pin: 91 of the 340 input-priced OpenRouter models price cacheRead at 0.
  test("a metered call with an unpriced token class names it, and the total is a floor", () => {
    const [call] = parseCalls(
      assistant({
        provider: "openrouter",
        usage: {
          input: 2000, output: 500, cacheRead: 80000, cacheWrite: 0,
          cost: { input: 0.004, output: 0.008, cacheRead: 0, cacheWrite: 0, total: 0.012 },
        },
      }),
    );
    expect(call!.billing).toBe("metered"); // we DO owe something — not "unknown"
    expect(call!.unpriced).toEqual(["cacheRead"]);
    expect(ledgerTotal([call!]).partial).toBe(1);
    // cacheWrite priced at 0 is NOT flagged: it burned no tokens.
    expect(call!.unpriced).not.toContain("cacheWrite");
  });

  test("a fully priced call carries no unpriced marker", () => {
    const [call] = parseCalls(
      assistant({
        usage: {
          input: 100, output: 10, cacheRead: 50, cacheWrite: 0,
          cost: { input: 1, output: 2, cacheRead: 3, cacheWrite: 0, total: 6 },
        },
      }),
    );
    expect(call!.unpriced).toBeUndefined();
    expect(ledgerTotal([call!]).partial).toBe(0);
  });

  // The guard that matters on a pin bump: if Pi ever stops writing the
  // per-component breakdown, an absent field must read as "cannot tell", never
  // as "free" — otherwise every class on every call flags as unpriced.
  test("a cost object with only a total flags nothing", () => {
    const [call] = parseCalls(
      assistant({ usage: { input: 100, output: 10, cacheRead: 50, cacheWrite: 0, cost: { total: 6 } } }),
    );
    expect(call!.billing).toBe("metered");
    expect(call!.unpriced).toBeUndefined();
  });

  // A whole-call zero was already `unknown`; it must not ALSO carry the partial
  // marker, or the panel shows both warnings for one call.
  test("a fully unpriced call stays unknown and is not marked partial", () => {
    const [call] = parseCalls(
      assistant({
        provider: "hv-x",
        usage: {
          input: 100, output: 10, cacheRead: 0, cacheWrite: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      }),
    );
    expect(call!.billing).toBe("unknown");
    expect(call!.unpriced).toBeUndefined();
    expect(ledgerTotal([call!]).partial).toBe(0);
  });

  test("an empty ledger splits to zeroes", () => {
    expect(ledgerTotal([])).toEqual({
      calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, metered: 0, plan: 0, unknown: 0,
      partial: 0,
    });
  });

  test("survives torn lines, blank lines, and missing usage without throwing", () => {
    const jsonl = [
      "",
      '{"type":"message","message":{"role":"assis',           // torn tail (crash mid-append)
      line({ type: "message", message: { role: "assistant", timestamp: 5 } }), // no usage
      assistant(),
      "   ",
    ].join("\n");
    const calls = parseCalls(jsonl);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ input: 0, output: 0, cost: 0, provider: "?", model: "?" });
  });

  test("non-finite numbers are coerced to 0 rather than poisoning the total", () => {
    const jsonl = assistant({
      usage: { input: Number.NaN, output: 10, cacheRead: null, cacheWrite: 0, cost: { total: "1.5" } },
    });
    const [call] = parseCalls(jsonl);
    expect(call.input).toBe(0);
    expect(call.cacheRead).toBe(0);
    expect(call.output).toBe(10);
    expect(call.cost).toBe(0);
  });

  test("empty input yields no calls", () => {
    expect(parseCalls("")).toEqual([]);
    expect(parseCalls(null)).toEqual([]);
  });
});

describe("ledgerTotal", () => {
  test("sums every column across mixed billing", () => {
    const calls = parseCalls([
      assistant(),
      assistant({ provider: "hv-nvidia-cloud", usage: { input: 500, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } }),
    ].join("\n"));

    expect(ledgerTotal(calls)).toEqual({
      calls: 2,
      input: 1500,
      output: 205,
      cacheRead: 9000,
      cacheWrite: 0,
      cost: 0.00295,
      metered: 1,
      plan: 0,
      unknown: 1,
      partial: 0,
    });
  });
});

// piSessionFile is Pi-reported — treated as untrusted, exactly like
// deleteSessionFile (store.ts). A read must never escape the session dir.
describe("readSessionFile confinement", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-calls-"));
  const sessions = path.join(tmp, "sessions");
  fs.mkdirSync(sessions);
  fs.writeFileSync(path.join(sessions, "ok.jsonl"), "hello");
  const secret = path.join(tmp, "secret.txt");
  fs.writeFileSync(secret, "TOP SECRET");
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test("reads a file inside the session dir", () => {
    expect(readSessionFile(sessions, path.join(sessions, "ok.jsonl"))).toBe("hello");
  });

  test("refuses an absolute path outside the session dir", () => {
    expect(readSessionFile(sessions, secret)).toBeNull();
  });

  test("refuses a traversal that escapes the session dir", () => {
    expect(readSessionFile(sessions, path.join(sessions, "..", "secret.txt"))).toBeNull();
  });

  test("refuses the session dir itself (prefix match must not accept it)", () => {
    expect(readSessionFile(sessions, sessions)).toBeNull();
  });

  test("refuses a sibling dir sharing the session dir's name prefix", () => {
    const evil = path.join(tmp, "sessions-evil");
    fs.mkdirSync(evil, { recursive: true });
    fs.writeFileSync(path.join(evil, "x.jsonl"), "nope");
    expect(readSessionFile(sessions, path.join(evil, "x.jsonl"))).toBeNull();
  });

  test("a missing or undefined file is null, not a throw", () => {
    expect(readSessionFile(sessions, path.join(sessions, "gone.jsonl"))).toBeNull();
    expect(readSessionFile(sessions, undefined)).toBeNull();
  });
});

describe("round 27 — the three other shapes Pi's getSessionStats sums", () => {
  const usage = { input: 10, output: 1290, cacheRead: 0, cacheWrite: 0, totalTokens: 1300, cost: { input: 0.0000025, output: 0.001935, cacheRead: 0, cacheWrite: 0, total: 0.0019375 } };

  test("a tool result carrying usage is an Image row, named by its details", () => {
    const jsonl = [
      assistant(),
      line({ type: "message", message: { role: "toolResult", timestamp: 1785395100000, toolName: "generate_image", usage, details: { provider: "openrouter", model: "google/gemini-3.1-flash-lite-image" } } }),
    ].join("\n");
    const calls = parseCalls(jsonl);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ provider: "openrouter", model: "google/gemini-3.1-flash-lite-image", output: 1290, cost: 0.0019375, billing: "metered", kind: "image" });
  });

  test("a tool result WITHOUT usage is still skipped", () => {
    expect(parseCalls(line({ type: "message", message: { role: "toolResult", timestamp: 2, toolName: "read" } }))).toEqual([]);
  });

  test("a cache_warm usage entry is a Cache refresh row with an ISO timestamp", () => {
    const calls = parseCalls(line({ type: "usage", timestamp: "2026-10-08T10:00:00.000Z", kind: "cache_warm", provider: "anthropic", model: "claude-sonnet-4-5", usage }));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ ts: "2026-10-08T10:00:00.000Z", provider: "anthropic", kind: "cache-refresh" });
  });

  test("a compaction entry with usage is a Compaction row, priced under the session's last model", () => {
    const jsonl = [assistant(), line({ type: "compaction", timestamp: "2026-10-08T11:00:00.000Z", summary: "…", usage })].join("\n");
    const calls = parseCalls(jsonl);
    expect(calls[1]).toMatchObject({ provider: "openrouter", model: "z-ai/glm-5.2", kind: "compaction" });
  });

  test("a pre-1.0 compaction entry (no usage) adds nothing", () => {
    expect(parseCalls(line({ type: "compaction", timestamp: "2026-07-05T00:00:00.000Z", summary: "…" }))).toEqual([]);
  });

  test("a plan provider's refresh is plan, not dollars", () => {
    const calls = parseCalls(line({ type: "usage", timestamp: "2026-10-08T10:00:00.000Z", kind: "cache_warm", provider: "openai-codex", model: "gpt-5.5", usage }));
    expect(calls[0].billing).toBe("plan");
  });
});
