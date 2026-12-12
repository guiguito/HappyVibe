/** PRD §17 round 30 — the transcript surfaces of the session tools (no DOM: data + source scans). */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { restoreItems } from "../src/main/restore";
import { toTranscriptItems } from "../src/renderer/src/restoreMap";
import { forkMarkerCopy, startedMarkerCopy, STARTED_MARKER_PREFIX } from "../src/renderer/src/fork";
import { sessionTargetOf } from "../src/renderer/src/components/ToolCard";

const read = (p: string): string => fs.readFileSync(p, "utf8");

const raw = [
  { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "start_session", arguments: { intent: "x", title: "Bee haiku", prompt: "p" } }] },
  { role: "toolResult", toolCallId: "c1", toolName: "start_session", isError: false, content: [{ type: "text", text: "Started “Bee haiku” (id abcd1234)." }], details: { sessionId: "abcd1234" } },
  { role: "assistant", content: [{ type: "toolCall", id: "c2", name: "bash", arguments: { command: "ls" } }] },
  { role: "toolResult", toolCallId: "c2", toolName: "bash", isError: false, content: [{ type: "text", text: "a" }], details: { sessionId: "nope" } },
];

describe("the Open button's target", () => {
  it("a restored session-tool card keeps its target; another tool's details never become one", () => {
    const items = restoreItems(raw as never);
    const tools = items.filter((i) => i.kind === "tool") as Array<{ toolName: string; sessionTarget?: string }>;
    expect(tools.find((t) => t.toolName === "start_session")?.sessionTarget).toBe("abcd1234");
    expect(tools.find((t) => t.toolName === "bash")?.sessionTarget).toBeUndefined();
    const mapped = toTranscriptItems(items as never, { sessionId: "s", workspaceId: null }, () => 0) as Array<{ kind: string; card?: { toolName: string; sessionTarget?: string } }>;
    expect(mapped.find((m) => m.card?.toolName === "start_session")?.card?.sessionTarget).toBe("abcd1234");
  });
  it("a live card reads it from the result's details, only for session tools", () => {
    expect(sessionTargetOf({ toolName: "send_to_session", result: { details: { sessionId: "ffff0000" } } } as never)).toBe("ffff0000");
    expect(sessionTargetOf({ toolName: "bash", result: { details: { sessionId: "ffff0000" } } } as never)).toBeUndefined();
    expect(sessionTargetOf({ toolName: "start_session", sessionTarget: "abcd1234" } as never)).toBe("abcd1234");
  });
  it("the card renders Open with the target's current title", () => {
    const c = read("src/renderer/src/components/ToolCard.tsx");
    expect(c).toContain("sessionLink?.(");
    expect(c).toContain("`Open ${");
  });
});

describe("the Started from marker", () => {
  it("copy", () => {
    expect(STARTED_MARKER_PREFIX).toBe("Started from");
    expect(startedMarkerCopy("Audit dice")).toBe("Started from Audit dice");
    expect(startedMarkerCopy(null)).toBe("Started from a deleted session");
    expect(forkMarkerCopy("x")).toBe("Forked from x"); // unchanged
  });
  it("is inserted at the top of a started session on reopen", () => {
    const app = read("src/renderer/src/App.tsx");
    expect(app).toMatch(/meta\.startedBy[\s\S]{0,200}kind: "forkMarker"[\s\S]{0,80}started: true/);
  });
});

describe("Built-in tools — the Sessions row", async () => {
  const { KIT_FAMILIES, FAMILY_COPY, allToolsOff } = await import("../src/renderer/src/toolSwitches");
  const { clampSessionsMax } = await import("../src/main/sessionTools");
  it("has its copy, and is a Built-in tools row but not a kit tile (the kit is 12 tiles)", () => {
    expect(KIT_FAMILIES).not.toContain("sessions");
    expect(FAMILY_COPY.sessions.label).toBe("Sessions — 8 tools");
  });
  it("counts in 'every tool is off'", () => {
    const allOff = { plan: false, askUser: false, terminal: false, browser: false, web: false, document: false, memory: false, schedules: false, mcp: false, subagents: false, skills: false, coreOff: ["read", "bash", "edit", "write", "grep", "find", "ls"] };
    expect(allToolsOff({ ...allOff, sessions: true }, "bash")).toBe(false);
    expect(allToolsOff({ ...allOff, sessions: false }, "bash")).toBe(true);
  });
  it("shows its weight and the running-at-once number", () => {
    const blk = read("src/renderer/src/components/BuiltinToolsBlock.tsx");
    expect(blk).toContain("TOOL_WEIGHTS.families.sessions");
    expect(blk).toContain("Started sessions running at once");
    expect(blk).toMatch(/min=\{1\}[\s\S]{0,40}max=\{8\}/);
    expect(clampSessionsMax(4.4)).toBe(4);
  });
});
