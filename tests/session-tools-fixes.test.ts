/** PRD §17 round 30 — the final review's fix pass (Important 1–4 and the cap field). */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { searchSessions } from "../src/main/sessionTools";
import type { SessionMeta } from "../src/main/store";

const read = (p: string): string => fs.readFileSync(p, "utf8");
const m = (id: string, title: string): SessionMeta => ({
  id, title, workspaceId: "/p", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", archived: false, titleSource: "user",
});

describe("Important 2 — content search never parses a file that cannot match, and stops at the limit", () => {
  it("prefilters on the raw text and stops once `limit` hits are found", async () => {
    const files: Record<string, string> = { a: "we fixed the dice roller", b: "nothing here", c: "dice roller again", d: "dice roller three" };
    const parsed: string[] = [];
    const hits = await searchSessions([m("a", "A"), m("b", "B"), m("c", "C"), m("d", "D")], "dice roller", 2, {
      readRaw: async (s) => files[s.id] ?? null,
      textOf: (raw) => { parsed.push(raw); return raw; },
    });
    expect(hits.map((s) => s.id)).toEqual(["a", "c"]);
    expect(parsed).not.toContain("nothing here"); // the prefilter refused it before any parse
    expect(parsed).not.toContain("dice roller three"); // stopped at the limit
  });
});

