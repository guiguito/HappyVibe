/**
 * PRD §17 round 30 — the session tools: names, descriptions and the one guidance line.
 * PURE, zero imports: read by the bridge (inside Pi), by the tool-weights builder and by tests.
 *
 * Every rule (same project, ownership, the running cap) is MAIN's (src/main/sessionTools.ts):
 * the bridge cannot know which project a session belongs to.
 */

/** Reads of this project's own sessions, or changes to what the sidebar shows: never ask. */
export const SESSION_SAFE = ["find_sessions", "open_session", "pin_session", "session_status", "read_session", "rename_session"] as const;
/** Start and message spend money and act: they ask, and plan mode / read-only runs block them. */
export const SESSION_WRITERS = ["start_session", "send_to_session"] as const;
export const SESSION_TOOLS: readonly string[] = [...SESSION_SAFE, ...SESSION_WRITERS];

const ID = "The session's id, or its first 8 characters as find_sessions prints them.";

export const SESSION_PARAM_DESCRIPTIONS = {
  ref: ID,
  query: "Words from the session's title or from what was said in it. Omit to list the most recent ones.",
  limit: "How many to return (at most 50, default 15).",
  title: "A 3 to 6 word name the user will recognise in the sidebar.",
  prompt: "The whole task. The new session does not see this conversation, so write it to stand alone.",
  message: "What to hand over. The session already has its own context.",
  pin: "Also pin it to the top of the project.",
  pinned: "false to unpin.",
  before: "Page back: only messages numbered below this.",
  readLimit: "How many messages (at most 100, default 40).",
} as const;

export const SESSION_TOOL_DESCRIPTIONS: Record<string, string> = {
  find_sessions: "List the other sessions of this project, newest first: id, title, when last used and state (working, needs you, idle, sleeping). Matches titles first, then what was said in them.",
  open_session: "Open one of this project's sessions in a tab for the user. Nothing is sent to it.",
  pin_session: "Pin one of this project's sessions to the top of the sidebar, or unpin it, without opening it.",
  start_session: "Start a new session in this project that works on its own, and return its id. It appears in the sidebar; the user can open and take it over.",
  send_to_session: "Hand work to another session of this project that already has the context. It runs after that session's current turn.",
  session_status: "The state and last reply of a session you started or sent work to.",
  read_session: "Read the transcript of a session you started, newest first, a page at a time.",
  rename_session: "Rename a session you started.",
};

/** Appended to the system prompt only while the eight tools are registered (§26: never name a missing tool). */
export const SESSIONS_GUIDANCE =
  "Use a sub-agent for a quick, bounded job whose answer you need in this turn. Use `start_session` for work the user will " +
  "want to follow, take over or keep; it does not see this conversation. Results do not come back on their own: check with " +
  "`session_status` when the user asks.";
