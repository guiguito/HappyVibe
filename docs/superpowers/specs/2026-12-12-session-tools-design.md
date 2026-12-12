# Sessions in HappyVibe: naming, pinning and session tools

How HappyVibe names and pins sessions, and how it gives each session a small set of tools to find, open, start, message, follow, rename and pin the user's other sessions in the same project.

**Why.** Running work in another session today means creating it by hand, writing the prompt again and keeping track of it yourself. A session is better than a sub-agent when you want to follow the work fully and step in: it has its own transcript, its own permission prompts, it survives the chat that started it, and you can take it over. Sub-agents give less control. Finding and reopening a previous session is painful too. So a session can now do the session housekeeping for you, and the sidebar gets pins.

Adapted from Claude Deblock's design (its `spikes/agui-desk`). What HappyVibe does not need from it is listed in §7.

| Topic | Main files |
|---|---|
| Session record, names, pins | `src/main/store.ts` (`SessionMeta`, `SessionIndex`), `src/main/ipc.ts` (`hv:rename-session`, `maybeTitle`) |
| AI titles and the wand | `src/main/titles.ts` |
| Sidebar order, rows, pins | `src/renderer/src/sessionOrder.ts`, `src/renderer/src/components/Sidebar.tsx`, `TabStrip.tsx` |
| Session tools (bridge side) | `pi-runtime/extensions/happyvibe-bridge.ts` (registration), `hv-rules.ts` (`SAFE_TOOLS`), `hv-plan.ts`, `hv-readonly.ts` |
| Session tools (main side) | a new `src/main/sessionTools.ts` (envelope parser and answers, the `scheduleEnvelopes.ts` shape) |
| Tool card, marker | `src/renderer/src/components/ToolCard.tsx`, `Transcript.tsx`, `fork.ts` (the marker pattern) |
| Settings | `src/main/config.ts` (`builtinTools`), `BuiltinToolsBlock.tsx`, `toolSwitches.ts` |

---

## 1. What a session is

- **Identity.** HappyVibe owns the session id (`SessionIndex.create`, a UUID) and it never changes. Pi's session file is a field on it (`piSessionFile`). A fork or a duplicate is a **new** session with `forkedFrom`; nothing ever moves from one id to another, so names, pins and links stay put without an alias map.
- **Project.** A session's project is `worktrees.projectOf(workspaceId)`: the workspace itself, or the workspace a worktree belongs to. A project and its worktrees are one scope, exactly as the sidebar groups them.
- **History.** The session file is the source for everything read after the fact: the transcript (`history.ts`), the last reply, the cost (the §19 ledger).

---

## 2. Naming

### Where a name comes from

| Priority | Source | Stored as |
|---|---|---|
| 1 | **The user's name** (rename), or a name given by `start_session` / `rename_session` | `titleSource: "user"` |
| 2 | **The AI title**, generated once after the first exchange | `titleSource: "model"` |
| 3 | **The first message**, truncated, until the AI title lands | `titleSource: "fallback"` |

- **A user's name always wins.** The AI title only ever replaces a `"fallback"` title, and is dropped if the session was renamed while the call ran.
- The AI title is a one-shot `pi -p --no-session` call on the §19 title model (`titles.ts`). Its answer is cleaned up (last line, quotes and final period stripped, at most 80 characters). The **AI chat titles** switch (§19) turns it off.

### Renaming

| Where | How |
|---|---|
| Sidebar row | Double-click the title, edit inline. Enter or blur saves, Escape cancels. |
| Tab | Right-click → Rename. Renames the session everywhere. |

- **An empty name gives the automatic name back.** The session returns to `titleSource: "fallback"` with its first message as the title, and a new AI title is generated if the switch is on. Today an empty name becomes "Untitled"; that goes.
- **Names are cleaned the same way everywhere**: trimmed, runs of spaces collapsed to one, cut at 80 characters. That applies to the rename field, `start_session` and `rename_session`.

### The wand

A wand button next to both rename fields suggests a name from the **whole** session: its first request plus its latest turns, read from the session file, 3 to 7 words describing what the session is about **now**. The suggestion fills the field, selected; nothing is saved until the user confirms.

- It uses the same one-shot path and the same title model as the AI title, and logs the call the same way (`assistant.oneshot`, tokens, never dollars).
- It works whether or not **AI chat titles** is on: that switch stops the call that fires unasked, and the wand only fires on a click.
- No configured model, no wand.

### Naming by a session's tools

- `start_session` **requires** a 3 to 6 word title, saved as `titleSource: "user"` (the way a schedule names its runs), so AI naming never replaces it.
- `rename_session` renames a session this session **started** (§4 rules).

---

## 3. Pinning

### What the user sees

- A **pin icon** beside the trash on a sidebar row's hover, and **Pin to top / Unpin** in the tab's right-click menu.
- Pinned sessions sit at the top of their project, **newest pin first**, with a 📌 mark that stays visible at rest (where the age would be).
- Order in a project: **pinned** (newest pin first), then **running**, then **most recently used**.
- A **folded project still shows its pinned sessions.**

