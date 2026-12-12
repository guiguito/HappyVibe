// §13 round 26: coreOff becomes `--exclude-tools` args — only real core names survive a
// hand-edited config or a bad IPC payload, and a non-array never throws.
import { normalizeCoreOff } from "../../pi-runtime/extensions/hv-builtins";
import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { BYOK_PROVIDERS, buildProviderEnv, keySource, type ByokProvider, type KeySource } from "./providers";
import { customEndpointEnv, type CustomEndpoint } from "./modelsJson";
import type { WindowRecord } from "./windowLayout";
import { mcpSecretEnvVar } from "./mcpSecretName";
import { resolveBypass as resolveBypassPure } from "./bypass";
import { clampSessionsMax } from "./sessionTools";
import { PRIVACY_SWITCHES, lockedByEnv, type Env, type SwitchKey } from "./privacySwitches";
import { OFFICIAL_MARKETPLACE } from "./plugins/officialMarketplace";
import { mergeTerminalSettings, type TerminalSettings } from "./terminalSettings";
import { mergeVoiceSettings, type VoiceSettings } from "./voice/settings";
import { disabledAgentOverrides, tintinwebSettings, withCompaction, withRetryPolicy } from "./subagentSettings";
import { DEFAULT_DENSITY, isDensity, type Density } from "./density";
import { DEFAULT_COLOR_SCHEME, isColorScheme, type ColorScheme } from "./colorScheme";
import { resolveWebService, type ResolvedWebService } from "./webTools";
import { webDefaultServiceAllowed } from "./remoteConfig/client";

const file = () => path.join(app.getPath("userData"), "config.json");

