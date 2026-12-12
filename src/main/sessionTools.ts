/**
 * PRD §17 round 30 — the session tools' rules, PURE (no electron, no fs) so vitest drives
 * them directly. Main owns every rule (scope, ownership, cap): the bridge does not know
 * which project a session belongs to, and a gate on the untrusted-adjacent side is not a gate.
 */
import type { SessionMeta } from "./store";
import type { RestoreItem } from "./restore";

/** One cleaning rule for every name: trimmed, single-spaced, at most 80 characters. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** The running cap: an integer 1–8 (8 = the live-process cap), anything else → the default 3. */
export function clampSessionsMax(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return 3;
  return Math.min(8, Math.max(1, Math.round(n)));
}

export type SessionEnvelope =
  | { kind: "hv.session-find"; query?: string; limit: number }
  | { kind: "hv.session-open"; ref: string; pin: boolean }
  | { kind: "hv.session-pin"; ref: string; pinned: boolean }
  | { kind: "hv.session-start"; title: string; prompt: string; pin: boolean }
  | { kind: "hv.session-send"; ref: string; message: string }
  | { kind: "hv.session-status"; ref: string }
  | { kind: "hv.session-read"; ref: string; before?: number; limit: number }
  | { kind: "hv.session-rename"; ref: string; title: string };

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const lim = (v: unknown, dflt: number, max: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(1, Math.floor(v))) : dflt;

/** A key naming a place, at any depth — the model cannot name a project, so a payload that tries is refused. */
function namesAFolder(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  return Object.entries(v as Record<string, unknown>).some(([k, x]) => k === "workspaceId" || k === "folder" || namesAFolder(x));
}

/**
 * The bridge's blocking `input` envelope → a checked request, or null. Rebuilt field by field
 * (the scheduleEnvelopes rule): an extra field never reaches main's logic.
 */
export function parseSessionEnvelope(r: { method?: string; title?: string }): SessionEnvelope | null {
  if (r.method !== "input" || !r.title || !r.title.includes('"hv.session-')) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(r.title) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!p || typeof p !== "object" || namesAFolder(p)) return null;
  const ref = str(p.ref);
  switch (p.kind) {
    case "hv.session-find": {
      const q = str(p.query);
      return { kind: p.kind, ...(q ? { query: q } : {}), limit: lim(p.limit, 15, 50) };
    }
    case "hv.session-open":
      return ref ? { kind: p.kind, ref, pin: p.pin === true } : null;
    case "hv.session-pin":
      return ref ? { kind: p.kind, ref, pinned: p.pinned !== false } : null;
    case "hv.session-start": {
      const title = cleanTitle(typeof p.title === "string" ? p.title : "");
      const prompt = str(p.prompt);
      return title && prompt ? { kind: p.kind, title, prompt, pin: p.pin === true } : null;
    }
    case "hv.session-send": {
      const message = str(p.message);
      return ref && message ? { kind: p.kind, ref, message } : null;
    }
    case "hv.session-status":
      return ref ? { kind: p.kind, ref } : null;
    case "hv.session-read":
      return ref
        ? { kind: p.kind, ref, ...(typeof p.before === "number" && p.before > 0 ? { before: Math.floor(p.before) } : {}), limit: lim(p.limit, 40, 100) }
        : null;
    case "hv.session-rename": {
      const title = cleanTitle(typeof p.title === "string" ? p.title : "");
      return ref && title ? { kind: p.kind, ref, title } : null;
    }
    default:
      return null;
  }
}

/**
 * Same project: the project itself or one of its worktrees, exactly as the sidebar groups them.
 * `projectKey` must normalise (main passes `normPath(worktrees.projectOf(p))`) — never a raw compare.
 */
export function inProject(projectKey: (p: string) => string, caller: SessionMeta, s: SessionMeta): boolean {
  return projectKey(s.workspaceId) === projectKey(caller.workspaceId);
}

/** An archived session is the user's hidden one: only the session that started it may message or pin it. */
export function archivedRefusal(caller: SessionMeta, target: SessionMeta): string | null {
  return target.archived && target.startedBy !== caller.id
    ? `“${target.title}” is archived. Tell the user they can unarchive it under Show archived first.`
    : null;
}

/** The provenance line `provenance()` writes, removed — what an automatic name is built from. */
export function stripProvenance(text: string): string {
  return text.replace(/^(Started|Sent) by your session “[^”]*”:\n\n/, "");
}

