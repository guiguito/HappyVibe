import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { followAfter, isNearBottom, isScrollbarHit, isUnfollowIntent, shouldPin, USER_GROWTH_MS } from "../src/renderer/src/components/Transcript";

const el = (
  scrollTop: number,
  scrollHeight = 1000,
  clientHeight = 400,
): { scrollTop: number; scrollHeight: number; clientHeight: number } => ({
  scrollTop,
  scrollHeight,
  clientHeight,
});

test("at the very bottom → near bottom", () => {
  expect(isNearBottom(el(600))).toBe(true);
});

test("within the slack window → still near bottom (so streaming keeps following)", () => {
  expect(isNearBottom(el(520))).toBe(true); // 80px from the bottom, slack 120
});

test("scrolled up past the slack → NOT near bottom (the bug: this must not re-pin)", () => {
  expect(isNearBottom(el(200))).toBe(false);
});

test("content shorter than the viewport is always near bottom", () => {
  expect(isNearBottom(el(0, 300, 400))).toBe(true);
});

test("the slack boundary is inclusive", () => {
  expect(isNearBottom(el(480))).toBe(true); // exactly 120 away
  expect(isNearBottom(el(479))).toBe(false); // 121 away
});

/**
 * Why position-after-commit could not work, and why following now tracks the
 * USER instead.
 *
 * Reported 2026-08-22: "as the agent codes and progresses it does not autoscroll".
 * Text streaming followed fine; tool cards did not.
 *
 * The cause is arithmetic, not a race. The follow effect ran AFTER the new
 * content was committed, so for a reader pinned at the bottom `scrollTop` had not
 * moved while `scrollHeight` had — making `scrollHeight - scrollTop -
 * clientHeight` equal the height of the card JUST ADDED. Any card taller than the
 * 120px slack therefore read exactly like "the user scrolled up", and following
 * stopped until the next send. Code cards are the tall ones, which is why coding
 * looked broken and prose did not.
 */
test("a tall card appended while pinned at the bottom LOOKS like a scroll-up", () => {
  // Pinned at the bottom of a 1000px transcript in a 400px viewport…
  expect(isNearBottom(el(600, 1000, 400))).toBe(true);
  // …then a 400px tool card lands. scrollTop is unchanged; scrollHeight grew.
  expect(isNearBottom(el(600, 1400, 400))).toBe(false);
  // ^ THIS is the bug. Nothing about the user changed between those two lines.
});

test("a short append stays within slack — why streaming text never broke", () => {
  expect(isNearBottom(el(600, 1000, 400))).toBe(true);
  expect(isNearBottom(el(600, 1080, 400))).toBe(true); // 80px of prose
});

test("following is decided by a user-scroll flag, not by post-commit geometry", () => {
  // isNearBottom stays exactly as it was — it is the right question to ask of a
  // SCROLL EVENT (did the user move away?) and the wrong one to ask of a render.
  // The follow effect must therefore consult the flag, not measure the box.
  const src = readFileSync(
    path.join(__dirname, "..", "src", "renderer", "src", "components", "Transcript.tsx"), "utf8");
  expect(src, "a ref holds the user's intent").toMatch(/follow\s*=\s*useRef/);
  expect(src, "the scroll EVENT is what updates it").toMatch(/onScroll/);
  // The old shape must be gone: measuring the box inside the follow effect is
  // what the arithmetic above disproves.
  expect(src).not.toMatch(/if \(box && !isNearBottom\(box\)\) return;/);
});

test("a send re-latches following, per the reported expectation", () => {
  const src = readFileSync(
    path.join(__dirname, "..", "src", "renderer", "src", "components", "Transcript.tsx"), "utf8");
  // "When a prompt is sent autoscroll restarts" — the nonce effect must set the
  // flag, not merely scroll once.
  // §7 round 24: the write goes through `setFollow`, which sets the ref AND the
  // state the Jump-to-latest button reads. Same intent, one more consumer.
  expect(src).toMatch(/scrollNonce[\s\S]{0,400}setFollow\(true\)/);
});