interface ConfigFile {
  /** legacy single-key format (pre-B3) — migrated to keys.deepseek on read */
  apiKey?: string;
  /** per-provider safeStorage-encrypted keys, base64 */
  keys?: Partial<Record<ByokProvider, string>>;
  defaultModel?: { provider: string; modelId: string };
  /** §16 round 16: global thinking level. Session overrides live on SessionMeta. */
  defaultThinking?: string;
  /** B7: user has seen (or dismissed) the onboarding wow-flow. */
  onboardingSeen?: boolean;
  /**
   * §36: the star nudge stays silent until this ISO instant. Absent = due now.
   * One field rather than three (shown-count + last-shown + starred): one field
   * cannot disagree with itself, and both outcomes are the same write with a
   * different number of days.
   */
  starNudgeUntil?: string;
  // §30 round 18: the changelog dot's stored version lived here and is gone
  // with the dot. A stale key left in an existing config.json is inert —
  // nothing reads it and `load()` does not validate unknown fields — so there
  // is no migration.
  /** Round 3 #14: persistent "bypass all permissions" — global default + per-
      workspace override (tri-state: absent = inherit global). */
  bypassAll?: boolean;
  /** Round 11: set only when the user turns OFF open-files context (default on). */
  openFilesContextOff?: boolean;
  crashReportsOff?: boolean;
  /** §39: usage statistics off (absent = on, the crashReportsOff shape). */
  usageStatsOff?: boolean;
  /** Privacy round (2026-10-09): each set only when the user turns that connection OFF
      (absent = on). The keys are PRIVACY_SWITCHES' `off`. */
  feedbackButtonOff?: boolean;
  sessionPulseOff?: boolean;
  remoteConfigOff?: boolean;
  updateCheckOff?: boolean;
  modelListOff?: boolean;
  /** §38: set only when the user turns OFF automatic update downloads (default on). */
  autoUpdate?: false;
  workspaceBypass?: Record<string, boolean>;
  /** §9: Rewind keeps a copy of the workspace's files — global default + per-workspace
      override (the bypass shape). Set only when OFF (absent = on). */
  fileRewindOff?: true;
  workspaceFileRewind?: Record<string, boolean>;
  /** §14 Skills: external skill dirs linked in place (e.g. ~/.claude/skills).
      Scanned for skills that still go through review-before-active. */
  linkedSkillDirs?: string[];
  /** §24 Commands: external prompt-template dirs linked in place (e.g.
      ~/.claude/commands). Same review-before-active gate as linkedSkillDirs. */
  linkedPromptTemplateDirs?: string[];
  /** §16 (2026-07-30): user-defined OpenAI-compatible endpoints. */
  customEndpoints?: CustomEndpoint[];
  /** safeStorage-encrypted keys for those endpoints, base64, by endpoint id. */
  customKeys?: Record<string, string>;
  /** §13 round 6: global on/off for built-in custom tools (plan mode, ask_user,
      and §26's grouped Terminal entry). Global only — no per-workspace tier.
      Absent key = on (fail-open default). */
  builtinTools?: { plan?: boolean; askUser?: boolean; planAppend?: string; terminal?: boolean; intent?: boolean; browser?: boolean; web?: boolean; document?: boolean; memory?: boolean; memoryAppend?: string; schedules?: boolean; sessions?: boolean; mcp?: boolean; subagents?: boolean; workflows?: boolean; images?: boolean; skills?: boolean; coreOff?: string[] };
  /** §32: the web service main calls for the web tools. Absent = HappyVibe's
      default. Global only, like builtinTools, and read PER CALL rather than at
      spawn — the Pi child never sees the URL or the key, so a change needs no
      respawn. */
  webService?: { mode: "default" | "custom"; baseUrl?: string; keyEnc?: string };
  /** Extended prompt-cache retention (PI_CACHE_RETENTION=long). Global only,
      absent = off — the default is cheaper for short-gap sessions, see
      getLongCache. */
  longCache?: boolean;
  /** §17 round 30: how many sessions one session may have started and running at once (1–8, default 3). */
  sessionsMaxRunning?: number;
  /** §9 round 28: global auto-compaction switch; absent = ON (Pi's own default). */
  autoCompaction?: boolean;
  /** Appearance › Density (density.ts). Absent ⇒ comfortable. */
  density?: string;
  /** Appearance › Theme (colorScheme.ts). Absent ⇒ light. */
  colorScheme?: string;
  /** §13 round 27: the user's image model. Absent ⇒ the cheapest priced one (resolveImageModel). */
  imageModel?: string;
  /** §13 round 8: safeStorage-encrypted secrets for catalog-installed MCP
      servers, base64, keyed "<serverKey>:<inputId>". mcp.json holds only a
      ${HV_MCP_…} placeholder — the workspace tier writes .mcp.json at the repo
      root, so a plaintext key there would land in git history. */
  mcpSecrets?: Record<string, string>;
  /** Round 8: user-remapped keyboard shortcuts, action id → canonical binding
      ("Mod-Shift-e"). An absent id means that action keeps its default. */
  shortcuts?: Record<string, string>;
  /** §34: the last good published feedback form per Inlet database, so an
      offline open still renders something. Keyed by database id; the app reads
      whatever Inlet publishes, so this is a cache and never a schema. */
  feedback?: { formCache?: Record<string, unknown> };
  /** §25: plugin marketplaces the user has listed. Absent = the one built-in
      (the official Anthropic list). The resolver supports N; V1 ships one. */
  marketplaces?: Array<{ id: string; url: string }>;
  /** §26: terminal settings. GLOBAL only — every field is appearance or
      personal habit, and the one per-workspace candidate (the shell) belongs
      in a project's own dotfiles where every other tool will read it too.
      Stored as a partial; mergeTerminalSettings supplies and range-checks the
      rest, because this file is hand-editable and a fontSize of 0 would
      otherwise reach xterm's constructor. */
  terminal?: Partial<TerminalSettings>;
  /** §27: voice input settings. GLOBAL only, same reasoning as `terminal` —
      every field is a personal habit or a property of this machine's
      microphone. Stored as a partial; mergeVoiceSettings supplies and
      range-checks the rest, and in particular refuses an unsupported
      language, because out-of-set input produces confident garbage. */
  voice?: Partial<VoiceSettings>;
  /** §26: the centre-area tab layout, per workspace. Persisted so a renderer
      reload restores chats, files, terminals and pane sizes alike — which is
      also what makes a terminal survive ⌘R, since main never stopped owning
      the PTY. Written opaquely; the renderer owns validation and pruning
      (layoutPersist.ts), exactly as it owns the shortcut merge below. */
  layout?: Record<string, unknown>;
  /** §29: the shipped git permission rules have been written into
      permission-rules.json once. They are suggestions, not policy, so this flag
      is what makes a DELETED one stay deleted — without it every launch would
      resurrect a rule the user removed on purpose. */
  gitRulesSeeded?: boolean;
  /** §10 round 25: the one-time macOS notification that asks for permission went out. */
  attentionNotified?: boolean;
  /** §13 (2026-10-05): stored mcp: rules rewritten once for Pi's tool spelling. */
  mcpRulesMigrated?: boolean;
  /** §29 (2b): model for "Write it for me". Absent = the same cheap-flash
      resolution the session-title generator uses. Global only — it is a cost
      preference about a one-shot call, not a property of any workspace. */
  /** §19 (2026-08-30): the three model calls the app makes without a session. */
  assistantTasks?: Partial<Record<AssistantTaskId, Partial<AssistantTask>>>;
  /**
   * §12 (2026-08-30): per-agent on/off, SPARSE — only names the user actually
   * toggled. Resolution is `userChoice ?? default` (subagentSettings.ts), so
   * changing our defaults still reaches anyone who never expressed an opinion.
   */
  agentsEnabled?: Record<string, boolean>;
}

function load(): ConfigFile {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8")) as ConfigFile;
    if (raw.apiKey && !raw.keys?.deepseek) {
      raw.keys = { ...raw.keys, deepseek: raw.apiKey };
      delete raw.apiKey;
    }
    return raw;
  } catch {
    return {};
  }
}

function save(cfg: ConfigFile): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cfg));
}

function decrypt(b64: string | undefined): string | null {
  if (!b64) return null;
  try {
    return safeStorage.decryptString(Buffer.from(b64, "base64"));
  } catch {
    return null;
  }
}

function storedKeys(): Partial<Record<ByokProvider, string>> {
  const out: Partial<Record<ByokProvider, string>> = {};
  const keys = load().keys ?? {};
  for (const id of Object.keys(BYOK_PROVIDERS) as ByokProvider[]) {
    const k = decrypt(keys[id]);
    if (k) out[id] = k;
  }
  return out;
}

export function setProviderKey(provider: ByokProvider, key: string): void {
  const cfg = load();
  cfg.keys = { ...cfg.keys, [provider]: safeStorage.encryptString(key).toString("base64") };
  save(cfg);
}

export function removeProviderKey(provider: ByokProvider): void {
  const cfg = load();
  if (cfg.keys) delete cfg.keys[provider];
  save(cfg);
}

