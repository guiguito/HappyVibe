/**
 * Pre-compaction history, read from Pi's own session file. PURE + electron-free
 * so vitest can drive it (tests/history.test.ts).
 *
 * WHY the file and not an RPC: `get_messages` returns the LIVE context, so
 * everything compaction dropped is gone from it — the same reason the cost
 * ledger reads the file (calls.ts). The file keeps every entry.
 *
 * WHERE the boundary is: Pi writes a `compaction` entry carrying
 * `firstKeptEntryId`, and its own context rule (session-manager.js
 * buildContextEntries) is `[latest compaction] + entries from firstKeptEntryId
 * onward`. So the "earlier" region is exactly the leaf-path entries BEFORE
 * firstKeptEntryId of the LAST compaction. That is Pi's rule read back, not a
 * heuristic — and only the last compaction matters, because Pi ignores the
 * others.
 *
 * Both halves are rebuilt here. The in-context half used to come from
 * `get_messages`, but that RPC is the FIRST message a freshly spawned Pi has to
 * answer, so it absorbs the whole child boot (session load + extensions + MCP)
 * — measured at 1.35–2.86 s, 90%+ of every session restore. The file needs no
 * child at all. It also fixes a quiet bug: §9 removals are applied by the bridge
 * at the `context` event only, so `agent.state.messages` (what `get_messages`
 * returns) still holds removed messages; `filterMessages` below drops them.
 */

import { messageText, restoreItems, type RawMessage, type RestoreItem } from "./restore";
import { filterMessages, type AgentMessage, type MarkKey } from "../../pi-runtime/extensions/hv-context";

/** The bridge's marks entry type (happyvibe-bridge.ts CONTEXT_MARKS_TYPE). */
const CONTEXT_MARKS_TYPE = "hv-context-marks";

export interface FileEntry {
  type: string;
  id: string;
  parentId?: string | null;
  timestamp?: string;
  message?: RawMessage & { timestamp?: number };
  /** compaction only — the first entry Pi KEPT in live context. */
  firstKeptEntryId?: string;
  /** custom only. */
  customType?: string;
  data?: unknown;
  /** context_edit only — the entry it edits, and its new content (null = out of the context). */
  targetId?: string;
  replacement?: unknown;
}

export interface CompactionInfo {
  /** How many compactions are on the leaf path (only the last one bounds context). */
  count: number;
  firstKeptEntryId: string;
}

/**
 * Parse the session JSONL. Tolerant by design: the file is appended live, so the
 * last line can be torn mid-write — a bad line is skipped, never thrown (same
 * contract as EventLog.read and parseCalls).
 */
export function parseEntries(jsonl: string | null | undefined): FileEntry[] {
  if (!jsonl) return [];
  const out: FileEntry[] = [];
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const e = JSON.parse(raw) as FileEntry;
      if (e && typeof e.id === "string" && typeof e.type === "string") out.push(e);
    } catch {
      continue;
    }
  }
  return out;
}

/**
 * The active branch: walk `parentId` from the last entry back to the root, then
 * reverse. HappyVibe never forks (§9 removal is mark-based, non-destructive), so
 * in practice the file is linear — but the walk is the same few lines and stays
 * correct if a branch ever appears.
 */