describe("ipc fixes — source scans (ipc.ts is not vitest-importable)", () => {
  const ipc = read("src/main/ipc.ts");
  it("Important 1 — concurrent starts count against the cap before the first await", () => {
    expect(ipc).toMatch(/startsInFlight/);
    expect(ipc).toMatch(/capRefusal\(running \+ inFlight,/);
    expect(ipc).toMatch(/finally \{[\s\S]{0,120}startsInFlight/);
  });
  it("Important 3 — sentTo is re-read right before it is written", () => {
    expect(ipc).toMatch(/const sentTo = index\.get\(caller\.id\)\?\.sentTo \?\? \[\];/);
  });
});

describe("Important 4 — a refused call grows no Open button", () => {
  it("the bridge attaches a target only to an answer that is not an error", () => {
    const b = read("pi-runtime/extensions/happyvibe-bridge.ts");
    expect(b).toMatch(/details: sessionId && !text\.startsWith\("ERROR:"\) \? \{ sessionId \} : \{\}/);
  });
});

describe("the running-at-once field saves a finished number, not every keystroke", () => {
  it("keeps a local draft and saves on blur/Enter, ignoring an empty box", () => {
    const blk = read("src/renderer/src/components/BuiltinToolsBlock.tsx");
    const row = blk.slice(blk.indexOf("function SessionsRow"), blk.indexOf("export function BuiltinToolsBlock"));
    expect(row).toContain("onBlur={commit}");
    expect(row).not.toMatch(/onChange=\{\(e\) => \{[\s\S]{0,120}sessionsMaxSet/);
    expect(row).toMatch(/if \(draft\.trim\(\) === ""\)/);
  });
});

describe("the deferred minors, fixed", async () => {
  const { startSessionWith, stripProvenance, archivedRefusal, inProject } = await import("../src/main/sessionTools");
  const meta = (id: string, o: Partial<SessionMeta> = {}): SessionMeta => ({ ...m(id, id), ...o });

  it("a start that fails after the create is removed the way delete removes it (no ghost row, no orphan file)", async () => {
    const calls: string[] = [];
    const deps = {
      create: (ws: string) => { calls.push(`create ${ws}`); return meta("new"); },
      update: (id: string) => { calls.push(`update ${id}`); },
      start: async () => { calls.push("start"); },
      prompt: async () => { calls.push("prompt"); throw new Error("All 8 running sessions are actively working"); },
      discard: async (id: string) => { calls.push(`discard ${id}`); },
      get: () => meta("new"),
    };
    await expect(startSessionWith(deps, meta("caller"), { title: "T", prompt: "p", pin: false })).rejects.toThrow(/All 8/);
    expect(calls).toEqual(["create /p", "update new", "start", "prompt", "discard new"]);
  });
  it("a start that succeeds is not discarded", async () => {
    const calls: string[] = [];
    const deps = { create: () => meta("new"), update: () => {}, start: async () => {}, prompt: async () => {}, discard: async () => { calls.push("discard"); }, get: () => meta("new") };
    await startSessionWith(deps, meta("caller"), { title: "T", prompt: "p", pin: false });
    expect(calls).toEqual([]);
  });
  it("ipc uses the shared routine for both delete and a failed start", () => {
    const ipc = read("src/main/ipc.ts");
    expect(ipc).toMatch(/startSessionWith\(/);
    expect(ipc).toMatch(/const discardSession = async/);
    expect(ipc.slice(ipc.indexOf('"hv:delete-session"'), ipc.indexOf('"hv:delete-session"') + 300)).toContain("discardSession(");
  });

  it("an empty rename of a started session drops the provenance line", () => {
    expect(stripProvenance("Started by your session “Lead”:\n\nWrite a haiku")).toBe("Write a haiku");
    expect(stripProvenance("Sent by your session “Lead”:\n\nDo X")).toBe("Do X");
    expect(stripProvenance("Plain request")).toBe("Plain request");
    const ipc = read("src/main/ipc.ts");
    expect(ipc.slice(ipc.indexOf('"hv:rename-session"'), ipc.indexOf('"hv:rename-session"') + 1200)).toContain("stripProvenance(");
  });

  it("an archived session can be messaged or pinned only by the session that started it", () => {
    const caller = meta("c");
    expect(archivedRefusal(caller, meta("x", { archived: true }))).toMatch(/archived/);
    expect(archivedRefusal(caller, meta("x", { archived: true, startedBy: "c" }))).toBeNull();
    expect(archivedRefusal(caller, meta("x"))).toBeNull();
  });

  it("the project check compares normalised paths (case, separators)", () => {
    const norm = (p: string): string => p.toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "");
    expect(inProject(norm, meta("c", { workspaceId: "C:\\Work\\App" }), meta("x", { workspaceId: "c:/work/app/" }))).toBe(true);
    expect(read("src/main/ipc.ts")).toMatch(/inProject\(\(p\) => normPath\(worktrees\.projectOf\(p\)\)/);
  });

  it("the tab wand fills only the field that is still open for that tab", () => {
    const t = read("src/renderer/src/components/TabStrip.tsx");
    expect(t).toMatch(/onFill=\{\(name\) => setEditing\(\(cur\) => \(cur\?\.tab === id \? \{ tab: id, draft: name \} : cur\)\)\}/);
  });
});

describe("GUI-pass findings (2026-12-12)", async () => {
  const { capRefusal } = await import("../src/main/sessionTools");
  it("the start/send prompt shows what is approved ABOVE details, never only inside it", () => {
    const pm = read("src/renderer/src/components/PermissionModal.tsx");
    const body = pm.indexOf("{sessionAsk && (");
    expect(body).toBeGreaterThan(0);
    expect(body).toBeLessThan(pm.indexOf("<details"));
    expect(pm).toMatch(/SESSION_WRITERS[^)]*\)\.includes\(info\.tool\)/);
  });
  it("a started session shows Started from even when it was never rebuilt from its file", () => {
    const tr = read("src/renderer/src/components/Transcript.tsx");
    expect(tr).toMatch(/startedFrom && \(/);
    const app = read("src/renderer/src/App.tsx");
    expect(app).toContain("startedFrom={");
    expect(app).not.toMatch(/kind: "forkMarker", fromId: meta\.startedBy, started: true/); // one path, not two
  });
  it("the cap refusal counts in English", () => {
    expect(capRefusal(1, 1)).toMatch(/^1 session you started is already running/);
    expect(capRefusal(2, 2)).toMatch(/^2 sessions you started are already running/);
  });
});