/** "env" (.env dev convenience) | "stored" (safeStorage) | null, per provider. */
export function providerKeyStatus(): Record<ByokProvider, KeySource> {
  const stored = storedKeys();
  const out = {} as Record<ByokProvider, KeySource>;
  for (const id of Object.keys(BYOK_PROVIDERS) as ByokProvider[]) out[id] = keySource(id, stored);
  return out;
}

export function listCustomEndpoints(): CustomEndpoint[] {
  return load().customEndpoints ?? [];
}

function storedCustomKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  const keys = load().customKeys ?? {};
  for (const id of Object.keys(keys)) {
    const k = decrypt(keys[id]);
    if (k) out[id] = k;
  }
  return out;
}

/** Upsert by id. `key` omitted leaves any existing key untouched. */
export function saveCustomEndpoint(e: CustomEndpoint, key?: string): void {
  const cfg = load();
  const rest = (cfg.customEndpoints ?? []).filter((x) => x.id !== e.id);
  cfg.customEndpoints = [...rest, e];
  if (key) cfg.customKeys = { ...cfg.customKeys, [e.id]: safeStorage.encryptString(key).toString("base64") };
  save(cfg);
}

export function removeCustomEndpoint(id: string): void {
  const cfg = load();
  cfg.customEndpoints = (cfg.customEndpoints ?? []).filter((x) => x.id !== id);
  if (cfg.customKeys) delete cfg.customKeys[id];
  save(cfg);
}

/** True once a key is stored — the UI shows "key saved" without reading it. */
export function customKeyStatus(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const id of Object.keys(storedCustomKeys())) out[id] = true;
  return out;
}

// §13 round 8: secrets for catalog-installed MCP servers. mcp.json references
// them as ${HV_MCP_…}; the real values ride the spawn env, same as BYOK keys.
export function setMcpSecret(serverKey: string, inputId: string, value: string): void {
  const cfg = load();
  cfg.mcpSecrets = {
    ...cfg.mcpSecrets,
    [`${serverKey}:${inputId}`]: safeStorage.encryptString(value).toString("base64"),
  };
  save(cfg);
}

/** Drop every secret belonging to a server (called when it is removed). */
export function removeMcpSecrets(serverKey: string): void {
  const cfg = load();
  if (!cfg.mcpSecrets) return;
  for (const k of Object.keys(cfg.mcpSecrets)) {
    if (k.startsWith(`${serverKey}:`)) delete cfg.mcpSecrets[k];
  }
  save(cfg);
}

function mcpSecretEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [composite, enc] of Object.entries(load().mcpSecrets ?? {})) {
    const [serverKey, inputId] = composite.split(":");
    const value = decrypt(enc);
    if (value) out[mcpSecretEnvVar(serverKey, inputId)] = value;
  }
  return out;
}

/** True per "<serverKey>:<inputId>" once stored — the UI shows "key saved". */
export function mcpSecretStatus(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const k of Object.keys(load().mcpSecrets ?? {})) out[k] = true;
  return out;
}

/** Env vars injected on Pi spawn: curated BYOK keys + custom endpoint keys + MCP secrets. */
export function providerEnv(): Record<string, string> {
  return {
    ...buildProviderEnv(storedKeys()),
    ...customEndpointEnv(listCustomEndpoints(), storedCustomKeys()),
    ...mcpSecretEnv(),
  };
}

export function getDefaultModel(): { provider: string; modelId: string } | null {
  return load().defaultModel ?? null;
}

export function setDefaultModel(m: { provider: string; modelId: string } | null): void {
  const cfg = load();
  if (m) cfg.defaultModel = m;
  else delete cfg.defaultModel;
  save(cfg);
}

/** §16 round 16 — the global tier. Same load/save idiom as setDefaultModel. */
export function getDefaultThinking(): string | null {
  return load().defaultThinking ?? null;
}

export function setDefaultThinking(level: string | null): void {
  const cfg = load();
  if (level) cfg.defaultThinking = level;
  else delete cfg.defaultThinking;
  save(cfg);
}

// B7: onboarding wow-flow seen flag.
export function getOnboardingSeen(): boolean {
  return load().onboardingSeen ?? false;
}

export function setOnboardingSeen(seen: boolean): void {
  const cfg = load();
  cfg.onboardingSeen = seen;
  save(cfg);
}

// §36: the star nudge's one stored fact. The renderer names a duration and main
// does the date maths — the renderer never invents the instant it is compared
// against, so a clock read and a clock write cannot drift apart.
export function getStarNudgeUntil(): string | null {
  return load().starNudgeUntil ?? null;
}

export function snoozeStarNudge(days: number): void {
  const cfg = load();
  cfg.starNudgeUntil = new Date(Date.now() + days * 86_400_000).toISOString();
  save(cfg);
}

// §29: seed-once flag for the shipped git rules — see gitRules.ts for why the
// flag rather than a marker on the rules themselves.
export function getGitRulesSeeded(): boolean {
  return load().gitRulesSeeded ?? false;
}

export function setGitRulesSeeded(seeded: boolean): void {
  const cfg = load();
  cfg.gitRulesSeeded = seeded;
  save(cfg);
}

// §10 round 25: see attentionPlan.ts — the badge needs macOS notification permission.
export function getAttentionNotified(): boolean {
  return load().attentionNotified ?? false;
}

export function setAttentionNotified(v: boolean): void {
  const cfg = load();
  cfg.attentionNotified = v;
  save(cfg);
}

// §13 (2026-10-05): run-once flag for the MCP rule migration (mcpMigrate.ts).
export function getMcpRulesMigrated(): boolean {
  return load().mcpRulesMigrated ?? false;
}

