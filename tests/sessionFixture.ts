/** Round 30: a linear Pi session file for the session-tools tests (history.test.ts's shape). */
export function jsonl(entries: Record<string, unknown>[]): string {
  let parent: string | null = null;
  return entries
    .map((e) => {
      const line = JSON.stringify({ parentId: parent, ...e });
      parent = e.id as string;
      return line;
    })
    .join("\n");
}
const msg = (role: string) => (id: string, text: string, ts: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: "message", id, timestamp: new Date(ts).toISOString(),
  message: { role, content: [{ type: "text", text }], timestamp: ts, ...extra },
});
export const userMsg = msg("user");
export const asstMsg = msg("assistant");
/** N user/assistant turns, "turn i" / "turn i answer". */
export function turns(n: number, first = "Add dark mode"): string {
  const out: Record<string, unknown>[] = [];
  for (let i = 1; i <= n; i++) {
    out.push(userMsg(`u${i}`, i === 1 ? first : `turn ${i}`, i * 10));
    out.push(asstMsg(`a${i}`, `turn ${i} answer`, i * 10 + 1));
  }
  return jsonl(out);
}