/**
 * Create a session for `caller`, start it and send it the prompt. A failure after the create is
 * DISCARDED the way a delete removes a session (record, file, children, grants), so no ghost row
 * and no orphan file. Dependencies injected so the failure path is testable without electron.
 */
export async function startSessionWith(
  deps: {
    create: (workspaceId: string) => SessionMeta;
    update: (id: string, patch: Partial<SessionMeta>) => void;
    start: (meta: SessionMeta) => Promise<void>;
    prompt: (id: string, text: string) => Promise<void>;
    discard: (id: string) => Promise<void>;
    get: (id: string) => SessionMeta | undefined;
  },
  caller: SessionMeta,
  e: { title: string; prompt: string; pin: boolean },
): Promise<SessionMeta> {
  const meta = deps.create(caller.workspaceId);
  deps.update(meta.id, {
    title: e.title,
    titleSource: "user",
    startedBy: caller.id,
    ...(caller.model ? { model: caller.model } : {}),
    ...(caller.thinking ? { thinking: caller.thinking } : {}),
    ...(e.pin ? { pinnedAt: new Date().toISOString() } : {}),
  });
  try {
    await deps.start(deps.get(meta.id) ?? meta);
    await deps.prompt(meta.id, provenance("started", caller.title, e.prompt));
  } catch (err) {
    await deps.discard(meta.id).catch(() => {});
    throw err;
  }
  return deps.get(meta.id) ?? meta;
}

/**
 * A full id or a prefix of at least 8 characters, within `pool` (already scoped, caller removed).
 * Never "the first match": an ambiguous prefix lists every match.
 */
export function resolveRef(ref: string, pool: SessionMeta[]): { meta: SessionMeta } | { error: string } {
  const r = ref.trim().toLowerCase();
  const exact = pool.find((s) => s.id.toLowerCase() === r);
  if (exact) return { meta: exact };
  if (r.length < 8) return { error: "A session id needs at least its first 8 characters, as find_sessions prints them." };
  const hits = pool.filter((s) => s.id.toLowerCase().startsWith(r));
  if (hits.length === 1) return { meta: hits[0]! };
  if (hits.length > 1) return { error: `That id matches several sessions: ${hits.map((s) => `${s.id} (${s.title})`).join(", ")}. Use more characters.` };
  return { error: "No session of this project has that id — it may have been deleted. Use find_sessions to look it up." };
}

export type SessionState = "working" | "needs you" | "idle" | "sleeping";

export function sessionState(f: { busy: boolean; pending: number; alive: boolean }): SessionState {
  if (f.pending > 0) return "needs you";
  if (f.busy) return "working";
  return f.alive ? "idle" : "sleeping";
}

/**
 * Ownership. "full" = this session started it; "sent" = it only handed it work (status only —
 * the session is the user's and may hold unrelated things). Anything else is a refusal sentence.
 */
export function access(op: "status" | "read" | "rename", caller: SessionMeta, target: SessionMeta): "full" | "sent" | string {
  if (target.startedBy === caller.id) return "full";
  if (op === "status" && caller.sentTo?.includes(target.id)) return "sent";
  return op === "status"
    ? "You can only check on sessions you started or sent work to."
    : `You can only ${op === "read" ? "read" : "rename"} sessions you started. Tell the user they can open it themselves.`;
}

export function capRefusal(runningStarted: number, max: number): string | null {
  return runningStarted >= max
    ? `${runningStarted} ${runningStarted === 1 ? "session you started is" : "sessions you started are"} already running (the limit is ${max}). Wait for one to finish, or tell the user they can raise the limit in Built-in tools.`
    : null;
}

export function provenance(kind: "started" | "sent", callerTitle: string, text: string): string {
  return `${kind === "started" ? "Started" : "Sent"} by your session “${callerTitle}”:\n\n${text}`;
}

export const startedAnswer = (title: string, id: string): string =>
  `Started “${title}” (id ${id.slice(0, 8)}). It runs on its own and does not see this conversation. Check on it with session_status when the user asks.`;

export const sentAnswer = (title: string): string =>
  `Sent to “${title}”. It runs after its current turn, if one is in progress. Check on it with session_status when the user asks.`;

const when = (iso: string): string => iso.slice(0, 16).replace("T", " ");

export function renderFind(rows: Array<{ meta: SessionMeta; state: SessionState; worktree?: string }>): string {
  if (rows.length === 0) return "No sessions match.";
  return rows
    .map(({ meta, state, worktree }) =>
      [meta.id.slice(0, 8), meta.title, worktree, `last used ${when(meta.lastUsedAt ?? meta.updatedAt)}`, state]
        .filter(Boolean)
        .join(" · "))
    .join("\n");
}

