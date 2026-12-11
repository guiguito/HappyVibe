import { describe, expect, test } from "vitest";
import path from "node:path";
import fs from "node:fs";
import {
  FEATURED_PROVIDER_IDS,
  IMAGE_MODELS,
  OAUTH_CATALOG,
  OAUTH_NOT_ENABLED,
  PROVIDER_CATALOG,
  REGISTRY_MODELS,
} from "../src/main/providerCatalog.generated";
import { KEY_RESOLVED_PLAN_PROVIDERS, PLAN_PROVIDERS } from "../src/main/calls";
import { offeredImageModels } from "../pi-runtime/extensions/hv-images";
import imageProbe from "../tools/provider-catalog/image-probe.json";
import { haveRuntime, piAiDist } from "../tools/pi-ai-dir.mjs";

/**
 * Pin-bump gate for the generated provider catalog (key-free).
 *
 * This does NOT re-read the committed file and agree with itself — it re-derives
 * the answer from the vendored pi-ai registry and asserts the committed data
 * still matches. A Pi pin bump that adds, removes or re-shapes a provider
 * therefore fails HERE, loudly, instead of silently drifting past the app.
 *
 * Skips itself when pi-runtime/node_modules is absent (fresh clone, CI without
 * the runtime install) rather than failing for a reason that is not a defect.
 */
const RUNTIME = path.resolve(__dirname, "../pi-runtime");
const PI_AI_PROVIDERS = path.join(piAiDist(RUNTIME), "providers/all.js");
// Skip only when Pi itself is absent: gating on pi-ai's path skipped this gate when the layout moved.
const HAVE_RUNTIME = haveRuntime(RUNTIME);

interface UpstreamProvider {
  id: string;
  name?: string;
  baseUrl?: string;
  auth?: {
    apiKey?: { resolve?: (a: unknown) => Promise<unknown> };
    oauth?: { loginLabel?: string; isSubscription?: boolean };
  };
  getModels?: () => unknown;
}

/** Ids the generator pins to one of several names (ENV_VAR_PIN in tools/provider-catalog/build.ts). */
const PINNED = new Set(["anthropic", "qwen-token-plan", "qwen-token-plan-individual", "qwen-token-plan-cn", "qwen-token-plan-individual-cn"]);

/** The providers the Pi CLI we spawn registers — see "the Pi CLI's provider list" below. */
async function upstream(): Promise<UpstreamProvider[]> {
  const mod = (await import(PI_AI_PROVIDERS)) as {
    builtinProviders: () => UpstreamProvider[];
    googleAiUltraProvider: (client: unknown) => UpstreamProvider;
  };
  return [...mod.builtinProviders(), mod.googleAiUltraProvider({})];
}

/** Upstream's own env-var list, read by recording the calls `resolve` makes. */
async function envVarsOf(p: UpstreamProvider): Promise<string[]> {
  const asked: string[] = [];
  if (!p.auth?.apiKey?.resolve) return asked;
  try {
    await p.auth.apiKey.resolve({
      ctx: { env: async (n: string) => void asked.push(n) },
      credential: undefined,
      signal: { throwIfAborted() {}, aborted: false },
    });
  } catch {
    /* google-vertex reaches for an ambient-credentials helper; what it recorded is enough. */
  }
  return asked;
}

function modelsOf(p: UpstreamProvider): unknown[] {
  const raw = p.getModels?.() as unknown;
  return Array.isArray(raw) ? raw : Object.values(raw ?? {});
}