export function setMcpRulesMigrated(done: boolean): void {
  const cfg = load();
  cfg.mcpRulesMigrated = done;
  save(cfg);
}

// §38: download updates automatically. Absent = on; only `false` is ever stored.
export function getAutoUpdate(): boolean {
  return load().autoUpdate ?? true;
}

export function setAutoUpdate(on: boolean): void {
  const cfg = load();
  if (on) delete cfg.autoUpdate;
  else cfg.autoUpdate = false;
  save(cfg);
}

// Round 3 #14: persistent "bypass all permissions".
export function getGlobalBypass(): boolean {
  return load().bypassAll ?? false;
}

export function setGlobalBypass(on: boolean): void {
  const cfg = load();
  if (on) cfg.bypassAll = true;
  else delete cfg.bypassAll;
  save(cfg);
}

/** Per-workspace override, tri-state: null = unset (inherit global). */
export function getWorkspaceBypass(workspace: string): boolean | null {
  return load().workspaceBypass?.[workspace] ?? null;
}

export function setWorkspaceBypass(workspace: string, on: boolean | null): void {
  const cfg = load();
  cfg.workspaceBypass ??= {};
  if (on === null) delete cfg.workspaceBypass[workspace];
  else cfg.workspaceBypass[workspace] = on;
  if (Object.keys(cfg.workspaceBypass).length === 0) delete cfg.workspaceBypass;
  save(cfg);
}

/** §9: Rewind's copy of the files, global default (on unless turned off). */
export function getGlobalFileRewind(): boolean {
  return !load().fileRewindOff;
}

export function setGlobalFileRewind(on: boolean): void {
  const cfg = load();
  if (on) delete cfg.fileRewindOff;
  else cfg.fileRewindOff = true;
  save(cfg);
}

/** Per-workspace override, tri-state: null = unset (inherit global). */
export function getWorkspaceFileRewind(workspace: string): boolean | null {
  return load().workspaceFileRewind?.[workspace] ?? null;
}

export function setWorkspaceFileRewind(workspace: string, on: boolean | null): void {
  const cfg = load();
  cfg.workspaceFileRewind ??= {};
  if (on === null) delete cfg.workspaceFileRewind[workspace];
  else cfg.workspaceFileRewind[workspace] = on;
  if (Object.keys(cfg.workspaceFileRewind).length === 0) delete cfg.workspaceFileRewind;
  save(cfg);
}

/** Resolved for a workspace (a project — a worktree reads its project's): override ?? global. */
export function resolveFileRewind(workspace: string | null | undefined): boolean {
  const cfg = load();
  return (workspace ? cfg.workspaceFileRewind?.[workspace] : undefined) ?? !cfg.fileRewindOff;
}

/** Resolved bypass for a session: workspace override ?? global ?? off. */
export function resolveBypass(workspace: string | null | undefined): boolean {
  const cfg = load();
  return resolveBypassPure(cfg.bypassAll ?? false, workspace ? cfg.workspaceBypass?.[workspace] : undefined);
}

// §13 round 6: global on/off for built-in custom tools. Both default true
// (fail-open — same convention as HV_BYPASS's persistent setting).
export function getBuiltinTools(): { plan: boolean; askUser: boolean; planAppend: string; terminal: boolean; intent: boolean; browser: boolean; web: boolean; document: boolean; memory: boolean; memoryAppend: string; schedules: boolean; sessions: boolean; mcp: boolean; subagents: boolean; workflows: boolean; images: boolean; skills: boolean; coreOff: string[] } {
  const t = load().builtinTools;
  const plan = t?.plan ?? true;
  // Ask user is independent of Plan mode (2026-10-10): the plan prompt asks in the reply without it.
  // §26's terminal group has no such coupling: the three tools depend on each
  // other and on nothing else, which is why they are one entry.
  // §13 round 12: `intent` is a cost/taste switch with no coupling — the
  // permission prompt never showed the model's sentence, so nothing safety-
  // bearing depends on it.
  // §28's browser group has no coupling either — ten tools that depend on each
  // other and on nothing else, which is why they are one entry.
  // §32's web group likewise: four tools over one web service, and the only
  // thing coupled to the switch is the steer line naming them.
  // §31's Documents is one tool, so it has no coupling either.
  // §33's Memory is three tools over one store, coupled to each other and to nothing else —
  // same grouping argument as the terminal, so one entry.
  // §13 round 27: Workflows ships off (≈5.5k tok/request); an absent key is a user who never chose.
  return { plan, askUser: t?.askUser ?? true, planAppend: t?.planAppend ?? "", terminal: t?.terminal ?? true, intent: t?.intent ?? true, browser: t?.browser ?? true, web: t?.web ?? true, document: t?.document ?? true, memory: t?.memory ?? true, memoryAppend: t?.memoryAppend ?? "", schedules: t?.schedules ?? true, sessions: t?.sessions ?? true, mcp: t?.mcp ?? true, subagents: t?.subagents ?? true, workflows: t?.workflows ?? false, images: t?.images ?? true, skills: t?.skills ?? true, coreOff: normalizeCoreOff(t?.coreOff) };
}

export function setBuiltinTools(t: { plan?: boolean; askUser?: boolean; planAppend?: string; terminal?: boolean; intent?: boolean; browser?: boolean; web?: boolean; document?: boolean; memory?: boolean; memoryAppend?: string; schedules?: boolean; sessions?: boolean; mcp?: boolean; subagents?: boolean; workflows?: boolean; images?: boolean; skills?: boolean; coreOff?: string[] }): void {
  const cfg = load();
  cfg.builtinTools = { ...cfg.builtinTools, ...t };
  save(cfg);
}

