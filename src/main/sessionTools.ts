/**
 * PRD §17 round 30 — the session tools' rules, PURE (no electron, no fs) so vitest drives
 * them directly. Main owns every rule (scope, ownership, cap): the bridge does not know
 * which project a session belongs to, and a gate on the untrusted-adjacent side is not a gate.
 */

/** One cleaning rule for every name: trimmed, single-spaced, at most 80 characters. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 80);
}
