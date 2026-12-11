/**
 * PRD §17 round 30 — the session tools' rules, as main enforces them (sessionTools.ts).
 * Pure functions plus a source scan of their wiring in ipc.ts.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  access, builtinsForSession, capRefusal, contentMatches, inProject, parseSessionEnvelope, provenance,
  renderFind, renderStatus, renderTranscriptPage, resolveRef, sessionPermissionSummary, sessionState,
  sentAnswer, startedAnswer, clampSessionsMax,
} from "../src/main/sessionTools";
import type { SessionMeta } from "../src/main/store";

const read = (p: string): string => fs.readFileSync(p, "utf8");
const inp = (p: unknown): { method: string; title: string } => ({ method: "input", title: JSON.stringify(p) });
const m = (id: string, o: Partial<SessionMeta> = {}): SessionMeta => ({
  id, title: `T ${id}`, workspaceId: "/p", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  archived: false, titleSource: "user", ...o,
});
const caller = m("c0ffee00-0000-4000-8000-000000000000", { title: "Lead" });

describe("parseSessionEnvelope", () => {
  it("parses every kind", () => {
    expect(parseSessionEnvelope(inp({ kind: "hv.session-find", query: "dice" }))).toEqual({ kind: "hv.session-find", query: "dice", limit: 15 });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-open", ref: "abcd1234", pin: true }))).toEqual({ kind: "hv.session-open", ref: "abcd1234", pin: true });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-pin", ref: "abcd1234" }))).toEqual({ kind: "hv.session-pin", ref: "abcd1234", pinned: true });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-start", title: " Bee  haiku ", prompt: "p" }))).toEqual({ kind: "hv.session-start", title: "Bee haiku", prompt: "p", pin: false });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-send", ref: "abcd1234", message: "m" }))).toEqual({ kind: "hv.session-send", ref: "abcd1234", message: "m" });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-status", ref: "abcd1234" }))).toEqual({ kind: "hv.session-status", ref: "abcd1234" });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-rename", ref: "abcd1234", title: "x" }))).toEqual({ kind: "hv.session-rename", ref: "abcd1234", title: "x" });
  });
  it("refuses a folder or workspaceId anywhere — the model cannot name a project", () => {
    expect(parseSessionEnvelope(inp({ kind: "hv.session-find", folder: "/q" }))).toBeNull();
    expect(parseSessionEnvelope(inp({ kind: "hv.session-start", title: "T", prompt: "p", workspaceId: "/q" }))).toBeNull();
  });
  it("refuses empty titles, prompts and messages, and non-input methods", () => {
    expect(parseSessionEnvelope(inp({ kind: "hv.session-start", title: " ", prompt: "p" }))).toBeNull();
    expect(parseSessionEnvelope(inp({ kind: "hv.session-send", ref: "x", message: "" }))).toBeNull();
    expect(parseSessionEnvelope({ method: "select", title: JSON.stringify({ kind: "hv.session-find" }) })).toBeNull();
  });
  it("clamps limits", () => {
    expect(parseSessionEnvelope(inp({ kind: "hv.session-find", limit: 500 }))).toMatchObject({ limit: 50 });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-read", ref: "x" }))).toMatchObject({ limit: 40 });
    expect(parseSessionEnvelope(inp({ kind: "hv.session-read", ref: "x", limit: 999, before: 12 }))).toMatchObject({ limit: 100, before: 12 });
  });
});

describe("resolveRef (Review Focus 1, 2, 4)", () => {
  const pool = [m("abcd1234-1"), m("ffff0000-2")];
  it("full id or an 8+ character prefix", () => {
    expect(resolveRef("abcd1234-1", pool)).toMatchObject({ meta: { id: "abcd1234-1" } });
    expect(resolveRef("abcd1234", pool)).toMatchObject({ meta: { id: "abcd1234-1" } });
  });
  it("a short prefix is refused, never a first match", () => {
    expect(resolveRef("abcd123", pool)).toMatchObject({ error: expect.stringMatching(/8 characters/) });
  });
  it("an ambiguous prefix lists the matches", () => {
    expect(resolveRef("abcd1234", [m("abcd1234-1"), m("abcd1234-2")])).toMatchObject({ error: expect.stringMatching(/abcd1234-1[\s\S]*abcd1234-2/) });
  });
  it("an id outside the pool (deleted, or the caller itself) is not found", () => {
    expect(resolveRef("deadbeef", pool)).toMatchObject({ error: expect.stringMatching(/find_sessions/) });
  });
});

describe("scope, state, ownership, cap", () => {
  it("same project includes its worktrees, never another project", () => {
    const projectOf = (p: string): string => (p === "/wt/a" ? "/p" : p);
    expect(inProject(projectOf, caller, m("x", { workspaceId: "/wt/a" }))).toBe(true);
    expect(inProject(projectOf, caller, m("y", { workspaceId: "/q" }))).toBe(false);
  });
  it("state: a waiting prompt wins over busy", () => {
    expect(sessionState({ busy: true, pending: 1, alive: true })).toBe("needs you");
    expect(sessionState({ busy: true, pending: 0, alive: true })).toBe("working");
    expect(sessionState({ busy: false, pending: 0, alive: true })).toBe("idle");
    expect(sessionState({ busy: false, pending: 0, alive: false })).toBe("sleeping");
  });
  it("ownership: started = full, sent = status only, others refused", () => {
    expect(access("read", caller, m("s", { startedBy: caller.id }))).toBe("full");
    expect(access("rename", caller, m("s", { startedBy: caller.id, archived: true }))).toBe("full");
    const sender = { ...caller, sentTo: ["u"] };
    expect(access("status", sender, m("u"))).toBe("sent");
    expect(access("read", sender, m("u"))).toMatch(/only/);
    expect(access("rename", sender, m("u"))).toMatch(/only/);
    expect(access("status", caller, m("v"))).toMatch(/only/);
  });
  it("the running cap", () => {
    expect(capRefusal(2, 3)).toBeNull();
    expect(capRefusal(3, 3)).toMatch(/wait for one to finish/i);
    expect(clampSessionsMax(0)).toBe(1);
    expect(clampSessionsMax(99)).toBe(8);
    expect(clampSessionsMax("x")).toBe(3);
  });
  it("a started session spawns with the family off", () => {
    expect(builtinsForSession({ sessions: true }, m("s", { startedBy: "c" })).sessions).toBe(false);
    expect(builtinsForSession({ sessions: true }, m("u")).sessions).toBe(true);
    expect(builtinsForSession({ sessions: true }, undefined).sessions).toBe(true);
  });
});

describe("copy and rendering", () => {
  it("provenance copy is exact", () => {
    expect(provenance("sent", "Audit dice", "Do X")).toBe("Sent by your session “Audit dice”:\n\nDo X");
    expect(provenance("started", "Lead", "Go")).toBe("Started by your session “Lead”:\n\nGo");
  });
  it("tool answers say how to follow up", () => {
    expect(startedAnswer("Bee haiku", "abcd1234-5678")).toMatch(/^Started “Bee haiku” \(id abcd1234\)\. It runs on its own and does not see this conversation\./);
    expect(sentAnswer("Dice")).toMatch(/^Sent to “Dice”\./);
  });
  it("find renders one line per session, or says nothing matched", () => {
    const out = renderFind([{ meta: m("abcd1234-1", { title: "Dice audit" }), state: "idle" }]);
    expect(out).toContain("abcd1234 · Dice audit");
    expect(out).toContain("idle");
    expect(renderFind([])).toBe("No sessions match.");
  });
  it("a status for a merely messaged session carries no cost", () => {
    const s = { meta: m("u"), state: "idle" as const, lastReply: "ok", costUsd: 1.2 };
    expect(renderStatus(s, "sent")).not.toMatch(/\$/);
    expect(renderStatus(s, "full")).toMatch(/\$1\.20/);
    expect(renderStatus({ ...s, lastReply: "x".repeat(3000) }, "full").length).toBeLessThan(1800);
  });
  it("the transcript pages newest first and trims tool results", () => {
    const items = [
      { kind: "user" as const, text: "first" },
      { kind: "tool" as const, toolCallId: "t", toolName: "bash", args: { command: "ls" }, result: "r".repeat(1000) },
      { kind: "assistant" as const, text: "last" },
    ];
    const page = renderTranscriptPage(items, undefined, 2);
    expect(page.indexOf("last")).toBeLessThan(page.indexOf("bash"));
    expect(page).not.toContain("first");
    expect(page).not.toContain("r".repeat(400));
    expect(renderTranscriptPage(items, 1, 10)).toContain("first");
  });
  it("content search needs every word of 3+ characters", () => {
    expect(contentMatches("We fixed the dice roller today", "dice roller")).toBe(true);
    expect(contentMatches("We fixed the dice roller", "dice bank")).toBe(false);
    expect(contentMatches("anything", "a b")).toBe(false);
  });
  it("a send prompt names its target by title, never by id", () => {
    const named = sessionPermissionSummary({ kind: "hv.permission", tool: "send_to_session", summary: "abcd1234: hi", targetSessionId: "abcd1234", message: "hi" }, () => "Dice audit");
    expect(named).toBe("“Dice audit”: hi");
    expect(sessionPermissionSummary({ kind: "hv.permission", tool: "bash", summary: "ls" }, () => "x")).toBeNull();
  });
});

describe("ipc wiring — source scan", () => {
  const ipc = read("src/main/ipc.ts");
  it("dispatches, scopes and cleans up", () => {
    expect(ipc).toContain("parseSessionEnvelope(");
    expect(ipc).toMatch(/builtinTools: builtinsForSession\(/);
    expect(ipc).toContain('"followUp"');
    expect(ipc).toContain('source: "session"');
    expect(ipc).toContain("sessionPermissionSummary(");
  });
  it("a start that fails after creating removes the session (Review Focus 3)", () => {
    const at = ipc.indexOf("const startSession = ");
    expect(at).toBeGreaterThan(0);
    expect(ipc.slice(at, at + 3000)).toMatch(/catch[\s\S]*index\.remove\(/);
  });
});