/**
 * §7 round 24 — the follow flag became observable so it can be SHOWN.
 *
 * Round 11 made following track a scroll EVENT rather than post-commit
 * geometry, which was right and left one gap: the flag lived in a ref, so
 * nothing on screen ever said the follow had stopped, and re-latching meant
 * landing inside a 120 px window whose bottom edge keeps moving away while the
 * agent writes. The button IS the indicator — it exists only while the follow
 * is off — so its absence is as load-bearing as its presence.
 */
describe("jump to latest", () => {
  const src = readFileSync(path.join(process.cwd(), "src/renderer/src/components/Transcript.tsx"), "utf8");

  test("the follow flag drives a render, not just the effect", () => {
    expect(src).toContain("setFollow");
    expect(src).toContain("const [following, setFollowing]");
  });

  test("the ref is still the source of truth the scroll effect reads", () => {
    // A state read inside that effect would be a frame stale, which is the bug
    // round 11 spent a round removing. setFollow writes BOTH.
    expect(src).toContain("if (!follow.current) return;");
    expect(src).toMatch(/follow\.current = v;/);
  });

  test("the button renders only while the follow is OFF", () => {
    expect(src).toContain("{!following && (");
    expect(src).toContain("Jump to latest");
  });

  /**
   * Deliberately absent. The stream commits once per animation frame, so a
   * smooth scroll is interrupted ~60 times a second and stutters worse than
   * the instant one. The search highlighter's own smooth scroll is a different
   * call site and stays.
   */
  test("the follow does NOT use smooth scrolling", () => {
    const follow = src.slice(src.indexOf("const onScroll"), src.indexOf("const [tailExpanded"));
    expect(follow).not.toContain("smooth");
  });

  test("the scroll container keeps its own handler after the wrapper lands", () => {
    expect(src).toContain("ref={scrollBox} onScroll={onScroll}");
  });
});

/**
 * Round 31 — only the USER stops the follow. A scroll event can come from the
 * browser (scroll anchoring when the 50-item tail drops an item), so it may only
 * re-latch; wheel / keys / the scrollbar are the intent signals.
 */
describe("isUnfollowIntent", () => {
  test("wheel up stops the follow, wheel down does not", () => {
    expect(isUnfollowIntent({ type: "wheel", deltaY: -40 })).toBe(true);
    expect(isUnfollowIntent({ type: "wheel", deltaY: 40 })).toBe(false);
  });
  test("reading-back keys stop it, unless typed in an editable target", () => {
    for (const key of ["ArrowUp", "PageUp", "Home"]) {
      expect(isUnfollowIntent({ type: "keydown", key })).toBe(true);
      expect(isUnfollowIntent({ type: "keydown", key, targetIsEditable: true })).toBe(false);
    }
    expect(isUnfollowIntent({ type: "keydown", key: "a" })).toBe(false);
  });
  test("pinch-zoom wheel and a wheel a nested card scroller takes are not intent", () => {
    expect(isUnfollowIntent({ type: "wheel", deltaY: -40, ctrlKey: true })).toBe(false);
    expect(isUnfollowIntent({ type: "wheel", deltaY: -40, nestedScrollsUp: true })).toBe(false);
  });
  test("the scrollbar zone is measured inward from the edge (overlay scrollbars)", () => {
    expect(isScrollbarHit(1050, 1050)).toBe(true);
    expect(isScrollbarHit(1034, 1050)).toBe(true);
    expect(isScrollbarHit(1033, 1050)).toBe(false);
  });
  test("a pointerdown stops it only on the scrollbar; a bare scroll event does not", () => {
    expect(isUnfollowIntent({ type: "pointerdown", onScrollbar: true })).toBe(true);
    expect(isUnfollowIntent({ type: "pointerdown" })).toBe(false);
    expect(isUnfollowIntent({ type: "scroll" })).toBe(false);
  });
});

