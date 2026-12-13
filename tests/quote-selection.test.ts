import { describe, it, expect } from "vitest";
import { quotableSelection, toQuote } from "../src/renderer/src/quoteSelection";

describe("toQuote", () => {
  it("prefixes every line", () => {
    expect(toQuote("a\nb")).toBe("> a\n> b");
  });
  it("trims surrounding blank lines", () => {
    expect(toQuote("\n\na\nb\n\n")).toBe("> a\n> b");
  });
  it("keeps a blank line inside as a bare marker", () => {
    expect(toQuote("a\n\nb")).toBe("> a\n>\n> b");
  });
});

describe("quotableSelection", () => {
  const inside = { anchorInside: true, focusInside: true };
  it("is null for empty or whitespace text", () => {
    expect(quotableSelection({ text: "", ...inside })).toBeNull();
    expect(quotableSelection({ text: " \n ", ...inside })).toBeNull();
  });
  it("is null unless BOTH ends are inside the transcript", () => {
    expect(quotableSelection({ text: "x", anchorInside: true, focusInside: false })).toBeNull();
    expect(quotableSelection({ text: "x", anchorInside: false, focusInside: true })).toBeNull();
  });
  it("returns the text as selected otherwise — first-line indentation included (toQuote drops blank lines)", () => {
    expect(quotableSelection({ text: "  if (x) {\n    y();\n", ...inside })).toBe("  if (x) {\n    y();\n");
    expect(toQuote("  if (x) {\n    y();\n")).toBe(">   if (x) {\n>     y();");
  });
});
