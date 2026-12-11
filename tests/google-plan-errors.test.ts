import { describe, expect, test } from "vitest";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describeProviderError } from "../src/main/providerError";
import { haveRuntime, piAiDist } from "../tools/pi-ai-dir.mjs";

/**
 * Pi 1.9's Google AI Ultra plan errors, built by Pi's OWN classifier (no hand-typed text), must
 * not get a card that says "retry" or "re-enter the key": the plan's allowance resets monthly, a
 * model off the plan never works, and a sign-in has no key. Pi's agent retry refuses the first two
 * (`isRetryableAssistantError`); our card must agree with it.
 */
const RUNTIME = path.resolve(__dirname, "../pi-runtime");
const HAVE = haveRuntime(RUNTIME);
const load = async () => {
  const dist = piAiDist(RUNTIME);
  const g = await import(pathToFileURL(path.join(dist, "api/google-interactions-errors.js")).href);
  const r = await import(pathToFileURL(path.join(dist, "utils/retry.js")).href);
  return { classify: g.classifyGoogleInteractionsError, retryable: r.isRetryableAssistantError };
};
const body = (message: string, details: unknown[] = []) => JSON.stringify({ error: { code: 429, message, status: "RESOURCE_EXHAUSTED", details } });
const quota = (quotaId: string, quotaValue: string) => ({ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId, quotaValue }] });

describe.skipIf(!HAVE)("Google AI Ultra plan errors (Pi 1.9)", () => {
  const cases = [
    { name: "allowance, Google's own text", status: 429, retryAfter: "86400", body: body("You've reached your monthly Google AI Ultra allowance in third-party apps.") },
    { name: "allowance, Pi's hint (sanitized text)", status: 429, retryAfter: "86400", body: body("Rate limit exceeded (tokens per month)", [quota("TokensPerMonth", "1000")]) },
  ];

  for (const c of cases) {
    test(`${c.name}: Pi refuses to retry, and so does the card`, async () => {
      const { classify, retryable } = await load();
      const { message, final } = classify({ status: c.status, headers: new Headers({ "retry-after": c.retryAfter }), modelId: "gemini-4-neon", body: c.body });
      expect(final, message).toBe(true);
      expect(retryable({ stopReason: "error", errorMessage: message }), message).toBe(false);
      const d = describeProviderError(message);
      expect(d.retriable, message).toBe(false);
      expect(d.kind, message).toBe("balance");
      expect(d.headline).toMatch(/allowance/i);
    });
  }

  test("a model off the plan: never retried, and the card says pick another model", async () => {
    const { classify, retryable } = await load();
    const { message } = classify({ status: 429, headers: new Headers(), modelId: "gemini-4-argon", body: body("Rate limit exceeded (limit: 0 tokens per month)") });
    expect(retryable({ stopReason: "error", errorMessage: message }), message).toBe(false);
    const d = describeProviderError(message);
    expect(d.retriable, message).toBe(false);
    expect(d.kind).toBe("model_not_found");
    expect(`${d.headline} ${d.hint}`).toMatch(/plan/i);
  });

  test("an account without the plan: not 'rejected the API key' — there is no key", async () => {
    const { classify } = await load();
    for (const status of [402, 403]) {
      const { message } = classify({ status, headers: new Headers(), modelId: "gemini-4-neon", body: JSON.stringify({ error: { code: status, message: "Forbidden" } }) });
      const d = describeProviderError(message);
      expect(d.retriable, message).toBe(false);
      expect(d.headline, message).not.toMatch(/rejected the API key/i);
      expect(d.hint, message).not.toMatch(/re-enter the key/i);
      expect(d.headline, message).toMatch(/plan/i);
    }
  });
});