describe.skipIf(!HAVE_RUNTIME)("generated provider catalog (Pi pin-bump gate)", () => {
  test("IMAGE_MODELS is exactly the image models the probe saw work through Pi, cheapest first", async () => {
    const mod = (await import(PI_AI_PROVIDERS)) as { getBuiltinImageModels: (p: string) => Array<{ id: string; name?: string }> };
    expect(IMAGE_MODELS).toEqual(offeredImageModels(mod.getBuiltinImageModels("openrouter"), imageProbe as never));
  });

  test("every image model Pi lists has a probe verdict — a bump that adds one fails here: run tools/image-model-probe.mjs --skip-known", async () => {
    const mod = (await import(PI_AI_PROVIDERS)) as { getBuiltinImageModels: (p: string) => Array<{ id: string }> };
    const probed = new Set(Object.keys((imageProbe as { models: Record<string, unknown> }).models));
    const routers = new Set(["openrouter/auto", "openrouter/auto-beta", "openrouter/auto-code"]);
    const missing = mod.getBuiltinImageModels("openrouter").map((x) => x.id).filter((id) => !routers.has(id) && !probed.has(id));
    expect(missing).toEqual([]);
  });

  // Pi 1.7 lists Radius image models too. Not offered: the image tool and IMAGE_MODELS are
  // OpenRouter-only (the generator reads only "openrouter"), so this is no change — decided 2026-12-11.
  test("only OpenRouter and Radius ship image models — a third provider is a product decision, not drift", async () => {
    const mod = (await import(PI_AI_PROVIDERS)) as { getBuiltinImageModels: (p: string) => unknown[] };
    for (const p of await upstream()) {
      if (p.id === "openrouter" || p.id === "radius") continue;
      expect(mod.getBuiltinImageModels(p.id), `${p.id} now ships image models`).toHaveLength(0);
    }
  });

  test("the registry is reachable at the path the generator uses", async () => {
    // The reach itself is the contract: if a bump moves pi-ai somewhere piAiDist doesn't look,
    // the generator produces nothing — so assert the path, not just the data.
    expect(fs.existsSync(PI_AI_PROVIDERS), PI_AI_PROVIDERS).toBe(true);
    expect((await upstream()).length).toBeGreaterThan(30);
  });

  test("every catalog row's env var is the one upstream actually reads", async () => {
    const byId = new Map((await upstream()).map((p) => [p.id, p]));
    for (const row of PROVIDER_CATALOG) {
      const p = byId.get(row.id);
      expect(p, `catalog lists "${row.id}" but pi-ai no longer ships it`).toBeDefined();
      const vars = await envVarsOf(p!);
      expect(vars, `${row.id} env vars`).toContain(row.envVar);
      // Multi-var providers are excluded by the generator, except the ids it pins (ENV_VAR_PIN).
      if (!PINNED.has(row.id)) expect(vars, `${row.id} should be single-key`).toHaveLength(1);
    }
  });

  test("every row's provider ids share that one env var", async () => {
    const byId = new Map((await upstream()).map((p) => [p.id, p]));
    for (const row of PROVIDER_CATALOG) {
      for (const id of row.providerIds) {
        const p = byId.get(id);
        expect(p, `${row.id} claims to unlock "${id}"`).toBeDefined();
        const vars = await envVarsOf(p!);
        if (PINNED.has(id)) expect(vars, `${id} (unlocked by ${row.id})`).toContain(row.envVar);
        else expect(vars, `${id} (unlocked by ${row.id})`).toEqual([row.envVar]);
      }
    }
  });

  test("no env var is claimed by two rows", () => {
    // Two rows over one variable would make one key look like two and report a
    // key for a provider the user never configured.
    const seen = new Set<string>();
    for (const row of PROVIDER_CATALOG) {
      expect(seen.has(row.envVar), `${row.envVar} claimed twice`).toBe(false);
      seen.add(row.envVar);
    }
  });

  test("every single-key provider upstream ships is cataloged, or excluded for a derived reason", async () => {
    const cataloged = new Set(PROVIDER_CATALOG.flatMap((r) => r.providerIds));
    for (const p of await upstream()) {
      if (cataloged.has(p.id)) continue;
      const vars = await envVarsOf(p);
      const models = modelsOf(p);
      const baseUrl = p.baseUrl ?? (models[0] as { baseUrl?: string } | undefined)?.baseUrl ?? null;
      const derivedReason =
        !p.auth?.apiKey ||
        models.length === 0 ||
        vars.length !== 1 ||
        !baseUrl ||
        /\{[^}]+\}/.test(baseUrl) ||
        p.id === "github-copilot"; // the one product exclusion (OAuth-only here)
      expect(
        derivedReason,
        `pi-ai provider "${p.id}" is single-key with a usable base URL but is not in the catalog — ` +
          `a pin bump added a provider the app is silently not offering. Re-run: npm run catalog:providers`,
      ).toBe(true);
    }
  });

  test("§39 REGISTRY_MODELS is exactly upstream's model ids per provider", async () => {
    const derived: Record<string, string[]> = {};
    for (const p of await upstream()) {
      const ids = modelsOf(p).map((m) => (m as { id?: unknown }).id).filter((x): x is string => typeof x === "string").sort();
      if (ids.length) derived[p.id] = ids;
    }
    expect(REGISTRY_MODELS, "Re-run: npm run catalog:providers").toEqual(derived);
  });

  test("model counts and labels still match upstream", async () => {
    const byId = new Map((await upstream()).map((p) => [p.id, p]));
    for (const row of PROVIDER_CATALOG) {
      const total = row.providerIds.reduce((n, id) => n + modelsOf(byId.get(id)!).length, 0);
      expect(total, `${row.id} model count`).toBe(row.modelCount);
      expect(byId.get(row.id)!.name ?? row.id, `${row.id} label`).toBe(row.label);
    }
  });

  // Pi 1.9: google-ai-ultra is NOT in builtinProviders() (Google approves each app's client), and
  // the CLI adds it with Pi's own client. upstream() mirrors that list; if the CLI ever adds or drops
  // a provider outside builtinProviders(), this fails instead of the catalog drifting.
  test.skipIf(!HAVE_RUNTIME)("the Pi CLI's provider list is builtinProviders() plus google-ai-ultra on Pi's client", () => {
    const dir = path.join(RUNTIME, "node_modules/@earendil-works/pi-coding-agent/dist/bundle/chunks");
    const lists = fs.readdirSync(dir)
      .map((f) => /providers=\[\.\.\.builtinProviders\(\),([^\]]*)\]/.exec(fs.readFileSync(path.join(dir, f), "utf8"))?.[1])
      .filter(Boolean);
    expect(lists, "Pi moved how its CLI builds the provider list — re-derive upstream() and the generator").toEqual([
      "googleAiUltraProvider(PI_GOOGLE_AI_ULTRA_CLIENT)",
    ]);
  });

  test("the OAuth catalog is exactly upstream's flows minus the ones we refuse", async () => {
    const shipped = (await upstream())
      .filter((p) => p.auth?.oauth && modelsOf(p).length > 0)
      .map((p) => p.id)
      .sort();
    const offered = OAUTH_CATALOG.map((p) => p.id).sort();
    const refused = Object.keys(OAUTH_NOT_ENABLED).sort();
    expect(
      [...offered, ...refused].sort(),
      "pi-ai ships an OAuth flow HappyVibe neither offers nor names as refused — " +
        "enabling one is a product decision, not a pin side effect",
    ).toEqual(shipped);
    // Pi 0.86.1 added `meta` (Muse) and `radius`; both offered — decided 2026-09-21,
    // consistent with OAUTH_NOT_ENABLED being empty by design. Pi 0.99 added `openai`
    // (Sign in with ChatGPT; openai-codex became "(legacy)"); offered on the same rule.
    // Pi 1.9 added `google-ai-ultra` (Google AI Ultra plan, on Pi's own Google client); offered —
    // decided 2026-12-11.
    expect(offered).toEqual([
      "anthropic", "github-copilot", "google-ai-ultra", "kimi-coding", "meta", "openai", "openai-codex", "openrouter", "radius", "xai",
    ]);
  });

  test("every subscription provider that also takes a key is key-resolved for billing", async () => {
    // §19: a provider that is BOTH a subscription sign-in and a plain API key
    // cannot be classified by id alone — the session file records only the
    // provider, so main resolves it by key presence at query time. Deriving the
    // expected set from upstream means a pin bump that adds such a provider
    // fails HERE, rather than silently reporting a covered subscription's
    // tokens as dollars owed (the openai-codex defect PLAN_PROVIDERS exists for).
    const offered = new Set(PROVIDER_CATALOG.flatMap((r) => r.providerIds));
    const expected = (await upstream())
      .filter((p) => p.auth?.oauth?.isSubscription && p.auth?.apiKey && offered.has(p.id))
      .map((p) => p.id)
      .sort();
    expect([...KEY_RESOLVED_PLAN_PROVIDERS].sort()).toEqual(expected);

    // The rest of the subscriptions are sign-in only here, so the id alone says "plan". Pi 1.9's
    // google-ai-ultra (models priced $0) showed "$0.00", not "plan", until this was derived.
    const signInOnly = (await upstream())
      .filter((p) => p.auth?.oauth?.isSubscription && !offered.has(p.id))
      .map((p) => p.id)
      .sort();
    expect([...PLAN_PROVIDERS].sort()).toEqual(signInOnly);

    // And the unconditional ones must NOT be key-resolved: they offer no key we
    // ever ask for, so "no key configured" is not evidence of anything.
    for (const id of PLAN_PROVIDERS) expect(KEY_RESOLVED_PLAN_PROVIDERS).not.toContain(id);

    // A sign-in that mints a METERED key is not a plan provider on either list.
    expect(KEY_RESOLVED_PLAN_PROVIDERS).not.toContain("openrouter");
    expect([...PLAN_PROVIDERS]).not.toContain("openrouter");
  });

  test("the multi-field cloud providers stay out (PRD-deferred)", () => {
    const ids = PROVIDER_CATALOG.flatMap((r) => r.providerIds);
    // `radius` GRADUATED off this list at Pi 0.86.1: the offline Radius catalog gave
    // it a single RADIUS_API_KEY and a base URL, so the derived exclusion that kept
    // it out stopped applying. It is now offered (decided 2026-09-21). The rest
    // still need more than one field, which is what this pins.
    for (const id of ["amazon-bedrock", "google-vertex", "azure-openai-responses", "cloudflare-ai-gateway", "cloudflare-workers-ai"]) {
      expect(ids, `${id} must not be offered as a one-key provider`).not.toContain(id);
    }
  });

  test("the featured five exist, keep their env vars, and lead the list", () => {
    const by = new Map(PROVIDER_CATALOG.map((r) => [r.id, r]));
    expect([...FEATURED_PROVIDER_IDS]).toEqual(["deepseek", "anthropic", "openai", "google", "openrouter"]);
    for (const id of FEATURED_PROVIDER_IDS) expect(by.get(id), `featured "${id}" missing`).toBeDefined();
    // The exact strings the app shipped before the catalog existed.
    expect(by.get("google")!.envVar).toBe("GEMINI_API_KEY");
    expect(by.get("deepseek")!.envVar).toBe("DEEPSEEK_API_KEY");
    expect(by.get("anthropic")!.envVar).toBe("ANTHROPIC_API_KEY");
    expect(by.get("openai")!.envVar).toBe("OPENAI_API_KEY");
    expect(by.get("openrouter")!.envVar).toBe("OPENROUTER_API_KEY");
  });

  test("a base URL is absolute and placeholder-free, or null", () => {
    for (const row of PROVIDER_CATALOG) {
      if (row.baseUrl === null) continue;
      expect(row.baseUrl, `${row.id}`).toMatch(/^https:\/\//);
      expect(row.baseUrl, `${row.id} carries an unsubstituted placeholder`).not.toMatch(/\{[^}]+\}/);
    }
  });
});