describe("followAfter", () => {
  test("wheel up, growth in the same frame, then the anchoring scroll → stays off", () => {
    let f = followAfter(true, { type: "wheel", deltaY: -40 });
    expect(f).toBe(false);
    f = followAfter(f, { type: "resize" });
    f = followAfter(f, { type: "scroll", movedDown: false, nearBottom: true });
    expect(f).toBe(false);
  });
  test("following + growth stays on", () => {
    expect(followAfter(true, { type: "resize" })).toBe(true);
  });
  test("a scroll re-latches only when it moved down AND is near the bottom", () => {
    expect(followAfter(false, { type: "scroll", movedDown: true, nearBottom: true })).toBe(true);
    expect(followAfter(false, { type: "scroll", movedDown: true, nearBottom: false })).toBe(false);
    expect(followAfter(false, { type: "scroll", movedDown: false, nearBottom: true })).toBe(false);
  });
  test("a scroll never clears the follow", () => {
    expect(followAfter(true, { type: "scroll", movedDown: false, nearBottom: false })).toBe(true);
  });
  test("…unless it moved UP while a pointer is held in the box (drag-select autoscroll, touch pan)", () => {
    expect(followAfter(true, { type: "scroll", movedUp: true, pointerHeld: true })).toBe(false);
    expect(followAfter(true, { type: "scroll", movedUp: true, pointerHeld: false })).toBe(true);
    expect(followAfter(true, { type: "scroll", movedDown: true, nearBottom: true, pointerHeld: true })).toBe(true);
    expect(followAfter(true, { type: "scroll", pointerHeld: true })).toBe(true); // no movement
  });
});

describe("shouldPin (growth while following)", () => {
  test("agent growth pins", () => {
    expect(shouldPin(true, 10_000, -Infinity)).toBe(true);
    expect(shouldPin(true, 10_000, 10_000 - USER_GROWTH_MS)).toBe(true);
  });
  test("growth right after a click in the column (a card expanding) does not", () => {
    expect(shouldPin(true, 10_000, 10_000 - 50)).toBe(false);
    expect(shouldPin(true, 10_000, 10_000 - USER_GROWTH_MS + 1)).toBe(false);
  });
  test("never while not following", () => {
    expect(shouldPin(false, 10_000, -Infinity)).toBe(false);
  });
});

describe("follow wiring (source scan)", () => {
  const src = readFileSync(path.join(process.cwd(), "src/renderer/src/components/Transcript.tsx"), "utf8");
  test("the ResizeObserver hangs off a callback ref (the column mounts late in an empty session) and obeys follow.current", () => {
    expect(src).toMatch(/new ResizeObserver\([\s\S]{0,200}follow\.current[\s\S]{0,120}scrollIntoView/);
    expect(src).toContain("ref={column}");
    expect(src).toMatch(/const column = useCallback/);
  });
  test("keys are heard on window; wheel and pointerdown on the box", () => {
    expect(src).toContain('window.addEventListener("keydown"');
    expect(src).toContain("onWheel=");
    expect(src).toContain("onPointerDown=");
  });
  test("the scroll box's ResizeObserver hangs off a callback ref too (it can mount after the rail)", () => {
    expect(src).toMatch(/const scrollBox = useCallback/);
    expect(src).not.toContain("}, [hasRail]);");
  });
  test("a hidden tab neither measures nor hears keys", () => {
    expect(src).toContain("if (!box.clientWidth) return;");
    expect(src).toMatch(/offsetParent === null\) return;/);
  });
  test("a body-focus key counts only for the transcript last pointed at", () => {
    expect(src).toMatch(/let lastPointerBox/);
    expect(src).toMatch(/t === document\.body && lastPointerBox !== scrollRef\.current/);
  });
  test("a search jump stops the follow before it scrolls", () => {
    expect(src).toMatch(/lastMatch\.current = matchKey;\s*setFollow\(false\);[^\n]*\n\s*ranges\[active\]/);
  });
  test("scroll anchoring stays on", () => {
    expect(src).not.toContain("overflow-anchor");
  });
});
