# Session tools, pins and naming (round 30) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin sessions, clean up renaming (empty → automatic name, a wand), and give every session eight tools to find, open, pin, start, message, follow, read and rename the other sessions of its own project.

**Architecture:** The bridge registers the eight tools (`if (builtins.sessions)`) and sends each call to main as a blocking `hv.session-*` envelope over `ctx.ui.input`. This is the `schedule_*` shape. Main owns every rule (scope, ownership, cap) in a pure `src/main/sessionTools.ts`, dispatched from the session's ui-request handler in `ipc.ts`. Pins and provenance are additive fields on `SessionMeta`. Starting and messaging reuse `promptSession` with a new non-user source.

**Tech Stack:** Electron main + React renderer (TypeScript), Pi bridge extension (typebox schemas), vitest (no DOM).

**Spec:** `docs/superpowers/specs/2026-12-12-session-tools-design.md` (PRD §17 round 30 ×3, §13 round 30).

## Global Constraints

- Same project only: a target is valid iff `worktrees.projectOf(target.workspaceId) === worktrees.projectOf(caller.workspaceId)` (compare with `normPath`). No tool takes a folder; an envelope carrying `workspaceId` or `folder` is refused (null), as in `scheduleEnvelopes.ts`.
- Tool names, exactly: `find_sessions`, `open_session`, `pin_session`, `start_session`, `send_to_session`, `session_status`, `read_session`, `rename_session`.
- One id kind: full session id or a prefix of at least 8 characters. An ambiguous prefix is refused, with the matches listed.
- Limits: `find_sessions` limit ≤ 50, default 15. `read_session` limit ≤ 100, default 40. Last reply in a status: 1,500 characters.
- The running cap is per caller: sessions with `startedBy === caller.id` and `activity.isBusy`. Setting `sessionsMaxRunning`, integer 1–8, default **3**, read per call (no respawn).
- Family switch `sessions`: in `HV_BUILTINS`, default **on**, respawn on change (existing `hv:builtins-set` path). Forced off for any session with `startedBy`.
- Name cleaning everywhere: trim, collapse `\s+` to one space, cut at 80 characters.
- Copy, exact: `Started by your session “<title>”:` / `Sent by your session “<title>”:` (curly quotes, then a blank line, then the text). Marker: `Started from <title>`. Row label `Sessions — 8 tools`. Setting label `Started sessions running at once`. Menu items `Pin to top` / `Unpin`.
- Permissions: `start_session` and `send_to_session` ask (not in `SAFE_TOOLS`). The other six are in `SAFE_TOOLS`. Plan mode: start/send in `BLOCKED_PLAN_TOOLS`, the other six in `PLAN_PASS_TOOLS`. Read-only runs: start/send in `READONLY_BLOCKED`.
- `intent` on start/send/open/pin/rename/find; none on `session_status` and `read_session` (polls/reads, like `terminal_read`).
- No new dependency. Colours are tokens only. Copy never says `⌘` (use `formatBinding`/`MOD`). `git commit -s` on every commit.

## Review Focus

