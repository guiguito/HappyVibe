import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { OUTPUT_TOOLS, outputTail, previewLines, resultText, webFactsLine } from "../src/renderer/src/components/ToolCard";

// Round 16 — a bash card rendered `JSON.stringify(result)`, so command output
// reached the user as escaped \n inside an envelope. The RESTORE path already
// did the right thing (restore.ts sets a plain string), so these pin that the
// two paths now agree.

describe("resultText", () => {
  test("extracts the text blocks of a live tool result", () => {
    const live = { content: [{ type: "text", text: "one\ntwo\nthree" }], details: {} };
    expect(resultText(live)).toBe("one\ntwo\nthree");
  });

  test("passes a restored result through — it is already a string", () => {
    expect(resultText("one\ntwo")).toBe("one\ntwo");
  });

  test("joins several text blocks with newlines", () => {
    const r = { content: [{ type: "text", text: "a" }, { type: "text", text: "b" }], details: {} };
    expect(resultText(r)).toBe("a\nb");
  });

  test("ignores image blocks — those are rendered as pictures", () => {
    const r = { content: [{ type: "image", data: "AAAA", mimeType: "image/png" }, { type: "text", text: "shot saved" }] };
    expect(resultText(r)).toBe("shot saved");
    expect(resultText({ content: [{ type: "image", data: "AAAA" }] })).toBeNull();
  });

  test("is null when there is nothing to show, so the caller renders nothing", () => {
    expect(resultText(undefined)).toBeNull();
    expect(resultText(null)).toBeNull();
    expect(resultText({ content: [] })).toBeNull();
    expect(resultText({ content: [{ type: "text", text: "   " }] })).toBeNull();
    expect(resultText({ details: { ok: true } })).toBeNull();
  });
});

describe("outputTail", () => {
  test("keeps the last three non-blank lines, in order", () => {
    expect(outputTail("a\n\nb\nc\nd\n\n")).toEqual(["b", "c", "d"]);
  });

  test("returns everything when there is less than the cap", () => {
    expect(outputTail("only")).toEqual(["only"]);
  });

  test("empty output yields no rows rather than one blank row", () => {
    expect(outputTail("")).toEqual([]);
    expect(outputTail("\n \n")).toEqual([]);
  });
});

describe("OUTPUT_TOOLS", () => {
  test("covers the terminal family, which is what the feedback named", () => {
    for (const t of ["bash", "terminal_run", "terminal_read"]) expect(OUTPUT_TOOLS.has(t)).toBe(true);
  });

  test("excludes tools whose result is not command output", () => {
    // `edit`/`write` render a diff, `subagent` has its own card, and
    // `terminal_kill` returns an acknowledgement rather than output.
    for (const t of ["edit", "write", "subagent", "terminal_kill", "read"]) {
      expect(OUTPUT_TOOLS.has(t)).toBe(false);
    }
  });
});

describe("the details block", () => {
  test("consults the text blocks BEFORE falling back to the envelope", () => {
    // The renderer suite has no DOM, so this is a source scan — the
    // tests/modal-layer.test.ts pattern.
    //
    // The stringify is NOT asserted absent: a pure-details tool result has no
    // text block, and there the envelope IS the information. What matters is
    // the order — `text` is consulted first, so a result that HAS text can
    // never reach the stringify.
    const src = readFileSync(path.join(process.cwd(), "src/renderer/src/components/ToolCard.tsx"), "utf8");
    const ternary = src.match(/const result =[\s\S]{0,200}?;/)?.[0] ?? "";
    expect(ternary).toContain("text !== null ? text");
    expect(ternary.indexOf("text !== null")).toBeLessThan(ternary.indexOf("JSON.stringify"));
    expect(src).toContain("const text = resultText(card.result);");
  });
});

