/** PRD §17 round 30 — where the eight session tools are NAMED, and the switch that carries them. */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { SESSION_SAFE, SESSION_TOOLS, SESSION_WRITERS, SESSIONS_GUIDANCE } from "../pi-runtime/extensions/hv-sessions";
import { SAFE_TOOLS } from "../pi-runtime/extensions/hv-rules";
import { BLOCKED_PLAN_TOOLS, gatePlanCall } from "../pi-runtime/extensions/hv-plan";
import { READONLY_BLOCKED } from "../pi-runtime/extensions/hv-readonly";
import { parseBuiltins } from "../pi-runtime/extensions/hv-builtins";

const read = (p: string): string => fs.readFileSync(p, "utf8");

describe("§17 round 30 — gates", () => {
  it("eight tools: six safe, two writers", () => {
    expect(SESSION_TOOLS).toHaveLength(8);
    expect(new Set([...SESSION_SAFE, ...SESSION_WRITERS])).toEqual(new Set(SESSION_TOOLS));
  });
  it("six never ask, two always ask", () => {
    for (const t of SESSION_SAFE) expect(SAFE_TOOLS.has(t)).toBe(true);
    for (const t of SESSION_WRITERS) expect(SAFE_TOOLS.has(t)).toBe(false);
  });
  it("plan mode blocks start and send; the six pass", () => {
    for (const t of SESSION_WRITERS) expect(BLOCKED_PLAN_TOOLS.has(t)).toBe(true);
    for (const t of SESSION_SAFE) expect(gatePlanCall(t, {}).kind).toBe("pass");
  });
  it("read-only runs block start and send", () => {
    for (const t of SESSION_WRITERS) expect(READONLY_BLOCKED.has(t)).toBe(true);
  });
  it("the key reaches the bridge, on by default", () => {
    expect(read("src/main/pi/spawn.ts")).toMatch(/sessions: opts\.builtinTools\.sessions/);
    expect(parseBuiltins(undefined).sessions).toBe(true);
    expect(parseBuiltins(JSON.stringify({ sessions: false })).sessions).toBe(false);
  });
  it("registered only behind the switch, every name, and the guidance only with them", () => {
    const b = read("pi-runtime/extensions/happyvibe-bridge.ts");
    expect(b).toContain("if (builtins.sessions)");
    for (const t of SESSION_TOOLS) expect(b).toContain(`name: "${t}"`);
    expect(b).toMatch(/builtins\.sessions \? "\\n\\n" \+ SESSIONS_GUIDANCE/);
    expect(SESSIONS_GUIDANCE).toMatch(/sub-agent/i);
  });
  it("the send prompt ships the target id for main to name", () => {
    expect(read("pi-runtime/extensions/happyvibe-bridge.ts")).toMatch(/tool === "send_to_session" && typeof input\.session === "string" \? \{ targetSessionId: input\.session \}/);
  });
});