### How it works

- Stored on the session: `pinnedAt?: string` (ISO time), additive, absent means not pinned. Pins are per project by construction, because sessions are.
- **Archive and delete unpin.**
- `pin_session` pins or unpins without opening; `open_session` can pin while it opens.

---

## 4. Session tools

Every session gets eight tools that act on the **other sessions of its own project**. The model sees them as ordinary tools.

### How they reach the model

- The bridge registers them, like the `schedule_*` tools, and each call travels to main as a **blocking** `hv.session-*` envelope over `ctx.ui.input`. Main always answers, with an error string on failure.
- **Main enforces every rule.** The bridge does not know which project a session belongs to, so scope and ownership checks live in main, never in the bridge.
- An error is written **for the model**: it says what to do next ("Tell the user they can …").
- The tool descriptions plus a short guidance line in the system prompt say when to use which: a sub-agent for a quick, bounded job whose answer comes back into this turn; a new session for work the user will want to follow, take over or keep.

### Ids

One kind of id: the **session id**, or its first 8 characters as `find_sessions` prints them. A prefix that matches more than one session is refused, with the matches listed.

### The tools

| Tool | Input | Does |
|---|---|---|
| `find_sessions` | query, limit (≤ 50, default 15) | Lists the sessions of this project. Matches the title first, then words said in the session (a search over the session files, 3+ characters). Returns id, title, worktree (when not the project root), last used, state: `working`, `needs you`, `idle`, `sleeping`. Leaves out the calling session and archived sessions. |
| `open_session` | session, pin | Opens the session in a tab for the user, focused. **Nothing is sent to it.** `pin: true` also pins it. |
| `pin_session` | session, pinned | Pins, or with `pinned: false` unpins, without opening. |
| `start_session` | title, prompt, pin | Creates a new session in the caller's own folder, sends it the prompt, and returns its id. It runs on its own: no tab opens. It **does not see the caller's conversation**, so the prompt must stand alone. |
| `send_to_session` | session, message | Hands work to an existing session **that already has the context**. Runs as a new turn, or waits for the turn in progress to end. Wakes a sleeping session. |
| `session_status` | session | State, title, last used, the last reply (1,500 characters), an error if the last turn ended in one, and (for a started session) its cost so far. |
| `read_session` | session, before, limit (≤ 100, default 40) | Paged transcript, newest first: messages, tool calls with their key input, trimmed results, questions asked. Read from the session file. |
| `rename_session` | session, title | Renames a session this session started. |

### What "state" means

All derived from what main already tracks, nothing stored:

| State | From |
|---|---|
| `working` | a turn is in flight (`activity.isBusy`) |
| `needs you` | a permission or ask-user prompt is waiting (`pendingPrompts`) |
| `idle` | the process is up, no turn |
| `sleeping` | no process (hibernated or never opened since launch) |

### Who may do what

| Rule | Why |
|---|---|
| **Same project only.** Every tool sees only sessions whose project is the caller's. No tool takes a folder. | A session can't reach into another project, and bypass is resolved per project, so caller and target always share one permission setting. Mirrors the schedule tools, where the model cannot name a workspace at all. |
| **Ownership.** `read_session` and `rename_session` accept only sessions this session **started**. `session_status` accepts sessions it started **or sent work to**. | A session can't read or rename the user's other sessions by guessing ids. |
| **Sent ≠ started.** A session that was only *sent* work stays the user's: it keeps its own tools, shows no "Started from", `rename_session` and `read_session` refuse it, and `session_status` gives only its state and last reply. | It belongs to the user, and it may hold unrelated things. |
| **No nesting.** A session made by `start_session` gets none of the eight tools: its spawn turns the family off. Sub-agents never get them either (a child loads only the guard). | Stops chains of sessions starting sessions. |
| **Plan mode and read-only runs can't start or send.** `start_session` and `send_to_session` are blocked in plan mode (left off its pass list) and in read-only scheduled runs (`READONLY_BLOCKED`). The other six still work there. | Otherwise a read-only session could escape its rule by handing work to a normal one. A prompt nobody is present to answer is a hang, not a refusal. |
| **Running cap.** At most **3** sessions started by one session may be running at once (setting, §6). Beyond that `start_session` refuses: "wait for one to finish". | At 8 busy sessions the app refuses every new one, including the user's own ⌘N; a session must not be able to lock the user out. |
| **Titles required** on `start_session`, and kept over AI naming. | The user must recognise the session in the sidebar. |
| **Permissions.** `start_session` and `send_to_session` **ask** by default (Allow · Allow for this session · Always allow, as for any tool). The other six never ask (`SAFE_TOOLS`): they are reads of this project's own sessions or change only what the sidebar shows. | Starting and messaging spend money and act; the rest don't. |

### Starting a session

1. Main checks the caller's project, the running cap and the 8-session cap.
2. It creates the session in the caller's own folder (its worktree, when it runs in one), titled as given (`titleSource: "user"`), with `startedBy: <caller id>` and the caller's model and thinking overrides copied, the way a fork inherits them.
3. It sends the prompt through the same path a schedule uses (`promptSession`, a non-user source), which draws the bubble in the new session's transcript and does not count as the user touching the session.
4. The prompt starts with `Started by your session “<caller title>”:` so the new session's model knows the user did not type it.

