import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { bySidebarOrder, lastUsed, visibleWhenFolded } from "../src/renderer/src/sessionOrder";

const s = (id: string, updatedAt: string, lastUsedAt?: string): { id: string; updatedAt: string; lastUsedAt?: string } => ({
  id,
  updatedAt,
  ...(lastUsedAt ? { lastUsedAt } : {}),
});

const order = (list: Array<{ id: string; updatedAt: string; lastUsedAt?: string }>, working: string[] = []): string[] =>
  [...list].sort(bySidebarOrder(new Set(working))).map((x) => x.id);

describe("lastUsed", () => {
  it("prefers lastUsedAt", () => {
    expect(lastUsed(s("a", "2026-01-01T00:00:00.000Z", "2026-09-01T00:00:00.000Z"))).toBe("2026-09-01T00:00:00.000Z");
  });

  it("falls back to updatedAt for a session that predates the field", () => {
    // No migration: every existing session reads exactly as it did before.
    expect(lastUsed(s("a", "2026-01-01T00:00:00.000Z"))).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("bySidebarOrder", () => {
  it("puts the most recently used first", () => {
    const list = [
      s("old", "2026-01-01T00:00:00.000Z"),
      s("newest", "2026-01-01T00:00:00.000Z", "2026-09-08T00:00:00.000Z"),
      s("middle", "2026-05-01T00:00:00.000Z"),
    ];
    expect(order(list)).toEqual(["newest", "middle", "old"]);
  });

  it("pins a LIVE session above everything, however stale", () => {
    // "Live" is the agent PROCESS being up, not a turn in flight — so a long
    // background run never sinks out of view, and the list does not reshuffle
    // at every turn boundary.
    const list = [
      s("fresh", "2026-09-08T00:00:00.000Z"),
      s("ancient-but-working", "2020-01-01T00:00:00.000Z"),
    ];
    expect(order(list, ["ancient-but-working"])).toEqual(["ancient-but-working", "fresh"]);
  });

  it("orders two live sessions between themselves by recency", () => {
    const list = [
      s("workingOld", "2026-01-01T00:00:00.000Z"),
      s("workingNew", "2026-09-08T00:00:00.000Z"),
      s("idle", "2026-09-09T00:00:00.000Z"),
    ];
    expect(order(list, ["workingOld", "workingNew"])).toEqual(["workingNew", "workingOld", "idle"]);
  });

  it("a session with no lastUsedAt sorts exactly where updatedAt would put it", () => {
    // The no-migration guarantee, stated as an ordering rather than a value.
    const list = [
      s("hasField", "2020-01-01T00:00:00.000Z", "2026-05-01T00:00:00.000Z"),
      s("legacyNewer", "2026-06-01T00:00:00.000Z"),
      s("legacyOlder", "2026-04-01T00:00:00.000Z"),
    ];
    expect(order(list)).toEqual(["legacyNewer", "hasField", "legacyOlder"]);
  });

  it("is a stable, total order — equal timestamps do not throw or drop rows", () => {
    const same = "2026-09-08T00:00:00.000Z";
    const list = [s("a", same), s("b", same), s("c", same)];
    expect(order(list)).toHaveLength(3);
  });
});

describe("§17 round 30 — pins", () => {
  const p = (id: string, o: { pinnedAt?: string; lastUsedAt?: string } = {}) => ({ id, updatedAt: "2026-12-01T00:00:00Z", ...o });
  it("pinned first, newest pin first, then live, then last used", () => {
    const rows = [p("old"), p("live"), p("p1", { pinnedAt: "2026-12-10T00:00:00Z" }), p("p2", { pinnedAt: "2026-12-11T00:00:00Z" })];
    expect(rows.sort(bySidebarOrder(new Set(["live"]))).map((r) => r.id)).toEqual(["p2", "p1", "live", "old"]);
  });
  it("a live pinned session sorts by its pin, not by being live", () => {
    const rows = [p("live"), p("pin", { pinnedAt: "2026-12-10T00:00:00Z" })];
    expect(rows.sort(bySidebarOrder(new Set(["live", "pin"]))).map((r) => r.id)).toEqual(["pin", "live"]);
  });
  it("a folded project still shows its pinned sessions", () => {
    expect(visibleWhenFolded([p("a", { pinnedAt: "x" }), p("b")]).map((r) => r.id)).toEqual(["a"]);
  });
  it("archive unpins — source scan", () => {
    const ipc = fs.readFileSync("src/main/ipc.ts", "utf8");
    const at = ipc.indexOf('"hv:archive-session"');
    expect(ipc.slice(at, at + 900)).toContain("pinnedAt: undefined");
    const pin = ipc.indexOf('"hv:pin-session"');
    expect(pin).toBeGreaterThan(0);
  });
});