export function leafPath(entries: FileEntry[]): FileEntry[] {
  if (entries.length === 0) return [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const path: FileEntry[] = [];
  const seen = new Set<string>(); // cycle guard — a malformed file must not hang
  let cur: FileEntry | undefined = entries[entries.length - 1];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path.reverse();
}

/**
 * §17 round 28: the user message a fork starts BEFORE — matched by Pi's own
 * `message.timestamp`, which the renderer carries as `piTs` (live from a user-role
 * `message_end`, restored from this file). `first`: nothing conversational precedes it,
 * so Pi would write no file — main opens a fresh session instead.
 */
export function userEntryAt(jsonl: string | null | undefined, piTs: number): { entryId: string; first: boolean } | null {
  const users = leafPath(parseEntries(jsonl)).filter((e) => e.type === "message" && e.message?.role === "user");
  const i = users.findIndex((e) => e.message?.timestamp === piTs);
  return i < 0 ? null : { entryId: users[i].id, first: i === 0 };
}

/** The LAST compaction on the path (the only one that bounds context), + a count. */
export function latestCompaction(path: FileEntry[]): CompactionInfo | null {
  let count = 0;
  let firstKeptEntryId: string | undefined;
  for (const e of path) {
    if (e.type !== "compaction") continue;
    count += 1;
    if (typeof e.firstKeptEntryId === "string") firstKeptEntryId = e.firstKeptEntryId;
  }
  return count > 0 && firstKeptEntryId ? { count, firstKeptEntryId } : null;
}

/** Newest `hv-context-marks` entry wins — it is a full snapshot of the kill-set. */
function marksOn(path: FileEntry[]): Set<MarkKey> {
  let marks = new Set<MarkKey>();
  for (const e of path) {
    if ((e.type === "custom" || e.type === "custom_message") && e.customType === CONTEXT_MARKS_TYPE) {
      const m = (e.data as { marks?: MarkKey[] } | undefined)?.marks;
      if (Array.isArray(m)) marks = new Set(m);
    }
  }
  return marks;
}

/**
 * Messages Pi took out of the conversation itself: a `context_edit` whose
 * replacement is null. Pi writes one for every attempt it retries (agent-session
 * `_omitRecoveryAttempt`) — the failed message stays in the file but the model
 * never reads it again, and a reopened transcript must not show it either: a
 * stream cut six times mid-answer came back as six half answers above the real
 * one. (§9 removals are HappyVibe's own marks, below, and are not these.)
 */
function omittedOn(path: FileEntry[]): Set<string> {
  const out = new Set<string>();
  for (const e of path) if (e.type === "context_edit" && e.replacement === null && typeof e.targetId === "string") out.add(e.targetId);
  return out;
}

/** Entries → the transcript items, §9 marks applied. */
function itemsOf(entries: FileEntry[], path: FileEntry[]): RestoreItem[] {
  const omitted = omittedOn(path);
  const messages = entries
    .filter((e) => e.type === "message" && e.message && !omitted.has(e.id))
    .map((e) => e.message as unknown as AgentMessage);
  return restoreItems(filterMessages(messages, marksOn(path)) as unknown as RawMessage[]);
}

/**
 * Where Pi's live context starts on the leaf path: index of `firstKeptEntryId`
 * of the LAST compaction, or 0 for a never-compacted session. Everything before
 * it is the "earlier" region, everything from it on is in the agent's context.
 *
 * -1 means the boundary is unusable (firstKeptEntryId not on the path).
 */
function contextStart(path: FileEntry[]): number {
  const compaction = latestCompaction(path);
  if (!compaction) return 0;
  return path.findIndex((e) => e.id === compaction.firstKeptEntryId);
}

/**
 * The pre-compaction transcript, for DISPLAY only. Empty when the session was
 * never compacted (nothing is missing, so there is nothing to load).
 *
 * Plan cards are dropped: the loaded region is explicitly marked as outside the
 * agent's context, and a PlanCard carries a live Implement button — a plan
 * that lands here is reached from the active-plan pill instead (§23).
 */
export function earlierItems(jsonl: string | null | undefined): RestoreItem[] {
  const path = leafPath(parseEntries(jsonl));
  const cut = contextStart(path);
  if (cut <= 0) return []; // never compacted, or firstKeptEntryId off-path — don't guess
  return itemsOf(path.slice(0, cut), path).filter((it) => it.kind !== "plan");
}

/**
 * The in-context transcript — what `get_messages` would return, read off the
 * file instead so a reopen never waits on the child.
 *
 * Pi's rule (session-manager.js buildContextEntries) is `[latest compaction] +
 * entries from firstKeptEntryId onward`; the compaction entry only yields a
 * `role:"compactionSummary"` message, which restoreItems drops anyway, so the
 * slice from firstKeptEntryId reproduces it exactly.
 */
export function contextItems(jsonl: string | null | undefined): RestoreItem[] {
  const path = leafPath(parseEntries(jsonl));
  const cut = contextStart(path);
  // cut < 0: compacted but the boundary is off-path. Pi keeps only what follows
  // the compaction entry, so do the same rather than replaying dropped history.
  const from = cut >= 0 ? cut : path.findLastIndex((e) => e.type === "compaction") + 1;
  return itemsOf(path.slice(from), path);
}

/** Round 30: every visible item, earlier half then in-context half. */
export function allItems(jsonl: string | null | undefined): RestoreItem[] {
  return [...earlierItems(jsonl), ...contextItems(jsonl)];
}

/** Round 30: the session's first user message (what an empty rename falls back to). */
export function firstUserText(jsonl: string | null | undefined): string | null {
  const first = allItems(jsonl).find((it) => it.kind === "user");
  return first && "text" in first && first.text ? first.text : null;
}

/**
 * Round 30: what the wand reads — the first request (500 chars), then the last six
 * user/assistant texts (600 chars each), oldest first. "" for an empty session.
 */
export function sessionDigest(jsonl: string | null | undefined): string {
  const texts = allItems(jsonl).filter((it): it is Extract<RestoreItem, { kind: "user" | "assistant" }> =>
    (it.kind === "user" || it.kind === "assistant") && !!it.text);
  if (texts.length === 0) return "";
  const first = texts.find((t) => t.kind === "user") ?? texts[0];
  const tail = texts.slice(-6).filter((t) => t !== first);
  return [first.text.slice(0, 500), ...tail.map((t) => `${t.kind === "user" ? "User" : "Agent"}: ${t.text.slice(0, 600)}`)].join("\n\n");
}

/**
 * Round 30: the last assistant message's text (what `session_status` reports), and the error
 * it ended with when Pi stopped on one (`stopReason: "error"` + `errorMessage`).
 */
export function lastAssistantText(jsonl: string | null | undefined): { text: string | null; error?: string } {
  const path = leafPath(parseEntries(jsonl));
  for (let i = path.length - 1; i >= 0; i--) {
    const m = path[i]!.message as (RawMessage & { stopReason?: string; errorMessage?: string }) | undefined;
    if (path[i]!.type !== "message" || m?.role !== "assistant") continue;
    const text = messageText(m.content).trim() || null;
    return m.stopReason === "error" && m.errorMessage ? { text, error: m.errorMessage } : { text };
  }
  return { text: null };
}

/** Round 30: user and assistant text, for `find_sessions`' content search. */
export function entriesText(jsonl: string | null | undefined): string {
  return allItems(jsonl)
    .map((it) => (it.kind === "user" || it.kind === "assistant" ? it.text : ""))
    .filter(Boolean)
    .join("\n");
}

/**
 * Is this session compacted, and how often? Scans lines rather than parsing all
 * of them — this runs on every session open, while earlierItems runs only when
 * the user asks for the history.
 */
export function compactionInfo(jsonl: string | null | undefined): CompactionInfo | null {
  if (!jsonl) return null;
  const lines = jsonl.split("\n").filter((l) => l.includes('"type":"compaction"'));
  if (lines.length === 0) return null;
  return latestCompaction(parseEntries(lines.join("\n")));
}

/**
 * The reason a compaction happened, from our own audit log. NOT in the session
 * file: Pi's `compaction` entry has no `reason` field — only the live
 * `compaction_end` event does, so main logs it (`context.compact`) and we join
 * back on `firstKeptEntryId`.
 *
 * `events` are the session's `context.compact` rows, already filtered by
 * EventLog.read({ type, sessionId }).
 *
 * ponytail: last match wins. Two compactions CAN share a firstKeptEntryId (seen
 * in a real session: entries 491 and 492 both pointed at 418), which makes the
 * join ambiguous; the newer reason is the better answer and the case is
 * cosmetic. Upgrade path = log the compaction entry id, once Pi exposes it on
 * the event.
 *
 * Null for any session compacted before this shipped — the bubble then simply
 * omits the reason rather than inventing one.
 */
export function compactionReason(
  events: { data?: Record<string, unknown> }[],
  firstKeptEntryId: string,
): string | null {
  let reason: string | null = null;
  for (const e of events) {
    if (e.data?.firstKeptEntryId !== firstKeptEntryId) continue;
    if (typeof e.data?.reason === "string") reason = e.data.reason;
  }
  return reason;
}
