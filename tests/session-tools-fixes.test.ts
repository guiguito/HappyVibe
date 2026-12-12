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