### Delivering a message into another session

- The message goes through `promptSession` as a **follow-up**, so it never interrupts a turn mid-way: it runs now if the target is idle, or after its current turn.
- It starts with `Sent by your session “<caller title>”:` and that line is part of the message: the target's model knows who wrote it, and a reopened transcript still shows it.
- A sleeping target wakes, as it does when the user prompts it.
- The caller records the target in `sentTo` (on its own session record), which is what lets `session_status` answer for it later.

### Following the work

The caller checks a session's progress **when the user asks**, with `session_status` or `read_session`. Nothing comes back into the caller on its own, and no turn starts in the caller without the user. The tool result of `start_session` and `send_to_session` says so.

---

## 5. How it shows in the app

| Place | What the user sees |
|---|---|
| **Sidebar** | A started session appears in its project like any session, with a glyph like the scheduled run's 🕰 and a tooltip "Started by ‹caller›". Pinned ones at the top with 📌. |
| **Permission prompt** | `start_session` shows the new session's title and its **whole** prompt; `send_to_session` names the target session by its **title** (main turns the id into the name, like `schedule_delete`) and shows the whole message. The prompt never shows the model's `intent`. |
| **Tool card** in the caller's transcript | An **Open ‹title›** button on every card that names one session. |
| **Started session** | A "Started from ‹caller›" marker at the top of its transcript (the "Forked from" marker reused); clicking it opens the caller. |
| **Messaged session** | The message bubble starts with "Sent by your session “‹caller›”:". |
| **Built-in tools** | A **Sessions — 8 tools** row with its token weight (§6). |

Costs need nothing new: a started session's spend is its own session's, in its cost pill and in Stats, like any session.

---

## 6. Settings

- **Built-in tools → Sessions — 8 tools**: one switch for the whole family, **on** by default, its weight shown from the generated tool-weights file, like every other family. Like the other switches it is resolved at spawn, so a change respawns live sessions when idle. It is not a first-run kit tile (the kit is twelve tiles, four rows of three).
- Under it, **Started sessions running at once**: a number from 1 to 8, default **3**. Main reads it on each `start_session` call, so a change needs no respawn.
- **AI chat titles** (§19) is unchanged.

---

## 7. Not carried over from Claude Deblock

| Deblock | Why HappyVibe doesn't need it |
|---|---|
| Session moves, the alias map, hidden old copies | HappyVibe's session id never changes. |
| Link ids `c-xxxx` and a link store | Deblock needs them because a started chat has no id until Claude Code starts. A HappyVibe session has its id at creation, and its state is derived live. |
| Delivering tools through an SDK MCP server over stdio | HappyVibe registers tools in its own bridge. |
| Headless runs hidden from the list | One-shot calls run with `--no-session` and never create one. |
| Claude Code's `ai-title` and "last prompt" fallbacks | HappyVibe generates its own titles. |
| The Board and its "Run at once" queue | Replaced by the running cap (§4); nothing queues. |
| A tool `folder` / `model` / `effort` / `mode` input | Same project only; the model and thinking come from the caller; there is no mode ladder (plan mode and read-only runs are blocked instead). |
| Searching across every project | Same project only. |
| One switch per tool | One switch per family, the Built-in tools convention. |
| ⌘K "Rename this chat" | ⌘K is the session filter; rename lives on the row and the tab. |

---

## 8. Gotchas

- **A new `HV_BUILTINS` key must be listed explicitly in `spawn.ts`**, or it never reaches the bridge.
- **Turning the family off for a started session happens in `spawnOpts`**, per session, so a resume, a wake and an MCP reload all recompute it.
- **Every new registered tool is named where it belongs**: `SAFE_TOOLS`, plan mode's pass list, `READONLY_BLOCKED`. An unnamed tool is blocked in plan mode.
- **Regenerate the tool weights** (`npm run catalog:tool-weights`) in the same change; its test fails otherwise.
- **A message sent from main draws no bubble by itself.** Use the `hv:session-prompted` path the schedules use.
- **Prompts never time out.** A tool that can wait on the user must be blocked wherever no user is present.
- **Test with a real Pi.** The bridge round-trip needs a live test, like the schedule tools have.

---

## Calls made during the round (not asked)

Check these while reading; each is easy to change.

1. User-facing name is **session**, not chat: the tools are `*_session(s)` and the row is "Sessions", because the app says "session" everywhere (sidebar, §17, the guide).
2. "Same project" includes the project's worktrees, as the sidebar groups them.
3. `find_sessions` leaves archived sessions out.
4. A started session's first prompt carries a `Started by your session “…”:` line, like a sent message.
5. The wand works even with **AI chat titles** off.
6. `open_session`, `pin_session` and `rename_session` are allowed in plan mode (they don't touch files).
7. `session_status` and `read_session` carry no `intent` (polls and reads, like `terminal_read`); the other six do.