/**
 * §32 — the web service, for the settings row. `hasKey` rather than the key:
 * the renderer needs to know whether to say "saved" in the placeholder, and
 * nothing more. A decrypted key exists in exactly one place, the request
 * itself (resolveWebServiceForCall below).
 */
export function getWebService(): { mode: "default" | "custom"; baseUrl?: string; hasKey: boolean } {
  const w = load().webService;
  return { mode: w?.mode ?? "default", ...(w?.baseUrl ? { baseUrl: w.baseUrl } : {}), hasKey: Boolean(w?.keyEnc) };
}

/**
 * `key: string` sets, `null` clears, `undefined` KEEPS what is stored — so the
 * settings row can save a changed URL without the user re-typing a key it never
 * shows them. Encrypted exactly like customKeys.
 */
export function setWebService(p: { mode: "default" | "custom"; baseUrl?: string; key?: string | null }): void {
  const cfg = load();
  const prev = cfg.webService ?? { mode: "default" as const };
  const next: NonNullable<ConfigFile["webService"]> = { mode: p.mode };
  const base = (p.baseUrl ?? prev.baseUrl)?.trim();
  if (base) next.baseUrl = base;
  if (p.key === null) {
    /* cleared on purpose */
  } else if (typeof p.key === "string" && p.key.trim()) {
    next.keyEnc = safeStorage.encryptString(p.key.trim()).toString("base64");
  } else if (prev.keyEnc) {
    next.keyEnc = prev.keyEnc;
  }
  cfg.webService = next;
  save(cfg);
}

/** The one place a web-service key is decrypted. Called per tool call. */
export function resolveWebServiceForCall(): ResolvedWebService {
  // §39: remote config's live switch, read per call like the service itself.
  return resolveWebService(
    load().webService,
    (b64) => safeStorage.decryptString(Buffer.from(b64, "base64")),
    webDefaultServiceAllowed(),
  );
}

/**
 * §19 (2026-08-30) — the three model calls the app makes WITHOUT a session:
 * the session title (titles.ts), the commit message and the PR draft
 * (gitMessage.ts). Deliberately the same shape as getBuiltinTools above — one
 * global record, a merging setter, fail-OPEN defaults — because it is the same
 * idea one surface over, and a second shape would be a second thing to be wrong.
 *
 * Fail open: a task the user has never touched RUNS. A default of off would be
 * a model call configured and never delivered, with nothing explaining it.
 *
 * This replaces `gitMessageModel`, which was ONE setting the commit-message and
 * PR rows would have silently shared. It was built end to end in main and never
 * given a renderer caller, so no user has one on disk — hence no migration and
 * no legacy read. The ids are deliberately the same three strings as
 * OneShotKind (oneShotLog.ts): one vocabulary, so a settings row and an audit
 * row can never disagree about which task they mean.
 */
export type AssistantTaskId = "title" | "commit-message" | "pr-draft";

export interface AssistantTask {
  enabled: boolean;
  /** null = "Same as your default model" — resolveSpawnModel's normal tiers. */
  model: { provider: string; modelId: string } | null;
  /** Appended AFTER the built-in prompt, never replacing it (PRD §13 round 6). */
  append: string;
}

export const ASSISTANT_TASK_IDS: readonly AssistantTaskId[] = ["title", "commit-message", "pr-draft"];

export function getAssistantTasks(): Record<AssistantTaskId, AssistantTask> {
  const stored = load().assistantTasks ?? {};
  return Object.fromEntries(
    ASSISTANT_TASK_IDS.map((id) => {
      const t = stored[id];
      return [id, { enabled: t?.enabled ?? true, model: t?.model ?? null, append: t?.append ?? "" }];
    }),
  ) as Record<AssistantTaskId, AssistantTask>;
}

export function setAssistantTask(id: AssistantTaskId, patch: Partial<AssistantTask>): void {
  // The renderer is a trust boundary like any other — a typo must not grow a
  // fourth task that nothing reads and nothing shows.
  if (!ASSISTANT_TASK_IDS.includes(id)) return;
  const cfg = load();
  cfg.assistantTasks = { ...cfg.assistantTasks, [id]: { ...cfg.assistantTasks?.[id], ...patch } };
  save(cfg);
}

/**
 * Extended prompt-cache retention. OFF by default because it is not a free win
 * on Anthropic: a 1h cache write is billed at 2× the input rate instead of
 * 1.25×, so it only pays off when the gap between turns regularly exceeds the
 * 5min default TTL. On OpenAI the same flag sets `prompt_cache_retention:"24h"`,
 * which carries no write premium. Applied at spawn (PI_CACHE_RETENTION), so it
 * reaches live sessions only when they next respawn.
 */
/** §13 round 27: the user's image model. Absent ⇒ the cheapest priced one (resolveImageModel). */
export function getImageModel(): string | undefined {
  return load().imageModel;
}

export function setImageModel(id: string): void {
  const cfg = load();
  cfg.imageModel = id;
  save(cfg);
}

/** §17 round 30: the running cap for started sessions. Read per call — changing it needs no respawn. */
export function getSessionsMaxRunning(): number {
  return clampSessionsMax(load().sessionsMaxRunning);
}

export function setSessionsMaxRunning(n: unknown): number {
  const cfg = load();
  cfg.sessionsMaxRunning = clampSessionsMax(n);
  save(cfg);
  return cfg.sessionsMaxRunning;
}

