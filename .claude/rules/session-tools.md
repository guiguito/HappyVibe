---
paths:
  - "src/main/sessionTools.ts"
  - "pi-runtime/extensions/hv-sessions.ts"
  - "src/renderer/src/sessionOrder.ts"
  - "tests/session-tools*.test.ts"
  - "tests/session-names.test.ts"
---
# Session tools, pins, naming (PRD §17 round 30)

- Main owns every rule (`sessionTools.ts`, dispatched in ipc.ts `answerSessionTool`): the caller's
  project and its worktrees only (`inProject` over `worktrees.projectOf`), caller excluded, ownership
  (`access`: started = full, sent = status only), the running cap (`getSessionsMaxRunning`, read per
  call). The bridge only carries `hv.session-*` envelopes; it can't know a session's project.
- `parseSessionEnvelope` REFUSES `workspaceId`/`folder` at any depth (the schedule-envelope rule).
- A started session spawns with the family off: `builtinsForSession` in `spawnOpts` — recomputed on
  every resume, wake and MCP reload. Main also refuses start/send from one (second layer).
- `startSession` removes the session if anything after the create throws — no ghost row.
- `promptSession` source `"session"`: `byApp` (no touch, no first-prompt title, main draws the bubble)
  vs `bySchedule` (§39 only). Main draws the bubble ONLY when the target was idle: a follow-up to a
  busy session is queued by Pi and the renderer draws it on delivery — drawing it twice is the bug.
- Gate lists name all eight (`SESSION_SAFE` / `SESSION_WRITERS`): six in `SAFE_TOOLS` and plan's
  pass list; start/send in `BLOCKED_PLAN_TOOLS` and `READONLY_BLOCKED`. New `HV_BUILTINS` key
  `sessions` is listed in spawn.ts. Re-run `npm run catalog:tool-weights` after any schema change.
- Sessions is a Built-in tools row, NOT a kit tile (the kit is 12 tiles, `onboarding-kit.test.ts`).
- Pins: `pinnedAt` on `SessionMeta`; `bySidebarOrder` = pinned (newest first) → live → last used;
  archive unpins; a folded project shows `visibleWhenFolded` (its worktrees' pins too).
- An empty rename restores the automatic name (`firstUserText` + `maybeTitle`), never a placeholder.
  The wand (`hv:suggest-session-name`) ignores the AI-titles switch: it fires only on a click.