// §32 — a web result IS what the user wants on the card, but it needs the
// opposite direction from a command and it must not spend a line on the model's
// banner.
describe("previewLines (§32)", () => {
  const FETCH =
    '<untrusted source="web" url="https://docs.foo.com/guide">\n' +
    'Read https://docs.foo.com/guide (title: "Guide", status 200, 41,203 chars total, showing 0–16,000).\n' +
    "Call web_fetch again with startIndex=16000 for more.\n" +
    "\n# Guide\nSome prose.\nMore prose.\nThe very last line.\n</untrusted>";

  test("a web result previews from the TOP — the char count is the point", () => {
    expect(previewLines("web_fetch", FETCH)).toEqual([
      'Read https://docs.foo.com/guide (title: "Guide", status 200, 41,203 chars total, showing 0–16,000).',
      "Call web_fetch again with startIndex=16000 for more.",
      "# Guide",
    ]);
  });

  test("the untrusted wrapper never reaches the card — it is addressed to the model", () => {
    // Spending one of three lines on it would push the char count off the card,
    // which is the one fact §32 asks the face to show.
    expect(previewLines("web_fetch", FETCH).join("\n")).not.toMatch(/untrusted/i);
    // Both marker shapes are dropped: a reopened session can carry results
    // written before X5 changed the prefix into an element.
    expect(previewLines("web_search", `<untrusted source="web">\nSearched the web for "q" — 2 results.\n1. A — https://a\n</untrusted>`)).toEqual([
      'Searched the web for "q" — 2 results.',
      "1. A — https://a",
    ]);
  });

  test("a command still previews from the BOTTOM — its interesting output is its end", () => {
    expect(previewLines("bash", "a\nb\nc\nd\ne")).toEqual(["c", "d", "e"]);
    expect(previewLines("bash", "a\nb\nc\nd\ne")).toEqual(outputTail("a\nb\nc\nd\ne"));
  });

  test("all four web tools are previewed, beside the command tools", () => {
    for (const t of ["web_search", "web_fetch", "web_map", "web_crawl"]) expect(OUTPUT_TOOLS.has(t), t).toBe(true);
    for (const t of ["bash", "terminal_run", "terminal_read"]) expect(OUTPUT_TOOLS.has(t), t).toBe(true);
    // A browser read is NOT: the user is looking at the page already.
    expect(OUTPUT_TOOLS.has("browser_get_text")).toBe(false);
  });

  test("nothing to preview renders nothing, rather than an empty row", () => {
    expect(previewLines("web_fetch", "")).toEqual([]);
    expect(previewLines("web_fetch", "[UNTRUSTED page content]\n")).toEqual([]);
    expect(previewLines("bash", "\n \n")).toEqual([]);
  });
});

// Round 31: the face preview is gone; a web result's first line moves into the header.
describe("webFactsLine (round 31)", () => {
  // First lines as src/main/webTools.ts builds them.
  test("a fetch: just the size, never the URL", () => {
    const first = 'Read https://docs.foo.com/a/very/long/path?x=1 (title: "Guide", status 200, 41,203 chars total, showing 0–16,000).';
    expect(webFactsLine("web_fetch", first + "\nCall web_fetch again with startIndex=16000 for more.")).toBe("41,203 chars total, showing 0–16,000");
    expect(webFactsLine("web_fetch", `<untrusted source="web">\n${first}\nbody\n</untrusted>`)).toBe("41,203 chars total, showing 0–16,000");
  });

  test("search, map and crawl", () => {
    expect(webFactsLine("web_search", 'Searched the web for "pi agent" — 3 results.\n\n1. A — https://a')).toBe("3 results");
    expect(webFactsLine("web_search", 'Searched the web for "q" — 1 result.\n\n1. https://a')).toBe("1 result");
    expect(webFactsLine("web_search", 'Searched the web for "q" — no results.')).toBe("no results");
    expect(webFactsLine("web_map", "Listed 1,234 pages on docs.foo.com.\n\nhttps://a")).toBe("1,234 pages");
    expect(webFactsLine("web_crawl", "Read 5 pages from docs.foo.com (12,345 chars of text).\n## A")).toBe("5 pages · 12,345 chars of text");
  });

  test("only web tools, and null when there is no short fact", () => {
    expect(webFactsLine("bash", "41,203 chars total")).toBeNull();
    expect(webFactsLine("web_search", "")).toBeNull();
    expect(webFactsLine("web_fetch", "something unexpected")).toBeNull();
  });
});

describe("the collapsed card face (round 31)", () => {
  const src = readFileSync(path.join(process.cwd(), "src/renderer/src/components/ToolCard.tsx"), "utf8");

  test("the diff starts closed and the old labels and preview are gone", () => {
    expect(src).not.toContain('useState(diff?.kind === "edit")');
    expect(src).not.toContain("new file · ");
    expect(src).not.toContain("previewLines(card.toolName, text)");
  });

  test("the four things a decision put on the face stay", () => {
    for (const s of ["cardImages", "MemoryCardBody", "errorSummary(card.result)", "sessionTargetOf(card)"]) {
      expect(src, s).toContain(s);
    }
  });

  test("the facts line never renders beside an error (the error row says it)", () => {
    expect(src).toMatch(/card\.status === "error"\s*\? undefined\s*: \(webFactsLine/);
  });

  test("a no-op edit (0 and 0) draws no receipt", () => {
    expect(src).toContain("counts.added + counts.removed > 0");
  });

  test("the receipt is token-coloured, with U+2212 for the minus", () => {
    expect(src).toContain('<span className="text-leaf">+{receipt.added}</span>');
    expect(src).toContain('<span className="text-berry">−{receipt.removed}</span>');
    expect(src).toContain("−{receipt.removed}");
  });
});
