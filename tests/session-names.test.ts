import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { cleanTitle } from "../src/main/sessionTools";
import { firstUserText } from "../src/main/history";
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