export function getLongCache(): boolean {
  return load().longCache ?? false;
}

export function setLongCache(on: boolean): void {
  const cfg = load();
  if (on) cfg.longCache = true;
  else delete cfg.longCache;
  save(cfg);
}

/**
 * Round 11: tell the agent which files the user has open (paths only).
 *
 * ON by default, and global rather than per-workspace: "which files am I looking
 * at" is a property of how the user works, not of a project, so the tri-state a
 * workspace tier implies would buy nothing. Stored inverted (only the OFF state
 * is written) so the default needs no migration.
 */
export function getOpenFilesContext(): boolean {
  return !load().openFilesContextOff;
}

export function setOpenFilesContext(on: boolean): void {
  const cfg = load();
  if (on) delete cfg.openFilesContextOff;
  else cfg.openFilesContextOff = true;
  save(cfg);
}

/**
 * §37 — crash reports, the same idiom one setting over.
 *
 * ON by default and global: whether this person wants their failures reported
 * is a fact about the person, not about a folder. Stored inverted so the
 * default needs no migration, and so a config file written before §37 reads as
 * "on" rather than as "unset" — which is what makes the opt-OUT an opt-out
 * rather than a silent opt-in at the next launch.
 */
/** Privacy round (2026-10-09): every switch on the Privacy and Changelog pages.
    An env lock reads OFF whatever is stored, and never turns anything on. */
export function getSwitch(key: SwitchKey, env: Env = process.env): boolean {
  if (lockedByEnv(key, env)) return false;
  const off = PRIVACY_SWITCHES[key].off;
  return off ? !load()[off] : true;
}

export function setSwitch(key: SwitchKey, on: boolean): void {
  const off = PRIVACY_SWITCHES[key].off;
  if (!off) return;
  const cfg = load();
  if (on) delete cfg[off];
  else cfg[off] = true;
  save(cfg);
}

/** §39: usage statistics, stored negative so absent means on (the crashReportsOff shape). */
export const getUsageStats = (): boolean => getSwitch("usageStats");
export const setUsageStats = (on: boolean): void => setSwitch("usageStats", on);
export const getCrashReports = (): boolean => getSwitch("crashReports");
export const setCrashReports = (on: boolean): void => setSwitch("crashReports", on);

/** Round 8: shortcut overrides. Stored whole — the renderer owns the merge with
    the defaults (shortcuts.ts resolveBindings), so main never has to know the
    action list, and a renamed action can't strand a binding here. */
export function getShortcuts(): Record<string, string> {
  return load().shortcuts ?? {};
}

export function setShortcuts(map: Record<string, string>): void {
  const cfg = load();
  cfg.shortcuts = map;
  save(cfg);
}

/** §26: terminal settings, always complete and always in range — the merge is
    what stands between a hand-edited config.json and xterm's constructor. */
export function getTerminalSettings(): TerminalSettings {
  return mergeTerminalSettings(load().terminal);
}

export function setTerminalSettings(settings: Partial<TerminalSettings>): TerminalSettings {
  const cfg = load();
  cfg.terminal = mergeTerminalSettings(settings);
  save(cfg);
  return cfg.terminal as TerminalSettings;
}

/** §27: voice settings, always complete and always in range — same contract. */
export function getVoiceSettings(): VoiceSettings {
  return mergeVoiceSettings(load().voice);
}

export function setVoiceSettings(settings: Partial<VoiceSettings>): VoiceSettings {
  const cfg = load();
  cfg.voice = mergeVoiceSettings(settings);
  save(cfg);
  return cfg.voice as VoiceSettings;
}

/** §26: the tab layout, stored opaquely. The renderer validates and prunes it
    on restore (layoutPersist.ts), so main never has to know what a tab is —
    the same division of labour as getShortcuts above.

    §7 round 23: the value now holds `{windows: WindowRecord[]}` — one
    record per window, primary first, because two windows writing the single
    workspace-keyed record was last-write-wins. Still opaque to main; the outer
    list is validated by windowLayout.ts and the tabs by the renderer. */
export function getLayoutFile(): unknown {
  return load().layout;
}

export function setLayoutFile(records: WindowRecord[]): void {
  const cfg = load();
  if (records.length > 0) cfg.layout = { windows: records } as unknown as Record<string, unknown>;
  else delete cfg.layout;
  save(cfg);
}

// §14 Skills: linked external skill dirs (referenced in place, not copied).
export function getLinkedSkillDirs(): string[] {
  return load().linkedSkillDirs ?? [];
}

export function setLinkedSkillDirs(dirs: string[]): void {
  const cfg = load();
  const clean = [...new Set(dirs.filter((d) => typeof d === "string" && d.trim()))];
  if (clean.length) cfg.linkedSkillDirs = clean;
  else delete cfg.linkedSkillDirs;
  save(cfg);
}

// §24 Commands: linked external prompt dirs (referenced in place, not copied —
// ~/.claude/commands is typically git-tracked and owned by another tool).
export function getLinkedPromptTemplateDirs(): string[] {
  return load().linkedPromptTemplateDirs ?? [];
}

export function setLinkedPromptTemplateDirs(dirs: string[]): void {
  const cfg = load();
  const clean = [...new Set(dirs.filter((d) => typeof d === "string" && d.trim()))];
  if (clean.length) cfg.linkedPromptTemplateDirs = clean;
  else delete cfg.linkedPromptTemplateDirs;
  save(cfg);
}