export function renderStatus(
  s: { meta: SessionMeta; state: SessionState; lastReply: string | null; error?: string; costUsd?: number },
  level: "full" | "sent",
): string {
  const lines = [`“${s.meta.title}” (${s.meta.id.slice(0, 8)}) is ${s.state}. Last used ${when(s.meta.lastUsedAt ?? s.meta.updatedAt)}.`];
  if (s.error) lines.push(`Its last turn ended with an error: ${s.error.slice(0, 300)}`);
  if (level === "full" && typeof s.costUsd === "number" && s.costUsd > 0) lines.push(`Cost so far: $${s.costUsd.toFixed(2)}.`);
  lines.push(s.lastReply ? `Last reply:\n${s.lastReply.slice(0, 1500)}` : "No reply yet.");
  return lines.join("\n");
}

/** One item as a transcript line, tool results trimmed. */
function itemLine(it: RestoreItem): string | null {
  if (it.kind === "user") return `User: ${it.text}`;
  if (it.kind === "assistant") return `Agent: ${it.text}`;
  if (it.kind === "tool") {
    const a = it.args && typeof it.args === "object" ? (it.args as Record<string, unknown>) : {};
    const key = ["command", "path", "url", "query", "question", "prompt"].map((k) => a[k]).find((v) => typeof v === "string") as string | undefined;
    const res = it.result ? ` → ${it.result.slice(0, 300)}` : "";
    return `Tool ${it.toolName}${key ? ` (${key.slice(0, 200)})` : ""}${it.error ? " [error]" : ""}${res}`;
  }
  return null;
}

/**
 * Newest first, `limit` lines per page. Each line carries its index, and `before` pages back:
 * only lines with an index below it are returned.
 */
export function renderTranscriptPage(items: RestoreItem[], before: number | undefined, limit: number): string {
  const lines = items.map((it, i) => ({ i, line: itemLine(it) })).filter((x): x is { i: number; line: string } => x.line !== null);
  const pool = before === undefined ? lines : lines.filter((x) => x.i < before);
  const page = pool.slice(-limit).reverse();
  if (page.length === 0) return "Nothing earlier.";
  const more = pool.length > page.length ? `\n(Earlier messages: call read_session with before=${page[page.length - 1]!.i}.)` : "";
  return page.map((x) => `[${x.i}] ${x.line}`).join("\n") + more;
}

/** Every word of 3+ characters must appear, case-insensitive. A query with none matches nothing. */
export function contentMatches(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  if (words.length === 0) return false;
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
}

/** A send_to_session prompt names its target by TITLE (main knows it; the bridge has only the id). */
export function sessionPermissionSummary(p: Record<string, unknown>, titleOf: (ref: string) => string | undefined): string | null {
  if (p.tool !== "send_to_session" || typeof p.targetSessionId !== "string") return null;
  const title = titleOf(p.targetSessionId);
  if (!title) return null;
  // The bridge's summary is `<ref>: <message>`; the ref is the part being replaced by a name.
  const summary = typeof p.summary === "string" ? p.summary : "";
  const prefix = `${p.targetSessionId}: `;
  const message = typeof p.message === "string" ? p.message : summary.startsWith(prefix) ? summary.slice(prefix.length) : summary;
  return `“${title}”: ${message}`;
}

/** A session a session tool started spawns with the family OFF — no chains of sessions starting sessions. */
export function builtinsForSession<B extends { sessions: boolean }>(b: B, meta: SessionMeta | undefined): B {
  return meta?.startedBy ? { ...b, sessions: false } : b;
}

/**
 * `find_sessions`' content search, off the hot path: a raw-text prefilter refuses a file before
 * it is parsed (a session file can be megabytes), reads are async so the main thread yields
 * between files, and it stops as soon as `limit` sessions matched.
 */
export async function searchSessions(
  candidates: SessionMeta[],
  query: string,
  limit: number,
  io: { readRaw: (s: SessionMeta) => Promise<string | null>; textOf: (raw: string) => string },
): Promise<SessionMeta[]> {
  const hits: SessionMeta[] = [];
  for (const s of candidates) {
    if (hits.length >= limit) break;
    const raw = await io.readRaw(s);
    if (!raw || !contentMatches(raw, query)) continue;
    if (contentMatches(io.textOf(raw), query)) hits.push(s);
  }
  return hits;
}