1. **A ref prefix shorter than 8 characters or matching two sessions.** Expected: refused with a sentence telling the model to use `find_sessions` / listing the matches, never "the first match". Test in Task 5 (`resolveRef`).
2. **The caller targets itself** (`send_to_session` to its own id, `open_session` on itself). Expected: send refused ("That is this session"); `find_sessions` never lists the caller. Test in Task 5.
3. **`start_session` succeeds at creating but the prompt fails** (8-session cap reached during spawn, provider refusal). Expected: the new session is removed, no ghost row, the model gets the error. Test in Task 5 (`startSession` cleanup via an injected failing prompt).
4. **The started session was deleted or archived** before `session_status`/`rename_session`/`pin_session`. Expected: "That session no longer exists" (deleted). An archived one is still addressable by its starter, but `find_sessions` hides it. Test in Task 5.
5. **Pinning while the pointer is over the sidebar.** Expected: `holdOrder` keeps the row in place until the pointer leaves, so the next click lands on the row the user sees. Test in Task 2 (`holdOrder` with a pin change).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/main/sessionTools.ts` (new) | Pure: envelope parser, ref resolution, project scope, state, ownership, cap, provenance, renderers for find/status/read, permission summary, per-session builtins. No electron, no fs. |
| `pi-runtime/extensions/hv-sessions.ts` (new, import-free) | Tool names list, descriptions, the guidance line. Read by the bridge, the weights builder and tests. |
| `src/main/store.ts` | `SessionMeta` gains `pinnedAt?`, `startedBy?`, `sentTo?`. |
| `src/main/titles.ts` | Shared one-shot runner; `buildSuggestPrompt` for the wand. |
| `src/main/history.ts` | `firstUserText`, `lastAssistantText`, `sessionDigest`, `entriesText` (search). |
| `src/main/ipc.ts` | Envelope dispatch, `startSession`, `sendToSession`, pin/wand/cap IPC, empty-rename restore, unpin on archive/delete, `spawnOpts` per-session builtins, prompt naming in `stampPrompt`. |
| `src/main/config.ts`, `src/main/pi/spawn.ts`, `pi-runtime/extensions/hv-builtins.ts` | The `sessions` key and `sessionsMaxRunning`. |
| `pi-runtime/extensions/happyvibe-bridge.ts`, `hv-rules.ts`, `hv-plan.ts`, `hv-readonly.ts` | Registration, `summarize`, gate lists. |
| `src/renderer/src/sessionOrder.ts`, `components/Sidebar.tsx`, `components/TabStrip.tsx` | Pinned tier, pin controls, wand, started glyph. |
| `components/ToolCard.tsx`, `components/Transcript.tsx`, `fork.ts`, `src/main/restore.ts`, `restoreMap.ts`, `App.tsx` | Open button (live + restored), "Started from" marker. |
| `components/BuiltinToolsBlock.tsx`, `toolSwitches.ts`, `tools/tool-weights/build.ts`, `src/main/toolWeights.generated.ts` | Settings row, kit family, weight. |
| `src/preload/index.ts`, `src/renderer/src/hv.d.ts` | New IPC + fields. |
| Docs | `docs/guide/src/content/docs/workspaces-and-sessions.md`, `built-in-tools.md`, `docs/validation/d1.md`, `.claude/rules/session-tools.md` (new), `AGENTS.md` rules index. |

---

### Task 1: Session fields and the naming rules

**Files:**
- Modify: `src/main/store.ts:15-72` (SessionMeta), `src/renderer/src/hv.d.ts:~318` (mirror)
- Create: `src/main/sessionTools.ts` (only `cleanTitle` in this task)
- Modify: `src/main/history.ts` (add `firstUserText`)
- Modify: `src/main/ipc.ts:3429-3432` (`hv:rename-session`)
- Modify: `src/renderer/src/components/Sidebar.tsx:572-575` (`commit`), `src/renderer/src/components/TabStrip.tsx:233-238` (`commitRename`)
- Test: `tests/session-names.test.ts` (new)

**Interfaces:**
- Produces: `SessionMeta.pinnedAt?: string`, `SessionMeta.startedBy?: string`, `SessionMeta.sentTo?: string[]` (doc comments: additive, absent = not pinned / started by the user / sent nothing). `cleanTitle(raw: string): string` in `sessionTools.ts`. `firstUserText(jsonl: string | null | undefined): string | null` in `history.ts` (the leaf path's first user message text, injected blocks stripped the way restore does).

- [ ] **Step 1: Write the failing tests**

```ts
import { cleanTitle } from "../src/main/sessionTools";
import { firstUserText } from "../src/main/history";
it("cleans names one way everywhere", () => {
  expect(cleanTitle("  Fix   the\n login  ")).toBe("Fix the login");
  expect(cleanTitle("x".repeat(100))).toHaveLength(80);
  expect(cleanTitle("   ")).toBe("");
});
it("firstUserText reads the first prompt from a session file", () => {
  // fixture: two JSONL lines, a session header and one user message "Add dark mode"
  expect(firstUserText(FIXTURE)).toBe("Add dark mode");
  expect(firstUserText("")).toBeNull();
});
it("an empty rename restores the automatic name — source scan", () => {
  const ipc = read("src/main/ipc.ts");
  const h = ipc.slice(ipc.indexOf('"hv:rename-session"'), ipc.indexOf('"hv:rename-session"') + 900);
  expect(h).toContain("cleanTitle(");
  expect(h).toContain('titleSource: "fallback"');
  expect(h).not.toContain('"Untitled"');
  // both rename fields let an empty name through instead of dropping it
  expect(read("src/renderer/src/components/Sidebar.tsx")).not.toMatch(/if \(draft\.trim\(\) && draft\.trim\(\) !== session\.title\)/);
  expect(read("src/renderer/src/components/TabStrip.tsx")).not.toMatch(/if \(t\) onRename\(editing\.tab, t\)/);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `L=/tmp/vitest.log; npx vitest run tests/session-names.test.ts > $L 2>&1; echo "EXIT=$?"; tail -30 $L`
Expected: FAIL (module/exports missing).

- [ ] **Step 3: Implement**
  - Add the three fields to `SessionMeta` in both files.
  - Add `cleanTitle` and `firstUserText`.
  - `hv:rename-session`: `const t = cleanTitle(title)`. If `t`, use `{title: t, titleSource: "user"}`. If empty: `{title: truncateTitle(firstUserText(file) ?? "") || "New session", titleSource: "fallback"}`, then put the first text into `firstPrompt` and call `maybeTitle(sessionId)` so an AI title is generated again when the switch is on.
  - The Sidebar `commit` sends when `draft.trim() !== session.title` (empty included). The TabStrip `commitRename` calls `onRename` for an empty string too, but only when the draft changed.

- [ ] **Step 4: Run it and see it pass** (same command). Expected: PASS.
- [ ] **Step 5: Commit** — `git add -A src/main/store.ts src/main/sessionTools.ts src/main/history.ts src/main/ipc.ts src/renderer tests/session-names.test.ts && git commit -s -m "feat(sessions): an empty name restores the automatic one; one cleaning rule"`

---

### Task 2: Pins — data, order, folded projects

**Files:**
- Modify: `src/renderer/src/sessionOrder.ts:17-60`
- Modify: `src/main/ipc.ts` (new `hv:pin-session`; `hv:archive-session:3656` and the delete handler clear `pinnedAt`)
- Modify: `src/preload/index.ts`, `src/renderer/src/hv.d.ts` (`pinSession(id: string, pinned: boolean): Promise<void>`)
- Modify: `src/renderer/src/components/Sidebar.tsx:1220-1240` and `:1376-1380` (folded project keeps pinned rows)
- Test: `tests/session-order.test.ts` (extend), `tests/session-order-hold.test.ts` (extend)

**Interfaces:**
- Consumes: `SessionMeta.pinnedAt` (Task 1).
- Produces: `SessionLike.pinnedAt?: string`. `bySidebarOrder(live)` sorts pinned first (newest `pinnedAt` first), then live, then `lastUsed` (the signature doesn't change). `visibleWhenFolded<T extends SessionLike>(sorted: T[]): T[]` returns the pinned ones. IPC `hv:pin-session(sessionId, pinned)` sets `pinnedAt: new Date().toISOString()` or `undefined`, then calls `sessionsChanged()`.

- [ ] **Step 1: Write the failing tests**

```ts
const s = (id: string, o: Partial<SessionLike> = {}) => ({ id, updatedAt: "2026-12-01T00:00:00Z", ...o });
it("pinned first, newest pin first, then live, then last used", () => {
  const rows = [s("old"), s("live"), s("p1", { pinnedAt: "2026-12-10T00:00:00Z" }), s("p2", { pinnedAt: "2026-12-11T00:00:00Z" })];
  expect(rows.sort(bySidebarOrder(new Set(["live"]))).map((r) => r.id)).toEqual(["p2", "p1", "live", "old"]);
});
it("a folded project still shows its pinned sessions", () => {
  expect(visibleWhenFolded([s("a", { pinnedAt: "x" }), s("b")]).map((r) => r.id)).toEqual(["a"]);
});
// session-order-hold.test.ts — Review Focus 5
it("pinning under the pointer does not move the row until the pointer leaves", () => {
  const frozen = ["a", "b", "c"];
  const resorted = [s("c", { pinnedAt: "x" }), s("a"), s("b")];
  expect(holdOrder(resorted, frozen).map((r) => r.id)).toEqual(["a", "b", "c"]);
});
// source scan: archive and delete unpin
expect(archiveHandlerSlice).toContain("pinnedAt: undefined");
```

- [ ] **Step 2: Run and see it fail:** `npx vitest run tests/session-order.test.ts tests/session-order-hold.test.ts` (redirect as above). Expected: FAIL on the pinned order.
- [ ] **Step 3: Implement.** Follow the Interfaces block above. In the Sidebar, the folded branch renders `visibleWhenFolded(wsSessions)` instead of nothing (it keeps the `!q` rule: filtering still expands everything).
- [ ] **Step 4: Run and see it pass.**
- [ ] **Step 5: Commit** — `feat(sessions): pinned sessions sort first and survive folding`

---

### Task 3: Pin controls and the started glyph on the row

**Files:**
- Modify: `src/renderer/src/components/Sidebar.tsx:539-700` (`SessionRow`)
- Modify: `src/renderer/src/components/TabStrip.tsx` (right-click menu)
- Modify: `src/renderer/src/App.tsx` (pass `onPin` / `onTogglePin` through)
- Test: `tests/sidebar-row.test.ts` (extend), `tests/tabstrip-menu.test.ts` (extend)

**Interfaces:**
- Consumes: `window.hv.pinSession` (Task 2), `SessionMeta.startedBy` (Task 1).
- Produces: `SessionRow` prop `onPin: (pinned: boolean) => void`. Exported data `PIN_COPY = { pin: "Pin to top", unpin: "Unpin", mark: "Pinned" } as const` (Sidebar.tsx), read by both the row and the tab menu. Started glyph: `↳`, tooltip `Started by ${callerTitle}` (or `Started by a deleted session`).

- [ ] **Step 1: Write the failing tests** (source scans, the repo's no-DOM convention)

```ts
const row = read("src/renderer/src/components/Sidebar.tsx");
expect(row).toContain("PIN_COPY.pin"); expect(row).toContain("PIN_COPY.unpin");
expect(row).toMatch(/aria-label=\{session\.pinnedAt \? PIN_COPY\.unpin : PIN_COPY\.pin\}/);
expect(row).toContain("session.startedBy &&");
const tabs = read("src/renderer/src/components/TabStrip.tsx");
expect(tabs).toContain("PIN_COPY.pin"); expect(tabs).toContain("PIN_COPY.unpin");
```

- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement.**
  - Hover shows the pin button before the trash, with the same `hidden group-hover:block` treatment.
  - At rest, a pinned row shows `📌` (title `PIN_COPY.mark`) in the age slot instead of the age.
  - The started glyph sits beside 🕰's slot.
  - Tab menu: a `Pin to top` / `Unpin` item on session tabs only, using the menu's existing `onMouseDown` + `preventDefault` item pattern.
- [ ] **Step 4: Run and see it pass**; `npm run build` typechecks.
- [ ] **Step 5: Commit** — `feat(sessions): pin from the row and the tab menu`

---

### Task 4: The wand

**Files:**
- Modify: `src/main/titles.ts` (extract the runner; add the suggest prompt)
- Modify: `src/main/history.ts` (`sessionDigest`)
- Modify: `src/main/ipc.ts` (`hv:suggest-session-name`)
- Modify: `src/preload/index.ts`, `src/renderer/src/hv.d.ts`, `Sidebar.tsx` (inline field), `TabStrip.tsx` (inline field)
- Test: `tests/session-names.test.ts` (extend)

**Interfaces:**
- Produces:
  - `runTitleCall(runtimeDir: string, workspace: string, prompt: string, opts: { model?, env?, onDone? }): Promise<string | null>`. `generateTitle` becomes `runTitleCall(..., buildTitlePrompt(...))` with identical behaviour, keeping the existing clean-up and the ≤ 80 check.
  - `buildSuggestPrompt(digest: string, append = ""): string`, exported for the same verbatim-display reason as `buildTitlePrompt`. It asks for 3 to 7 words, in the language of the session, describing what it is about now, with no emoji, no quotes, no trailing period and ONLY the title. The `append` goes after the instruction.
  - `sessionDigest(jsonl): string`: the first user message (500 chars), then the last 6 user/assistant texts (each 600 chars), oldest first.
  - IPC `hv:suggest-session-name(sessionId): Promise<string | null>`. It uses the title task's model resolution exactly as `maybeTitle` does, but **ignores `task.enabled`**, and logs `oneShot("title", …)`. It returns null when there is no model or no file.
  - Wand button label/aria: `Suggest a name`. It is rendered only when `window.hv` reports a model (reuse the existing "has a model" signal the composer uses).

- [ ] **Step 1: Write the failing tests**

```ts
it("the suggest prompt asks for what the session is about NOW, appended never substituted", () => {
  const p = buildSuggestPrompt("DIGEST", "Use English");
  expect(p).toContain("DIGEST"); expect(p).toMatch(/3 to 7 words/); expect(p).toMatch(/now/i);
  expect(p.indexOf("Use English")).toBeGreaterThan(p.indexOf("DIGEST"));
});
it("the digest is the first request plus the latest turns", () => {
  const d = sessionDigest(TEN_TURN_FIXTURE);
  expect(d.startsWith("Add dark mode")).toBe(true);
  expect(d).toContain("turn 10"); expect(d).not.toContain("turn 2 answer");
});
it("the wand fires on a click even with AI titles off — source scan", () => {
  const h = sliceHandler(read("src/main/ipc.ts"), '"hv:suggest-session-name"');
  expect(h).not.toContain("task.enabled");
});
```

- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement.** The wand fills the field with the suggestion and selects it. Nothing is saved until Enter/blur, and Escape still cancels. While it waits, the button shows the busy state (disabled + `motion-safe` pulse).
- [ ] **Step 4: Run and see it pass**; `npm run build`.
- [ ] **Step 5: Commit** — `feat(sessions): a wand suggests a name from the whole session`

---

### Task 5: Main — the session tools' rules and answers

**Files:**
- Modify: `src/main/sessionTools.ts` (the bulk)
- Modify: `src/main/history.ts`: `lastAssistantText(jsonl): { text: string | null; error?: string }` (the error is the last assistant entry's error message when its stop reason is an error), and `entriesText(jsonl): string` (user + assistant text, for search)
- Modify: `src/main/config.ts:455-480`: the `sessions` key, default true; `clampSessionsMax(n: unknown): number` (an integer 1–8, anything else → 3); `getSessionsMaxRunning(): number`; `setSessionsMaxRunning(n: unknown): number` (it returns the stored value)
- Modify: `src/main/ipc.ts`:
  - dispatch beside the schedule envelopes at `:2492`
  - `promptSession` source `"session"` at `:3685-3740` and `:3906`
  - `spawnOpts` `builtinTools` at `:1054-1089`
  - `stampPrompt` at `:1212-1232`
  - `hv:sessions-max-get` / `hv:sessions-max-set`
- Test: `tests/session-tools.test.ts` (new)

**Interfaces:**
- Consumes: `cleanTitle`, the `SessionMeta` fields (Task 1).
- Produces (all in `sessionTools.ts`):
  - `type SessionEnvelope`, one kind per tool: `hv.session-find {query?: string; limit}`, `-open {ref; pin}`, `-pin {ref; pinned}`, `-start {title; prompt; pin}`, `-send {ref; message}`, `-status {ref}`, `-read {ref; before?: number; limit}`, `-rename {ref; title}`.
  - `parseSessionEnvelope(r: {method?: string; title?: string}): SessionEnvelope | null`. Rules:
    - the method must be `input`;
    - limits are clamped;
    - empty `title` / `prompt` / `message` is refused;
    - any `workspaceId` or `folder` key, at any level, is refused.
  - `inProject(projectOf: (p: string) => string, caller: SessionMeta, s: SessionMeta): boolean`.
  - `resolveRef(ref: string, pool: SessionMeta[]): { meta: SessionMeta } | { error: string }`. `pool` is already scoped and has the caller removed.
  - `type SessionState = "working" | "needs you" | "idle" | "sleeping"` and `sessionState(f: {busy: boolean; pending: number; alive: boolean}): SessionState` (pending wins over busy).
  - `access(op: "status" | "read" | "rename", caller: SessionMeta, target: SessionMeta): "full" | "sent" | string`. It returns `"full"` when `target.startedBy === caller.id`. It returns `"sent"` when `op === "status"` and `caller.sentTo?.includes(target.id)`. Otherwise it returns the refusal sentence.
  - `capRefusal(runningStarted: number, max: number): string | null`.
  - `provenance(kind: "started" | "sent", callerTitle: string, text: string): string`: the exact copy from Global Constraints.
  - `renderFind(rows: Array<{meta: SessionMeta; state: SessionState; worktree?: string}>): string`: one line per session, `<id8> · <title> · <worktree?> · <timeago> · <state>`, or the sentence `No sessions match.`.
  - `renderStatus(s: {meta; state; lastReply: string | null; error?: string; costUsd?: number}, level: "full" | "sent"): string`. At `"sent"` it never includes cost.
  - `renderTranscriptPage(items: RestoreItem[], before: number | undefined, limit: number): string`. Newest first, each item numbered so `before` pages back; tool results are trimmed to 300 chars.
  - `contentMatches(text: string, query: string): boolean`. Every word of 3+ chars must appear, case-insensitive.
  - `sessionPermissionSummary(p: Record<string, unknown>, titleOf: (id: string) => string | undefined): string | null`. It rewrites a send prompt's `targetSessionId` into `“<title>”: <message>`.
  - `builtinsForSession<B extends {sessions: boolean}>(b: B, meta: SessionMeta | undefined): B`. It returns `{...b, sessions: false}` when `meta?.startedBy` is set.
- Produces (ipc.ts closures):
  - `startSession(caller: SessionMeta, e: {title; prompt; pin}): Promise<SessionMeta>`. It creates in `caller.workspaceId` and sets `{title: cleanTitle(title), titleSource: "user", startedBy: caller.id, model: caller.model, thinking: caller.thinking, pinnedAt?}`. It calls `startClient`, then `promptSession(id, provenance("started", …), undefined, …, {source: "session"})`. On any throw it calls `index.remove(id)` and rethrows (Review Focus 3).
  - Send uses `promptSession(target.id, provenance("sent", …), "followUp", …, {source: "session"})`, then pushes `target.id` onto `caller.sentTo` (deduplicated).
  - `promptSession`: `const byApp = opts.source === "schedule" || opts.source === "session"` replaces `bySchedule` for `index.touch`, the first-prompt title capture and the `hv:session-prompted` send. `bySchedule` stays only for `turns.start` and §39.
  - Open: `send("hv:show-session", {sessionId, workspaceId})`, then pin when asked.
  - Every answer is a string. Errors start `ERROR:` and say what to do next.
  - The exact answers:
    - start: `` Started “${title}” (id ${id8}). It runs on its own and does not see this conversation. Check on it with session_status when the user asks. ``
    - send: `` Sent to “${title}”. It runs after its current turn, if one is in progress. Check on it with session_status when the user asks. ``

- [ ] **Step 1: Write the failing tests**

```ts
const caller = meta({ id: "c0ffee00-…", workspaceId: "/p" });
it("refuses a folder or workspaceId anywhere", () => {
  expect(parseSessionEnvelope(inp({ kind: "hv.session-find", folder: "/q" }))).toBeNull();
  expect(parseSessionEnvelope(inp({ kind: "hv.session-start", title: "T", prompt: "p", workspaceId: "/q" }))).toBeNull();
});
it("clamps limits", () => {
  expect(parseSessionEnvelope(inp({ kind: "hv.session-find", limit: 500 }))).toMatchObject({ limit: 50 });
  expect(parseSessionEnvelope(inp({ kind: "hv.session-read", ref: "x" }))).toMatchObject({ limit: 40 });
});
it("resolves a ref: full id, 8-char prefix, ambiguous and short refused (Review Focus 1)", () => {
  expect(resolveRef("abcd1234", [m("abcd1234-1"), m("ffff0000-2")])).toMatchObject({ meta: { id: "abcd1234-1" } });
  expect(resolveRef("abcd123", pool)).toMatchObject({ error: expect.stringMatching(/8 characters/) });
  expect(resolveRef("abcd1234", [m("abcd1234-1"), m("abcd1234-2")])).toMatchObject({ error: expect.stringMatching(/abcd1234-1[\s\S]*abcd1234-2/) });
});
it("same project includes its worktrees, never another project", () => {
  const projectOf = (p: string) => (p === "/wt/a" ? "/p" : p);
  expect(inProject(projectOf, caller, m("x", { workspaceId: "/wt/a" }))).toBe(true);
  expect(inProject(projectOf, caller, m("y", { workspaceId: "/q" }))).toBe(false);
});
it("ownership: started = full, sent = status only, others refused", () => {
  expect(access("read", caller, m("s", { startedBy: caller.id }))).toBe("full");
  const sentCaller = { ...caller, sentTo: ["u"] };
  expect(access("status", sentCaller, m("u"))).toBe("sent");
  expect(access("read", sentCaller, m("u"))).toMatch(/only/);
  expect(access("rename", sentCaller, m("u"))).toMatch(/only/);
});
it("cap", () => { expect(capRefusal(2, 3)).toBeNull(); expect(capRefusal(3, 3)).toMatch(/wait for one to finish/i); });
it("provenance copy is exact", () => {
  expect(provenance("sent", "Audit dice", "Do X")).toBe("Sent by your session “Audit dice”:\n\nDo X");
});
it("a started session spawns with the family off", () => {
  expect(builtinsForSession({ sessions: true }, m("s", { startedBy: "c" })).sessions).toBe(false);
  expect(builtinsForSession({ sessions: true }, m("u")).sessions).toBe(true);
});
it("a status for a merely messaged session carries no cost", () => {
  expect(renderStatus({ meta: m("u"), state: "idle", lastReply: "ok", costUsd: 1.2 }, "sent")).not.toMatch(/\$/);
});
it("ipc wires it — source scan", () => {
  const ipc = read("src/main/ipc.ts");
  expect(ipc).toContain("parseSessionEnvelope(");
  expect(ipc).toMatch(/builtinTools: builtinsForSession\(/);
  expect(ipc).toContain('"followUp"');
  expect(ipc).toMatch(/index\.remove\(/); // start cleanup (Review Focus 3)
});
```

Also test Review Focus 2 (`resolveRef` on a pool that excludes the caller returns "not found" for the caller's own id, and the send refusal reads "That is this session"). Also test Review Focus 4 (a deleted id gives "no longer exists"; an archived started session stays addressable through `access`).

- [ ] **Step 2: Run and see it fail:** `npx vitest run tests/session-tools.test.ts` (redirected).
- [ ] **Step 3: Implement** to the Interfaces above. Every pool is `index.list()` filtered by `inProject`, minus the caller. `find_sessions` also drops archived sessions; the other tools keep them addressable. `find_sessions` ranks title matches first, then `contentMatches(entriesText(file), query)`. It reads files only when there is a query, and stops after `limit` hits. `state` comes from `manager.get(id)` (alive), `activity.isBusy(id)`, the pending-prompt count main already keeps, and `meta.hibernated`.
- [ ] **Step 4: Run and see it pass**; `npm run build`.
- [ ] **Step 5: Commit** — `feat(sessions): main answers the session tools — scope, ownership, cap`

---

### Task 6: Bridge — register the eight tools, gate them, measure them

**Files:**
- Create: `pi-runtime/extensions/hv-sessions.ts`
- Modify: `pi-runtime/extensions/hv-builtins.ts:7-60,107-112` (`sessions` toggle, default true)
- Modify: `src/main/pi/spawn.ts:305-322` (list `sessions` in `HV_BUILTINS`)
- Modify: `pi-runtime/extensions/happyvibe-bridge.ts`:
  - register after the schedules block, `:2474`
  - `summarize` at `:50-70`
  - the permission envelope at `:1380-1392`
  - the system-prompt guidance line where the other family steer lines are
- Modify: `pi-runtime/extensions/hv-rules.ts:125-140`, `hv-plan.ts:178-210`, `hv-readonly.ts:36-39`
- Modify: `tools/tool-weights/build.ts:27`; regenerate `src/main/toolWeights.generated.ts`
- Modify: `docs/validation/d1.md` (the eight envelope shapes and answers)
- Test: `tests/session-tools-gates.test.ts` (new), `tests/hv-builtins.test.ts`, `tests/tool-weights.test.ts`, live `tests/session-tools-bridge.test.ts` (new)

**Interfaces:**
- Consumes: the envelope kinds from Task 5.
- Produces:
  - `SESSION_TOOLS` (the eight names), `SESSION_SAFE` (six), `SESSION_WRITERS` (`start_session`, `send_to_session`), `SESSION_TOOL_DESCRIPTIONS`, `SESSIONS_GUIDANCE` (one line). The guidance says when to prefer a sub-agent (a quick, bounded job answered into this turn) and when a session (work the user will want to follow, take over or keep). It also says a started session does not see this conversation.
  - The permission envelope carries `targetSessionId` for `send_to_session`.
  - `summarize` gives `new session “<title>”: <prompt>` for start and `<session>: <message>` for send, both untruncated.

- [ ] **Step 1: Write the failing tests**

```ts
import { SESSION_TOOLS, SESSION_SAFE, SESSION_WRITERS } from "../pi-runtime/extensions/hv-sessions";
import { SAFE_TOOLS } from "../pi-runtime/extensions/hv-rules";
import { BLOCKED_PLAN_TOOLS } from "../pi-runtime/extensions/hv-plan";
import { READONLY_BLOCKED } from "../pi-runtime/extensions/hv-readonly";
it("six never ask, two always ask", () => {
  for (const t of SESSION_SAFE) expect(SAFE_TOOLS.has(t)).toBe(true);
  for (const t of SESSION_WRITERS) expect(SAFE_TOOLS.has(t)).toBe(false);
});
it("plan mode and read-only runs block start and send; the six pass plan mode", () => {
  for (const t of SESSION_WRITERS) { expect(BLOCKED_PLAN_TOOLS.has(t)).toBe(true); expect(READONLY_BLOCKED.has(t)).toBe(true); }
  const plan = read("pi-runtime/extensions/hv-plan.ts");
  const pass = plan.slice(plan.indexOf("const PLAN_PASS_TOOLS"), plan.indexOf("]);", plan.indexOf("const PLAN_PASS_TOOLS")));
  for (const t of SESSION_SAFE) expect(pass).toContain(`"${t}"`);
});
it("the key reaches the bridge", () => {
  expect(read("src/main/pi/spawn.ts")).toMatch(/sessions: opts\.builtinTools\.sessions/);
  expect(parseBuiltins(undefined).sessions).toBe(true);
  expect(parseBuiltins(JSON.stringify({ sessions: false })).sessions).toBe(false);
});
it("registered only behind the switch, and every name registered", () => {
  const b = read("pi-runtime/extensions/happyvibe-bridge.ts");
  expect(b).toContain("if (builtins.sessions)");
  for (const t of SESSION_TOOLS) expect(b).toContain(`name: "${t}"`);
});
```

Live `tests/session-tools-bridge.test.ts` (skipIf(!KEY), imports `{ KEY, MODEL, PROVIDER_ENV }` from `tests/liveModel.ts`, modelled on `tests/schedules-bridge.test.ts`):
- (a) A real Pi with `HV_BUILTINS` `sessions:true`. `askUntil` the model to call `find_sessions` for "dice", then assert an `hv.session-find` input envelope arrived with `query` containing "dice". Answer it and assert the tool result text reaches the transcript.
- (b) With `sessions:false`, `get_state`/tool list has none of `SESSION_TOOLS`.
- (c) `start_session` raises an `hv.permission` envelope whose `summary` contains the title (it is not in `SAFE_TOOLS`).

- [ ] **Step 2: Run and see it fail:** `npx vitest run tests/session-tools-gates.test.ts tests/hv-builtins.test.ts` (redirected).
- [ ] **Step 3: Implement.** Each tool's `execute` calls a `sessionAsk(ctx, payload)` helper shaped like `scheduleAsk`, and returns `{content:[{type:"text", text}], details:{sessionId?}}`. The new tools are not added to `INTENT_TOOLS`: they declare `intentParam()` in their own schema, which honours the intent switch.
- [ ] **Step 4: Regenerate the weights:** `npm run catalog:tool-weights`, then `npx vitest run tests/tool-weights.test.ts`. Expected: PASS, and `TOOL_WEIGHTS.families.sessions` exists. Record the number in the commit message.
- [ ] **Step 5: Run the gates test again** — PASS.
- [ ] **Step 6: Commit** — `feat(sessions): the bridge registers the eight session tools (~N tokens)`

---

### Task 7: Transcript surfaces — the Open button and "Started from"

**Files:**
- Modify: `src/renderer/src/components/ToolCard.tsx:15-68` (field `sessionTarget?: string`, the button)
- Modify: `src/main/restore.ts:~84-90,~301` and `src/renderer/src/restoreMap.ts:~46,~88` (carry `details.sessionId`, the `asyncId` pattern)
- Modify: `src/renderer/src/App.tsx` (live: set `sessionTarget` from `result.details.sessionId`; reopen: insert the started marker at index 0 when `meta.startedBy`, beside the fork marker at `:2910`)
- Modify: `src/renderer/src/fork.ts` (`STARTED_MARKER_PREFIX = "Started from"`, `startedMarkerCopy(title | null)`)
- Modify: `src/renderer/src/components/Transcript.tsx:148,299-315` (the marker item gains `started?: true`; it opens through the same callback as the fork origin)
- Test: `tests/restore-map.test.ts` (extend), `tests/session-tools-ui.test.ts` (new)

**Interfaces:**
- Consumes: `details.sessionId` (Task 6), `SessionMeta.startedBy`.
- Produces: `ToolCardData.sessionTarget?: string`. The button label is `` `Open ${title}` ``, using the target's current title from the sessions list. The card shows no button when the session no longer exists.

- [ ] **Step 1: Write the failing tests**

```ts
it("a restored session-tool card keeps its target", () => {
  // restore.ts fixture: a tool result with details.sessionId = "abcd…"
  expect(restoreMap(FIXTURE)[0]).toMatchObject({ card: { sessionTarget: "abcd…" } });
});
it("marker copy", () => {
  expect(startedMarkerCopy("Audit dice")).toBe("Started from Audit dice");
  expect(startedMarkerCopy(null)).toBe("Started from a deleted session");
});
it("the card renders Open only with a live target — source scan", () => {
  const c = read("src/renderer/src/components/ToolCard.tsx");
  expect(c).toMatch(/card\.sessionTarget &&/); expect(c).toContain("`Open ${");
});
```

- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see it pass**; `npm run build`.
- [ ] **Step 5: Commit** — `feat(sessions): Open button on session-tool cards; Started from marker`

---

### Task 8: Settings — the Sessions row and the running cap

**Files:**
- Modify: `src/renderer/src/toolSwitches.ts:6-30` (`KitFamily` + `KIT_FAMILIES` + `FAMILY_COPY.sessions`)
- Modify: `src/renderer/src/components/BuiltinToolsBlock.tsx:~37,~640-770` (row + number field)
- Modify: `src/preload/index.ts`, `src/renderer/src/hv.d.ts` (`sessionsMaxGet(): Promise<number>`, `sessionsMaxSet(n: number): Promise<number>`)
- Test: `tests/builtins-contract.test.ts` / the kit tests that enumerate families (extend whichever fails); `tests/session-tools-ui.test.ts` (extend)

**Interfaces:**
- Consumes: `clampSessionsMax`, `getSessionsMaxRunning` / `setSessionsMaxRunning` and the IPC (Task 5), `TOOL_WEIGHTS.families.sessions` (Task 6).
- Produces:
  - `FAMILY_COPY.sessions = { label: "Sessions — 8 tools", what: "Lets the agent find, open, start and message the other sessions of this project, and follow the ones it started.", short: "Starts and follows other sessions." }`.
  - The number field: label `Started sessions running at once`, `min 1 max 8`. Main clamps the value and returns the stored one.

- [ ] **Step 1: Write the failing tests**

```ts
expect(KIT_FAMILIES).toContain("sessions");
expect(FAMILY_COPY.sessions.label).toBe("Sessions — 8 tools");
const blk = read("src/renderer/src/components/BuiltinToolsBlock.tsx");
expect(blk).toContain("TOOL_WEIGHTS.families.sessions");
expect(blk).toContain("Started sessions running at once");
expect(clampSessionsMax(0)).toBe(1); expect(clampSessionsMax(99)).toBe(8); expect(clampSessionsMax("x")).toBe(3); // config.ts (Task 5)
```

- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement.** Copy the Schedules row's structure: label, the `what` line, the weight, the switch with `builtinsSet({sessions})`. The number field sits under it and is disabled while the switch is off.
- [ ] **Step 4: Run and see it pass**; `npm run build`.
- [ ] **Step 5: Commit** — `feat(sessions): Built-in tools row and the running-at-once setting`

---

### Task 9: Docs and the rule file

**Files:**
- Modify: `docs/guide/src/content/docs/workspaces-and-sessions.md`: pins, the empty-rename rule, the wand, and a "Let a session start and follow others" section (what it can and cannot do, same project only, the cap, how to follow a started session).
- Modify: `docs/guide/src/content/docs/built-in-tools.md`: the Sessions row and the number.
- Create: `.claude/rules/session-tools.md`. Its `paths:` cover `src/main/sessionTools.ts`, `pi-runtime/extensions/hv-sessions.ts` and `tests/session-tools*.test.ts`. It states the current rules (main owns scope/ownership; an envelope with a folder is refused; `builtinsForSession`; started-session cleanup; `byApp` vs `bySchedule`).
- Modify: `AGENTS.md` (rules index: add `session-tools`).
- Verification: the `docs-reviewer` agent on the two guide pages; fix what it returns.
- Commit — `docs(sessions): guide pages and the session-tools rule`

---

## Final verification

- [ ] `npm run gate`. Expected: lint, build (all three typechecks) and the non-live suite green.
- [ ] Commit, then `npm run live:why`. It will print (`pi-runtime/extensions/` changed), so `npm run test:live` is required. In this worktree first run `ln -s ~/Documents/Github/HappyVibe/.env .env`. Run it with `run_in_background`; expect ~7–8 min, and treat a run of a few seconds as a fake green. Before believing a red: `pgrep -fl electron-vite`, then check balance, then rerun the file alone.
- [ ] GUI pass with the assertions below (`/uicheck`). Restart the dev server: `src/main` changed.

### GUI assertions

Set up workspace **A** with at least 3 sessions (one named "Dice audit") and workspace **B** with a session named "Billing export". The model must have a provider.

**Sidebar (main window, workspace A expanded)**
1. Hovering a session row shows **two** icons, pin then trash. The tooltip on the pin reads "Pin to top".
2. Click pin on the 3rd row, then move the pointer off the sidebar. That row is now **first** in A and shows 📌 where its age was. Pin another row: it goes **above** the first pin.
3. Fold A by clicking its name. **Only the two pinned rows** remain under A. The unpinned rows, "Dice audit" included unless pinned, are **absent**.
4. Archive a pinned session (trash → Archive). Under "Show archived" it shows **no** 📌. Unarchive it: it is **not** at the top.

**Tab menu (any session tab)**
5. Right-click shows "Pin to top". After clicking it, the same menu shows "Unpin" and the sidebar row has 📌.

**Rename (sidebar row and tab)**
6. Double-click a model-titled session's name, clear it, press Enter. The name becomes the first message (truncated), then an AI title replaces it within a few seconds if *AI chat titles* is on. The text **"Untitled" appears nowhere** in the sidebar.
7. In the rename field, click the wand. The field fills with a 3–7 word name, selected. Press Escape and the old name is back, unchanged. With *AI chat titles* switched off on the AI autofill page, the wand **still** fills the field.

**Settings → Built-in tools**
8. A row "Sessions — 8 tools" shows "~N tokens" (N = `TOOL_WEIGHTS.families.sessions`), switched on. Under it, "Started sessions running at once" reads **3**. Switch the row off and the number field is disabled.

**Starting a session (in a session of workspace A)**
9. Ask: "Start a new session titled 'Bee haiku' that writes a haiku about bees into haiku.md." A permission prompt shows the title "Bee haiku" and the **whole** prompt text. It does **not** show the model's intent sentence.
10. After Allow, a row "Bee haiku" appears in A with the ↳ glyph and the working spinner. **No new tab opens**: count the tab strip before and after.
11. The caller's tool card has **"Open Bee haiku"**. Click it: the tab opens, the top of the transcript reads "Started from ‹caller title›", and the first bubble starts "Started by your session “‹caller title›”:". Clicking the marker focuses the caller's tab.
12. In "Bee haiku", ask it to start another session. **No** permission prompt appears and **no** new sidebar row appears (absence: the family is off in a started session).

**Scope (caller in workspace A)**
13. Ask: "Find my session about billing export." The `find_sessions` card's result does **not** contain "Billing export", which lives in workspace B.

**Messaging**
14. Start a long task in "Dice audit". While it runs, ask the caller: "Send to Dice audit: also check the tests." The permission prompt names **"Dice audit"**; **no** 8-character hex id appears in the prompt. "Dice audit"'s running turn is **not** interrupted. The message bubble appears after that turn ends, starting "Sent by your session “…”:".
15. Ask the caller to read "Dice audit"'s transcript. `read_session` answers with a refusal. `session_status` on it returns a state and a last reply, with **no cost**.

**Guards**
16. Turn Plan mode on in the caller and ask it to start a session. The card is the plan-blocked card. **No** prompt and **no** new row appear.
17. Set "Started sessions running at once" to **1** and ask the caller to start two long sessions. The second `start_session` card says to wait for one to finish. **Exactly one** new row appears.

**Reopen**
18. Quit and relaunch. The caller's start card still shows "Open Bee haiku", and the "Started from" marker is still on "Bee haiku".

### The regression this design risks

Rows moving under the pointer: the 2026-09-27 bug, where a click on the trash deleted the wrong session after a re-sort. Sequence:
1. Pointer over the sidebar, click **pin** on the 3rd row. That row must **stay in the 3rd slot** while the pointer stays on the sidebar.
2. Without leaving, click the **trash** on the 3rd row. The dialog names **that same session**, the one just pinned.
3. Cancel, move the pointer out, and the pinned row moves to the top.

---

## Not in this plan (add when asked)

- Analytics events for the session tools: tool calls are already audited; a §39 event comes when someone wants the numbers.
- Auto-delivering a started session's result into the caller, and notifications: decided against (round 30, Q3).
