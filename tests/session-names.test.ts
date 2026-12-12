import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { cleanTitle } from "../src/main/sessionTools";
import { firstUserText, sessionDigest } from "../src/main/history";
import { buildSuggestPrompt, buildTitlePrompt } from "../src/main/titles";
import { turns } from "./sessionFixture";

const read = (p: string): string => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("round 30 — naming", () => {
  it("cleans names one way everywhere", () => {
    expect(cleanTitle("  Fix   the\n login  ")).toBe("Fix the login");
    expect(cleanTitle("x".repeat(100))).toHaveLength(80);
    expect(cleanTitle("   ")).toBe("");
  });

  it("firstUserText reads the first prompt from a session file", () => {
    expect(firstUserText(turns(2))).toBe("Add dark mode");
    expect(firstUserText("")).toBeNull();
  });

  it("an empty rename restores the automatic name — source scan", () => {
    const ipc = read("src/main/ipc.ts");
    const at = ipc.indexOf('"hv:rename-session"');
    const h = ipc.slice(at, at + 1200);
    expect(h).toContain("cleanTitle(");
    expect(h).toContain('titleSource: "fallback"');
    expect(h).not.toContain('"Untitled"');
    expect(read("src/renderer/src/components/Sidebar.tsx")).not.toMatch(/if \(draft\.trim\(\) && draft\.trim\(\) !== session\.title\)/);
    expect(read("src/renderer/src/components/TabStrip.tsx")).not.toMatch(/if \(t\) onRename\(editing\.tab, t\)/);
  });
});

describe("round 30 — the wand", () => {
  it("the suggest prompt asks for what the session is about NOW, appended never substituted", () => {
    const p = buildSuggestPrompt("DIGEST", "Use English");
    expect(p).toContain("DIGEST");
    expect(p).toMatch(/3 to 7 words/);
    expect(p).toMatch(/\bnow\b/i);
    expect(p).toMatch(/ONLY the title/);
    expect(p.indexOf("Use English")).toBeGreaterThan(p.indexOf("DIGEST"));
  });

  it("the first-exchange title prompt is unchanged", () => {
    expect(buildTitlePrompt("x")).toMatch(/3 to 6 words/);
  });

  it("the digest is the first request plus the latest turns, oldest first", () => {
    const d = sessionDigest(turns(10));
    expect(d.startsWith("Add dark mode")).toBe(true);
    expect(d).toContain("turn 10 answer");
    expect(d).not.toContain("turn 2 answer");
    expect(d.indexOf("turn 8")).toBeLessThan(d.indexOf("turn 10"));
    expect(sessionDigest("")).toBe("");
  });

  it("the wand fires on a click even with AI titles off — source scan", () => {
    const ipc = read("src/main/ipc.ts");
    const at = ipc.indexOf('"hv:suggest-session-name"');
    expect(at).toBeGreaterThan(0);
    const h = ipc.slice(at, at + 1500);
    expect(h).not.toContain("task.enabled");
    expect(h).toContain("suggestTitle(");
    expect(h).toContain('oneShot("title"');
  });

  it("both rename fields carry the wand", () => {
    for (const f of ["src/renderer/src/components/Sidebar.tsx", "src/renderer/src/components/TabStrip.tsx"]) {
      expect(read(f)).toContain("<WandButton");
    }
  });
});
