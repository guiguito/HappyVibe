/**
 * Round 31: quote a transcript selection into the composer. Pure and import-free —
 * the renderer imports it, so it must not reach Node.
 */

/** Markdown blockquote: every line prefixed, surrounding blank lines dropped. */
export function toQuote(text: string): string {
  return text
    .replace(/^\s*\n|\s+$/g, "")
    .split("\n")
    .map((l) => (l.trim() === "" ? ">" : `> ${l}`))
    .join("\n");
}

/** The text worth quoting, or null: a selection counts only when BOTH ends are
 *  inside the transcript (one that runs into the composer or sidebar is not a
 *  quote of the conversation) and it holds more than whitespace. Returned as selected: `toQuote` drops
 *  the surrounding blank lines. */
export function quotableSelection(sel: { text: string; anchorInside: boolean; focusInside: boolean }): string | null {
  if (!sel.anchorInside || !sel.focusInside) return null;
  // Untrimmed: a code line's leading indentation is part of the quote.
  return sel.text.trim() === "" ? null : sel.text;
}