export function sessionDir(): string {
  const d = path.join(app.getPath("userData"), "sessions");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** §9 rewind file rollback — content-addressed snapshot store, one dir per session. */
export function snapshotDir(): string {
  const d = path.join(app.getPath("userData"), "snapshots");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** §27 — downloaded model weights (voice today, anything heavy later). */
export function modelCacheDir(): string {
  const d = path.join(app.getPath("userData"), "models");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/**
 * App-owned Pi agent dir (PI_CODING_AGENT_DIR on spawn). HappyVibe is a
 * curated distribution: its auth.json / models.json live here, never in the
 * user's real ~/.pi. Pi owns the files (plaintext auth.json — documented).
 */
export function agentDir(): string {
  const d = path.join(app.getPath("userData"), "pi-agent");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** Permission rules file (B4) — handed to the bridge as HV_RULES_FILE on spawn. */
export function rulesFile(): string {
  return path.join(app.getPath("userData"), "permission-rules.json");
}


/**
 * Built-in agent dir (B6). pi-subagents discovers agents from
 * `<PI_CODING_AGENT_DIR>/agents/*.md` — since agentDir() is PI_CODING_AGENT_DIR,
 * our built-ins live in agentDir()/agents. Also where duplicates/edits land.
 */
export function builtinAgentsDir(): string {
  const d = path.join(agentDir(), "agents");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/**
 * Install the bundled built-in agents (pi-runtime/agents/*.md) into the
 * app-owned agent dir at startup. Idempotent and NON-clobbering:
 *  - target absent                     → install
 *  - target already == bundle           → skip
 *  - target == what WE installed        → reinstall (ships the bundle fix)
 *  - target != what we installed        → the user's; keep theirs
 *
 * Identity is a CONTENT HASH, not mtime. mtime failed in both directions and did
 * so silently: anything that restamped a file without changing it (a second
 * install pass racing the post-copy stat, a copy, a sync tool) read as an edit and
 * froze that agent forever — observed in the wild, an installed agent stuck
 * several bundle versions behind while byte-identical to a shipped copy — and
 * conversely a real edit landing within the 1ms tolerance (or on a
 * coarse-timestamp filesystem) read as unedited and got CLOBBERED. A hash answers
 * "did the user change this?" exactly. It is also stable across clones and
 * packaging, which an mtime "version" never was.
 *
 * Legacy `{version, installedMtime}` stamps can't prove authorship, so they are
 * repaired towards the bundle with a one-time `.bak` beside the file — fixing the
 * frozen-agent case without ever destroying content.
 */
/** sha256 of a file's bytes; null when it can't be read (absent, unreadable). */
function fileHash(p: string): string | null {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  } catch {
    return null;
  }
}

export function installBuiltinAgents(bundleDir: string): void {
  const dest = builtinAgentsDir();
  const stampFile = path.join(agentDir(), "installed-agents.json");
  /** `installedHash` is the current scheme; `installedMtime` is a legacy stamp. */
  type Stamp = { version?: string | number; installedHash?: string; installedMtime?: number };
  let stamps: Record<string, Stamp> = {};
  try {
    stamps = JSON.parse(fs.readFileSync(stampFile, "utf8")) as typeof stamps;
  } catch {
    /* first run */
  }
  let files: string[];
  try {
    files = fs.readdirSync(bundleDir).filter((n) => n.endsWith(".md"));
  } catch {
    return; // no bundle (shouldn't happen) — nothing to install
  }
  let changed = false;
  for (const name of files) {
    const src = path.join(bundleDir, name);
    const version = fileHash(src);
    if (!version) continue; // unreadable bundle entry — leave the install alone
    const target = path.join(dest, name);
    const stamp = stamps[name];
    const targetHash = fileHash(target);

    const install = (): void => {
      fs.copyFileSync(src, target);
      // Post-copy the target IS the bundle, so its hash is `version` by construction
      // — no second stat to race with a concurrent writer.
      stamps[name] = { version, installedHash: version };
      changed = true;
    };

    if (targetHash === null) { install(); continue; } // absent (or unreadable)
    if (targetHash === version) {
      // Already the bundle's content; make sure the stamp says so.
      if (stamp?.installedHash !== version) { stamps[name] = { version, installedHash: version }; changed = true; }
      continue;
    }
    if (stamp?.installedHash) {
      if (targetHash !== stamp.installedHash) continue; // diverged from OUR copy → theirs, keep it
    } else {
      // No stamp, or a legacy mtime stamp: authorship is unknowable. Prefer the
      // bundle (a frozen agent is the bug) but never lose what was there.
      try {
        fs.copyFileSync(target, `${target}.bak`);
      } catch {
        continue; // can't secure a backup → do not overwrite
      }
    }
    install();
  }
  // v5: a builtin we USED to ship (e.g. summarizer — compaction is Pi-native)
  // is gone from the bundle. Remove the copy we installed IF the user hasn't
  // edited it; an edited copy is now theirs (a custom agent) — leave it, just
  // stop tracking it as a builtin.
  const bundled = new Set(files);
  for (const name of Object.keys(stamps)) {
    if (bundled.has(name)) continue;
    const target = path.join(dest, name);
    const stamp = stamps[name];
    // Only remove a copy we can PROVE is ours and untouched. A legacy stamp can't
    // prove it, so leave the file (it becomes theirs) and just stop tracking it —
    // the conservative direction, since the alternative is deleting user content.
    const targetHash = fileHash(target);
    if (targetHash !== null && stamp.installedHash && targetHash === stamp.installedHash) {
      fs.rmSync(target, { force: true });
    }
    delete stamps[name];
    changed = true;
  }
  if (changed) fs.writeFileSync(stampFile, JSON.stringify(stamps));
}


/**
 * §25: the plugin marketplaces the user has listed.
 *
 * The resolver, schema and UI support N marketplaces; V1 ships exactly ONE
 * listed — the official Anthropic directory, which ships in every Claude Code
 * install and so is the list users arrive already expecting. Pre-listing the
 * other surveyed marketplaces would spend day-one trust on repos we do not
 * control. Adding another is a user action; the app lists nothing on the user's
 * behalf, the same posture as §24's decision to stop auto-scanning
 * `.claude/commands`.
 */
// Defined in an electron-free module so the release-time catalog generator can
// import the URL without pulling in the app; re-exported so callers here and in
// ipc.ts are unchanged.
/**
 * Write the Agents page's per-agent switches into `<agentDir>/settings.json`
 * (read-merge-write: it is Pi's file). The merge is pure, in subagentSettings.ts.
 */
export function writeSubagentSettings(): void {
  const file = path.join(agentDir(), "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    /* absent or corrupt — start fresh */
  }
  fs.writeFileSync(file, `${JSON.stringify(disabledAgentOverrides(settings, load().agentsEnabled ?? {}), null, 2)}\n`);
}

/** Appearance › Density — anything unrecognised reads as the default, never as a broken layout. */
export function getDensity(): Density {
  const d = load().density;
  return isDensity(d) ? d : DEFAULT_DENSITY;
}

export function setDensity(d: Density): void {
  const cfg = load();
  cfg.density = d;
  save(cfg);
}

/** Appearance › Theme — anything unrecognised reads as the default, never as half a theme. */
export function getColorScheme(): ColorScheme {
  const s = load().colorScheme;
  return isColorScheme(s) ? s : DEFAULT_COLOR_SCHEME;
}

export function setColorScheme(s: ColorScheme): void {
  const cfg = load();
  cfg.colorScheme = s;
  save(cfg);
}

export function getAutoCompaction(): boolean {
  return load().autoCompaction ?? true;
}

export function setAutoCompaction(on: boolean): void {
  const cfg = load();
  cfg.autoCompaction = on;
  save(cfg);
}

/**
 * §9 round 28: the auto-compaction switch as Pi's `compaction.enabled`, read by every later spawn.
 * Same read-merge-write as writeSubagentSettings (both synchronous, so the startup calls in
 * sequence each see the other's keys).
 */
export function writePiCompactionSetting(): void {
  const file = path.join(agentDir(), "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    /* absent or corrupt — start fresh */
  }
  fs.writeFileSync(file, `${JSON.stringify(withCompaction(settings, getAutoCompaction()), null, 2)}\n`);
}

/**
 * HappyVibe's retry policy as Pi's `retry` settings (providerError.ts `RETRY_POLICY`), for every
 * later spawn. Same read-merge-write as the two above.
 */
export function writePiRetrySetting(): void {
  const file = path.join(agentDir(), "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    /* absent or corrupt — start fresh */
  }
  fs.writeFileSync(file, `${JSON.stringify(withRetryPolicy(settings), null, 2)}\n`);
}

/**
 * PRD §12 (2026-09-26): tintinweb's global settings (the locked set lives in
 * subagentSettings.ts, pure). Merge-written for the same reason as the one above.
 */
export function writeTintinwebSettings(): void {
  const file = path.join(agentDir(), "subagents.json");
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    /* absent or corrupt — start fresh */
  }
  fs.writeFileSync(file, `${JSON.stringify(tintinwebSettings(settings), null, 2)}\n`);
}

/** Record the user's choice for one agent and re-derive the settings file the bridge reads. */
export function setAgentEnabled(name: string, enabled: boolean): void {
  const cfg = load();
  cfg.agentsEnabled = { ...cfg.agentsEnabled, [name]: enabled };
  save(cfg);
  writeSubagentSettings();
}

export { OFFICIAL_MARKETPLACE };

export function listMarketplaces(): Array<{ id: string; url: string }> {
  return load().marketplaces ?? [OFFICIAL_MARKETPLACE];
}

/** Add (or replace by id) a marketplace. Seeds the built-in first, so removing
 *  the official one and adding another does not silently resurrect it. */
export function addMarketplace(entry: { id: string; url: string }): Array<{ id: string; url: string }> {
  const cfg = load();
  const cur = cfg.marketplaces ?? [OFFICIAL_MARKETPLACE];
  cfg.marketplaces = [...cur.filter((m) => m.id !== entry.id), entry];
  save(cfg);
  return cfg.marketplaces;
}

export function removeMarketplace(id: string): Array<{ id: string; url: string }> {
  const cfg = load();
  const cur = cfg.marketplaces ?? [OFFICIAL_MARKETPLACE];
  cfg.marketplaces = cur.filter((m) => m.id !== id);
  save(cfg);
  return cfg.marketplaces;
}

// §34: the feedback form cache (additive — an unknown key in an older config is inert).
export function getFeedbackFormCache(): Record<string, unknown> {
  return load().feedback?.formCache ?? {};
}

export function setFeedbackFormCache(db: string, form: unknown): void {
  const cfg = load();
  cfg.feedback = { ...cfg.feedback, formCache: { ...cfg.feedback?.formCache, [db]: form } };
  save(cfg);
}
