import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, nativeTheme, Notification, powerMonitor, shell, systemPreferences } from "electron";
import { SessionGrants } from "./sessionGrants";
import { lastDecidedByScope } from "./ruleUsage";
import { parseImageDataUrl } from "./imageData";
import { slashRefusal } from "./slashGuard";
import { attentionPlan, dotBitmap, ATTENTION_BODY } from "./attentionPlan";
import { OnceSet, forgetSessionFeatures, track, trackFeature } from "./usage/client";
import { TurnTracker, startsTurn, turnEndFor, type TurnEnd } from "./usage/turns";
import { featureOfTool } from "./usage/features";
import { eventFromLog, isSubagentPrompt, storePluginId, type TapContext } from "./usage/fromLog";
import { mcpParams, modelParams, scheduleParams } from "./usage/mappers";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { EMPTY_RULES, delegationAgent, grantRules, delegationRunId, evaluate, isDelegationTool, parseRulesFile, type RulesFile } from "../../pi-runtime/extensions/hv-rules";
import { WEB_CAPS } from "../../pi-runtime/extensions/hv-web";
import { hostOf } from "../../pi-runtime/extensions/hv-browser";
import { clampInt, formatCrawl, formatFetch, formatMap, formatSearch, SERVICE_UNAVAILABLE_TEXT } from "./webTools";
import { crawl as webCrawl, mapSite as webMapSite, probe as webProbe, scrape as webScrape, search as webSearch, WebServiceError } from "./webService";
import { PiClient } from "./pi/PiClient";
import { spawn } from "node:child_process";
import { resolvePiSpawn, resolveForkSpawn } from "./pi/spawn";
import { forkSessionFile, forkMeta } from "./sessionFork";
import { THINKING_LEVELS, resolveThinking } from "./thinking";
import { piRuntimeDir } from "./pi/runtimeDir";
import { buildDocumentBlocks, convertDocument, probeDocuments } from "./documents";
import { DOCUMENT_EXTENSIONS, documentErrorSentence, documentErrorUserMessage, documentExtension, isDocumentPath } from "../../pi-runtime/extensions/hv-document";
import {
  agentDir, builtinAgentsDir, getBuiltinTools, getDefaultModel, getDefaultThinking, setDefaultThinking, getGlobalBypass, getLinkedPromptTemplateDirs, getLinkedSkillDirs, getLongCache, getImageModel, setImageModel, getOnboardingSeen, getOpenFilesContext, setOpenFilesContext,
  customKeyStatus, getWorkspaceBypass, getGlobalFileRewind, setGlobalFileRewind, getWorkspaceFileRewind, setWorkspaceFileRewind, resolveFileRewind, installBuiltinAgents, listCustomEndpoints, providerEnv, providerKeyStatus, removeCustomEndpoint, removeProviderKey,
  saveCustomEndpoint, setAgentEnabled, setLinkedPromptTemplateDirs, setLinkedSkillDirs, writeSubagentSettings, writeTintinwebSettings, getAutoCompaction, setAutoCompaction, writePiCompactionSetting, writePiRetrySetting, setDensity, setColorScheme,
  resolveBypass, rulesFile, sessionDir, snapshotDir, setBuiltinTools, setDefaultModel, setGlobalBypass, setLongCache, setOnboardingSeen,
  getStarNudgeUntil, snoozeStarNudge, getSessionsMaxRunning, setSessionsMaxRunning,
  setProviderKey, setWorkspaceBypass, setMcpSecret, removeMcpSecrets, getShortcuts, setShortcuts, getMcpRulesMigrated, setMcpRulesMigrated,
  listMarketplaces, addMarketplace, removeMarketplace, OFFICIAL_MARKETPLACE,
  getTerminalSettings, setTerminalSettings,
  getVoiceSettings, setVoiceSettings,
  getWebService, setWebService, resolveWebServiceForCall,
  getAssistantTasks, setAssistantTask, type AssistantTaskId, type AssistantTask,
  getAttentionNotified,
  setAttentionNotified,
  getSwitch, setSwitch,
} from "./config";
import { SWITCH_KEYS, lockedByEnv, lockedKeys, type PrivacyState, type SwitchKey } from "./privacySwitches";
import { applyRemoteConfigSwitch } from "./remoteConfig/client";
import { markForReset, removeAppWorktrees, resetBlockers } from "./reset";
import { fastPulse, resolveFeedbackConfig } from "./feedback/config";
// `./crash` itself is NOT imported here: it reaches @electron-toolkit/utils,
// which under vitest takes three unrelated test files down (CLAUDE.md). The
// §37 IPC handlers live in that module and register themselves.
import { attachCrashAudit, captureCrash } from "./crash/client";
import { piErrorType, piFrames } from "./crash/stderrFrames";
import { createFeedbackClients, sendFeedback, type Answers, type FormDefinition, type Upload } from "./feedback/client";
import { clampView, generalContext, pulseContext, type HostFacts, type ModelRef, type SessionFacts } from "./feedback/context";
import { captureWindow, type Capture } from "./feedback/capture";
import { readCachedForm, writeCachedForm } from "./feedback/formCache";
import { TerminalManager } from "./terminals";
import {
  voiceStatus, startVoiceDownload, cancelVoiceDownload, removeVoiceModel, onVoiceStatus,
} from "./voice";
import { voiceHost } from "./voice/host";
import { AgentTerminals } from "./agentTerminals";
import { BrowserManager } from "./browsers";
import { AgentBrowsers } from "./agentBrowsers";
import {
  bundledSkillsDir, buildManifest, discoverGlobal, discoverWorkspace, downloadAndExtract, installBundledSkills,
  findLinkedRoot, managedSkillsDir, parseForgeUrl, planSkillRemoval, readSkillDir, removeSkillDir, resolveActiveSkills, scanSkillsDir,
  SkillRegistry, toSkillView,
  type DiscoveredSkill, type SkillProvenance,
} from "./skills";
import {
  bundledPromptTemplatesDir, PromptTemplateRegistry, discoverGlobalPromptTemplates, discoverWorkspacePromptTemplates,
  installBundledPromptTemplates, managedPromptTemplatesDir, planPromptTemplateRemoval, readPromptTemplateFile, removePromptTemplateFile,
  resolveActivePromptTemplates, scanPromptTemplatesDir, toPromptTemplateView, workspacePromptTemplatesDir,
  type PromptTemplateProvenance, type PromptTemplateSource, type DiscoveredPromptTemplate,
} from "./promptTemplates";
import { refuseReservedNames } from "./promptTemplatesImport";
// §25 plugin marketplaces — pure modules (classify/marketplace/scan) plus the
// impure install and the network side.
import { marketplaceRepoArchive, type MarketplaceEntry } from "./plugins/marketplace";
import { CATALOG_GENERATED_AT, PLUGIN_CATALOG } from "./plugins/catalog.generated";
import { scanPluginDir, type PluginScan } from "./plugins/scan";
import { fetchMarketplace, fetchPluginDir } from "./plugins/fetch";
import { migrateGlobalMcpFile, migrateMcpRules } from "./mcpMigrate";
import {
  findPluginServers, installPluginCommands, installPluginSkills, pluginServerEntry, rewriteSkillRoots,
} from "./plugins/install";
import { allowedAgentDirs, duplicateAgent, readAgentBody, writeAgentEdit } from "./agents";
import {
  anyProviderConfigured, authJsonProviders, BYOK_PROVIDER_IDS, detectLocalRunner, detectOllama, fetchEndpointModels, LOCAL_RUNNERS, isByokProvider, OAUTH_PROVIDERS, probeProviderKey, syncModelsJson,
} from "./providers";
import { providerKeyFor, validateEndpoint, type CustomEndpoint } from "./modelsJson";
import { FEATURED_PROVIDER_IDS, IMAGE_MODELS, PROVIDER_CATALOG } from "./providerCatalog.generated";
import { parseImageSave, resolveImageModel, takenNameRefusal } from "../../pi-runtime/extensions/hv-images";
import { ledgerTotal, planProvidersFor, type ApiCall, type LedgerTotal } from "./calls";
import { agentByFileFrom, callsFromChildSessions, childSessionsByRunFrom, runTotalsByCall, sessionCalls } from "./sessionLedger";
import { foldWorkflowProgress, twChildStatus, twInspect } from "./twChildren";
import { isStuck } from "./stuckRun";
import { logOneShot, type OneShotKind } from "./oneShotLog";
import { deleteSessionChildren, deleteSessionFile, sweepOrphanedSubagentData, isSessionEmpty, normPath, readSessionFile, sessionFilePath, SessionIndex, WorkspaceRegistry, sessionsOfWorkspace, type SessionMeta } from "./store";
import { exportSessionHtml } from "./sessionExport";
import { SessionManager, sweepOrphans, type SessionExit } from "./SessionManager";
import { platform } from "./platform";
import { SessionActivity } from "./activity";
import { parseSubagentNotify } from "./subagentEvents";
import { statusUnchanged, type SubagentStatus } from "./subagentStatus";
import { readChildTrace } from "./subagentThinking";
import { EventLog } from "./log";
import { aggregate, type AnalyticsFilter } from "./analytics";
import { buildTitlePrompt, generateTitle, suggestTitle } from "./titles";
import { archivedRefusal, startSessionWith, stripProvenance, searchSessions, access, builtinsForSession, capRefusal, cleanTitle, contentMatches, inProject, parseSessionEnvelope, provenance, renderFind, renderStatus, renderTranscriptPage, resolveRef, sentAnswer, sessionPermissionSummary, sessionState, startedAnswer, type SessionEnvelope, type SessionState } from "./sessionTools";
import { promptCommand, type PromptBehavior, type PromptImage } from "./pi/commands";
import { clearedTexts, promptOutcome, type PromptDisposition } from "./pi/promptOutcome";
import { describePromptRefusal } from "./providerError";
import { copyClaudeMdToAgentsMd, finalTextFromSessionFile, hasClaudeMd, parseAgentsMdOutput, readAgentsMd, writeAgentsMd, writeAgentsMdFiles } from "./agentsMd";
import { buildMentionBlocks, buildOpenFilesBlock, openFilesChanged, createDir, createFile, createWorkspaceFolder, importEntries, writeNewFile, listDir, listRecursive, moveEntry, readWorkspaceFile, resolveInWorkspace, statDetails, statMtime, writeWorkspaceFile } from "./files";
import { unwatchAll, unwatchWorkspace, watchWorkspace } from "./watch";
import {
  appendGitignore, branchCommits, defaultBranch, deleteBranch, detectJunk, discardUntracked, fetchRemote, gitAvailable, gitDiff,
  gitCommonDir, gitHistory, gitShow, gitStatus, initPreview, initRepo, invalidateProbe, listBranches, listWorktrees,
  listWorktreesSync, probeWorkspace, publish, remoteUrl, saveVersion, stageFile, stash, switchBranch, sync, undoFile,
  undoHunk, addWorktree, mergeBranch, mergeCheck, pruneWorktrees, removeWorktree, worktreeVerbs,
} from "./git";
import { unwatchAllGit, unwatchGit, watchGitDir } from "./gitWatch";
import { WorktreeIndex, sessionsOfProject, worktreeDir } from "./worktrees";
import { worktreeSlug } from "./worktreeSlug";
// §33 Memory — main is the ONE writer (agent envelopes + human edits, one serialized queue).
import {
  CAPS as MEMORY_CAPS, estimateTokens as estimateMemoryTokens, forgetAll, forgetMemory, importMemories,
  listMemories, memoryRoot, readMemory, saveMemory, scanClaudeCodeMemory, slugify, workspaceMemoryDir,
  workspaceMemoryKey,
} from "./memory";
import { DEFAULT_DIFF_BUDGET, buildDraftPrompt, buildPrPrompt, draftCommitMessage, draftPullRequest } from "./gitMessage";
import { humaniseBranch, parseRemote, pullRequestUrl } from "./gitForge";
import { listPlanProgress, readPlan, setPlanStatus, writePlanFile, PLAN_DIR } from "./plans";
import { SNAPSHOT_BUDGET_MS, snapshotHost } from "./snapshotHost";
import { buildPlanPrompt, shouldReconcilePlanOff, type PlanStatus } from "../../pi-runtime/extensions/hv-plan";
import { buildTerminalPrompt } from "../../pi-runtime/extensions/hv-terminal";
import { buildMemoryPrompt } from "../../pi-runtime/extensions/hv-memory";
import { expandedHash, pairPromptTemplateItems, restoreItems, type RestoreItem } from "./restore";
import { inlineMentionPaths, willExpand } from "./promptTemplateMentions";
import { allItems, compactionInfo, compactionReason, contextItems, earlierItems, entriesText, firstUserText, lastAssistantText, sessionDigest, userEntryAt } from "./history";
import { globalAppendFile, readAppend, writeAppend } from "./appendSystem";
import { isMcpServerOff, readMcpFile, withoutOffFlag, writeMcpServer, serverNameInFiles, type McpServerConfig } from "./mcp";
import { coalescer, configErrorFor, piMcpList, piMcpLogin, piMcpLogout, removeServerInOrder, statusFromList, type PiCliOpts } from "./mcpPi";
import { probeWorkspace as probeMcpWorkspace, signInWorkspace, signOutWorkspace } from "./mcpWorkspaceProbe";
import { statusKey } from "./mcpStatusKey";
import { affectedSessionIds, type ReloadSession } from "./mcpReloadScope";
import { hasNodeRuntime } from "./nodePreflight";
import { BLOCKING_UI_METHODS, isUnhandledBlockingUi, UI_CANCEL_RESPONSE } from "./uiFallback";
import { PendingPrompts } from "./pendingPrompts";
import { BypassNotices } from "./bypassNotices";
import { humanRecurrence, runTitle, type Schedule } from "./schedules";
import { editPatch, ScheduleStore, validateScheduleInput, type NewSchedule } from "./scheduleStore";
import { parseScheduleEnvelope, permissionSummary, renderScheduleList } from "./scheduleEnvelopes";
import { Scheduler, type NotifyExtra, type ScheduleEventType } from "./scheduler";
import { catalogEntry, buildCatalogInstall } from "./mcpCatalog";
import type { WindowRegistry } from "./windows";
import { isDensity } from "./density";
import { isColorScheme, WINDOW_BACKGROUND } from "./colorScheme";
import type { WindowRecord } from "./windowLayout";
import { promptWindowFor } from "./promptRouting";

/**
 * One provider's auth status, as the bridge's `/hv-auth-status` reports it
 * (mirrors AuthProviderStatus in src/renderer/src/auth.ts). Main keeps the map so
 * a sign-in result outlives whichever page happened to be mounted.
 */
interface AuthProviderState {
  configured: boolean;
  source?: string;
  label?: string;
}

function truncateTitle(msg: string): string {
  const oneLine = msg.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? oneLine.slice(0, 57) + "…" : oneLine;
}

/** True iff this ui-request is a HappyVibe permission prompt (mirrors renderer parsePermission). */
function isPermissionPrompt(r: { method?: string; title?: string }): boolean {
  if (r.method !== "select") return false;
  try {
    return (JSON.parse(r.title ?? "") as { kind?: string })?.kind === "hv.permission";
  } catch {
    return false;
  }
}

/** hv.audit payload when this ui-request is the bridge's audit notify, else null. */
function parseAuditNotify(r: { method?: string; message?: string }): Record<string, unknown> | null {
  if (r.method !== "notify") return null;
  try {
    const p = JSON.parse(r.message ?? "") as Record<string, unknown>;
    return p?.kind === "hv.audit" ? p : null;
  } catch {
    return null;
  }
}

/** §14: an hv.skill invocation notify (skill loaded via use_skill or raw read), else null. */
function parseSkillNotify(r: { method?: string; message?: string }): Record<string, unknown> | null {
  if (r.method !== "notify") return null;
  try {
    const p = JSON.parse(r.message ?? "") as Record<string, unknown>;
    return p?.kind === "hv.skill" ? p : null;
  } catch {
    return null;
  }
}

/** §24: an hv.prompt-template notify (a prompt template expanded), else null. */
/**
 * §24: an hv.prompt-template pairing notify, else null.
 *
 * Returns the WHOLE payload, not just the two fields main reads. Main re-emits
 * this envelope to the renderer with `typed` swapped for the user's original
 * message, and re-serializing from a narrowed object silently dropped `kind` —
 * the discriminator the renderer switches on — so every live card stopped
 * rendering while the restore path (which reads the log, not the notify) kept
 * working and hid it. Pinned by tests/command-notify.test.ts.
 */
export function parsePromptTemplateNotify(
  r: { method?: string; message?: string },
): ({ kind: string; typed: string; expanded: string } & Record<string, unknown>) | null {
  if (r.method !== "notify") return null;
  try {
    const p = JSON.parse(r.message ?? "") as Record<string, unknown>;
    return p?.kind === "hv.prompt-template" && typeof p.typed === "string" && typeof p.expanded === "string"
      ? (p as { kind: string; typed: string; expanded: string } & Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The envelope main forwards for a pairing: the payload verbatim, with `typed`
 *  replaced by what the user actually wrote. Every other field — `kind` above
 *  all — must survive. */
export function promptTemplateNotifyMessage(
  payload: Record<string, unknown>,
  typed: string,
): string {
  return JSON.stringify({ ...payload, typed });
}

/** Which config source a live respawn is applying — cosmetic, shown in the renderer notice
    (one line per value in src/renderer/src/reloadNotice.ts, pinned by tests/mcp-reload-copy.test.ts). */
type ReloadReason = "mcp" | "skills" | "promptTemplates" | "tools" | "fileRewind";

/** §23: a plan-family notify (hv.plan | hv.plan-status | hv.plan.blocked), else null. */
function parsePlanNotify(r: { method?: string; message?: string }): Record<string, unknown> | null {
  if (r.method !== "notify") return null;
  try {
    const p = JSON.parse(r.message ?? "") as Record<string, unknown>;
    const k = p?.kind;
    return k === "hv.plan" || k === "hv.plan-status" || k === "hv.plan.blocked" ? p : null;
  } catch {
    return null;
  }
}

/** §26 part 2: the blocking agent-terminal inputs. Main ALWAYS answers one. */
function parseTerminalReq(r: { method?: string; title?: string }):
  | { kind: "run"; command: string; terminalId?: string; intent?: string; toolCallId?: string }
  | { kind: "read"; terminalId: string; lines?: number; waitMs?: number }
  | { kind: "kill"; terminalId: string }
  | null {
  if (r.method !== "input") return null;
  try {
    const p = JSON.parse(r.title ?? "") as Record<string, unknown>;
    if (p.kind === "hv.terminal-run" && typeof p.command === "string") {
      return {
        kind: "run",
        command: p.command,
        terminalId: typeof p.terminalId === "string" ? p.terminalId : undefined,
        intent: typeof p.intent === "string" ? p.intent : undefined,
        // A1: the join between this call's transcript card and its rail circle.
        toolCallId: typeof p.toolCallId === "string" ? p.toolCallId : undefined,
      };
    }
    if (p.kind === "hv.terminal-read" && typeof p.terminalId === "string") {
      return {
        kind: "read",
        terminalId: p.terminalId,
        lines: typeof p.lines === "number" ? p.lines : undefined,
        waitMs: typeof p.waitMs === "number" ? p.waitMs : undefined,
      };
    }
    if (p.kind === "hv.terminal-kill" && typeof p.terminalId === "string") {
      return { kind: "kill", terminalId: p.terminalId };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * §28: how long one browser action may take before main answers anyway.
 * Generous — a real page op is milliseconds — because the point is to make a
 * wedged turn impossible, not to police slow pages.
 */
const BROWSER_OP_TIMEOUT_MS = 30_000;

/**
 * §28: the blocking agent-browser inputs. Main ALWAYS answers one, exactly like
 * hv.terminal-* — a bridge left waiting on ctx.ui.input hangs the turn.
 *
 * The payload rides `title` because these are blocking INPUTS. (A notify carries
 * its payload in `message`; getting that backwards is why a card can silently
 * never appear — §26 records the same trap.)
 */
type BrowserReq =
  | { kind: "open"; url: string; intent?: string }
  | { kind: "navigate"; url: string; intent?: string }
  | { kind: "screenshot"; intent?: string }
  | { kind: "get-text" }
  | { kind: "read-console"; lines?: number }
  | { kind: "read-network"; limit?: number }
  | { kind: "click"; selector: string; intent?: string }
  | { kind: "type"; selector: string; text: string; intent?: string }
  | { kind: "evaluate"; code: string; intent?: string }
  | { kind: "close"; intent?: string };

function parseBrowserReq(r: { method?: string; title?: string }): BrowserReq | null {
  if (r.method !== "input") return null;
  try {
    const p = JSON.parse(r.title ?? "") as Record<string, unknown>;
    const kind = typeof p.kind === "string" ? p.kind : "";
    if (!kind.startsWith("hv.browser-")) return null;
    const str = (k: string): string | undefined => (typeof p[k] === "string" ? (p[k] as string) : undefined);
    const num = (k: string): number | undefined => (typeof p[k] === "number" ? (p[k] as number) : undefined);
    const intent = str("intent");
    switch (kind) {
      case "hv.browser-open":
        return str("url") ? { kind: "open", url: str("url")!, intent } : null;
      case "hv.browser-navigate":
        return str("url") ? { kind: "navigate", url: str("url")!, intent } : null;
      case "hv.browser-screenshot":
        return { kind: "screenshot", intent };
      case "hv.browser-get-text":
        return { kind: "get-text" };
      case "hv.browser-read-console":
        return { kind: "read-console", lines: num("lines") };
      case "hv.browser-read-network":
        return { kind: "read-network", limit: num("limit") };
      case "hv.browser-click":
        return str("selector") ? { kind: "click", selector: str("selector")!, intent } : null;
      case "hv.browser-type":
        return str("selector") !== undefined && str("text") !== undefined
          ? { kind: "type", selector: str("selector")!, text: str("text")!, intent }
          : null;
      case "hv.browser-evaluate":
        return str("code") ? { kind: "evaluate", code: str("code")!, intent } : null;
      case "hv.browser-close":
        return { kind: "close", intent };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/**
 * §32: the blocking web-tool inputs, and the one notify that cancels one.
 *
 * Payload in `title` because these are blocking INPUTS (a notify uses
 * `message`; §26 records what getting that backwards costs). `toolCallId` rides
 * along so `hv.web-cancel` can find the in-flight request — Pi hands
 * `execute()` an AbortSignal, and an abandoned crawl otherwise holds one of the
 * service's two worker slots for its full two minutes.
 */
type WebReq =
  | { kind: "search"; toolCallId: string; query: string; limit?: number; includeContent?: boolean }
  | { kind: "fetch"; toolCallId: string; url: string; maxChars?: number; startIndex?: number; fresh?: boolean }
  | { kind: "map"; toolCallId: string; url: string; search?: string; limit?: number }
  | {
      kind: "crawl";
      toolCallId: string;
      url: string;
      limit?: number;
      maxDepth?: number;
      includePaths?: string[];
      excludePaths?: string[];
      maxCharsPerPage?: number;
    };

/** In-flight web calls by toolCallId, so a cancel notify can abort one. */
const webInflight = new Map<string, AbortController>();

function parseWebReq(r: { method?: string; title?: string }): WebReq | null {
  if (r.method !== "input") return null;
  try {
    const p = JSON.parse(r.title ?? "") as Record<string, unknown>;
    const kind = typeof p.kind === "string" ? p.kind : "";
    if (!kind.startsWith("hv.web-")) return null;
    const str = (k: string): string | undefined => (typeof p[k] === "string" ? (p[k] as string) : undefined);
    const num = (k: string): number | undefined => (typeof p[k] === "number" ? (p[k] as number) : undefined);
    const bool = (k: string): boolean | undefined => (typeof p[k] === "boolean" ? (p[k] as boolean) : undefined);
    const strs = (k: string): string[] | undefined =>
      Array.isArray(p[k]) ? (p[k] as unknown[]).filter((x): x is string => typeof x === "string") : undefined;
    const toolCallId = str("toolCallId") ?? "";
    const url = str("url");
    switch (kind) {
      case "hv.web-search": {
        const query = str("query");
        return query ? { kind: "search", toolCallId, query, limit: num("limit"), includeContent: bool("includeContent") } : null;
      }
      case "hv.web-fetch":
        return url
          ? { kind: "fetch", toolCallId, url, maxChars: num("maxChars"), startIndex: num("startIndex"), fresh: bool("fresh") }
          : null;
      case "hv.web-map":
        return url ? { kind: "map", toolCallId, url, search: str("search"), limit: num("limit") } : null;
      case "hv.web-crawl":
        return url
          ? {
              kind: "crawl",
              toolCallId,
              url,
              limit: num("limit"),
              maxDepth: num("maxDepth"),
              includePaths: strs("includePaths"),
              excludePaths: strs("excludePaths"),
              maxCharsPerPage: num("maxCharsPerPage"),
            }
          : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** §32: the model's turn was aborted — stop the HTTP call and the crawl job. */
function parseWebCancel(r: { method?: string; message?: string }): { toolCallId: string } | null {
  if (r.method !== "notify") return null;
  try {
    const p = JSON.parse(r.message ?? "") as { kind?: string; toolCallId?: string };
    return p?.kind === "hv.web-cancel" && typeof p.toolCallId === "string" ? { toolCallId: p.toolCallId } : null;
  } catch {
    return null;
  }
}

/**
 * §31: the blocking document-read input. Main ALWAYS answers one.
 *
 * Payload on `title` because this is an INPUT — the same trap hv.terminal-* and
 * hv.browser-* record, one envelope over.
 */
function parseDocumentReq(r: { method?: string; title?: string }):
  | { path: string; offset?: number; limit?: number }
  | null {
  if (r.method !== "input") return null;
  try {
    const p = JSON.parse(r.title ?? "") as Record<string, unknown>;
    if (p.kind !== "hv.document-read" || typeof p.path !== "string") return null;
    return {
      path: p.path,
      offset: typeof p.offset === "number" ? p.offset : undefined,
      limit: typeof p.limit === "number" ? p.limit : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * §33: the three blocking memory envelopes. Main writes, main answers — ALWAYS, or the bridge
 * hangs on a promise nothing resolves.
 *
 * Validation here is shape only (is this one of ours, and are the fields the right type). The
 * store owns the slug, the caps and the secret scan, so the rules cannot differ between an
 * agent save and a human edit.
 */
export type MemoryEnvelope =
  | { kind: "hv.memory-save"; scope: MemoryScopeName; type: string; name: string; description: string; content: string }
  | { kind: "hv.memory-recall"; scope: MemoryScopeName; name: string }
  | { kind: "hv.memory-forget"; scope: MemoryScopeName; name: string };

export type MemoryScopeName = "global" | "workspace";

/** §33: every memory audit type, named once. The Audit page reads these and `memoryText`
 *  renders them; a type added in one place and not the other is a row nobody ever sees. */
export const MEMORY_EVENT_TYPES = [
  "memory.saved",
  "memory.refused",
  "memory.recalled",
  "memory.forgotten",
  "memory.edited",
  "memory.imported",
] as const;

/** §35 (docs-round #7): every schedule audit type, named once. The Audit page reads these,
 *  `SCHEDULE_EVENT_LABELS` (AuditView.tsx) words them, and tests/audit-filters.test.ts keeps the
 *  two lists equal. */
export const SCHEDULE_EVENT_TYPES = [
  "schedule.create",
  "schedule.update",
  "schedule.delete",
  "schedule.fire",
  "schedule.skip",
  "schedule.done",
  "schedule.missed",
] as const;

export function parseMemoryEnvelope(r: { method?: string; title?: string }): MemoryEnvelope | null {
  if (r.method !== "input") return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(r.title ?? "") as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = p?.kind;
  const scope = p?.scope;
  if (scope !== "global" && scope !== "workspace") return null;
  const str = (k: string): string | null => (typeof p[k] === "string" && (p[k] as string).length > 0 ? (p[k] as string) : null);
  const name = str("name");
  if (!name) return null;
  if (kind === "hv.memory-recall") return { kind, scope, name };
  if (kind === "hv.memory-forget") return { kind, scope, name };
  if (kind === "hv.memory-save") {
    const type = str("type");
    const description = str("description");
    // An empty content is a real refusal reason, so let it through as "" and let the store say so.
    const content = typeof p.content === "string" ? p.content : null;
    if (type === null || description === null || content === null) return null;
    return { kind, scope, type, name, description, content };
  }
  return null;
}

/** §23: the blocking plan-write input payload (main writes the file, answers with the path), else null. */
function parsePlanWrite(r: { method?: string; title?: string }): { plan: string } | null {
  if (r.method !== "input") return null;
  try {
    const p = JSON.parse(r.title ?? "") as { kind?: string; plan?: unknown };
    return p?.kind === "hv.plan-write" && typeof p.plan === "string" ? { plan: p.plan } : null;
  } catch {
    return null;
  }
}

/** §38: what update/index.ts needs from this closure — see the return below. */
export interface UpdateDeps {
  liveSessions: () => Array<{ id: string; title: string }>;
  isIdle: (id: string) => boolean;
  pendingSessionIds: () => string[];
  terminalsOpen: () => number;
  audit: (data: Record<string, unknown>) => void;
  send: (channel: string, payload?: unknown) => void;
}

export function registerIpc(
  windows: WindowRegistry<BrowserWindow>,
  /** index.ts owns the layout file (it owns the registry); passed in rather than
      imported so ipc.ts and index.ts do not form a cycle. */
  persistLayout: () => void,
  /**
   * §35: open a window. Passed in for the same no-cycle reason as persistLayout.
   * A scheduled run's notification can be clicked while the app is running with
   * every window closed (macOS keeps it alive), and there is then nothing to
   * focus — so the click has to be able to make one.
   */
  openWindow: () => BrowserWindow,
): UpdateDeps {
  /**
   * §7 round 23 — ONE push helper, and it fans out to every window.
   *
   * Every window runs the same deterministic reducer over the same stream and
   * renders only the sessions whose tabs it holds, so a broadcast cannot show
   * one transcript twice ("a tab lives in exactly one window"). The registry
   * still guards each send: on quit a Pi child can flush a final event after a
   * webContents is destroyed, and sending then throws.
   */
  const send = (channel: string, payload?: unknown): void => windows.broadcast(channel, payload);
  /**
   * The window an ipc call came from. A modal dialog must parent on it — before
   * round 23 all seven parented on the one captured window, which in a second
   * window would put the sheet on somebody else's title bar.
   */
  const ownerOf = (e: { sender: { id: number } }): BrowserWindow => {
    const w = windows.bySender(e.sender) ?? windows.primary();
    // Unreachable: the event itself proves a live renderer, whose window is
    // either still registered or outlived by another. Non-null so a dialog can
    // parent unconditionally; a throw here rejects the invoke, which every
    // caller already handles, rather than parenting a sheet on nothing.
    if (!w) throw new Error("no window to parent a dialog on");
    return w;
  };
  // §27: whole-state voice snapshots, same broadcast shape as
  // hv:mcp-status-changed. The facade already throttles to ~4 Hz — a 652 MB
  // body fires `data` thousands of times a second.
  onVoiceStatus((s) => send("hv:voice-status-changed", s));
  const userData = app.getPath("userData");
  const index = new SessionIndex(path.join(userData, "session-index.json"));
  // Heal stale absolute piSessionFile paths after a userData move (the
  // hv-scaffold → HappyVibe rename), else resume loads no history.
  index.rebaseSessionFiles(sessionDir());
  const workspaces = new WorkspaceRegistry(path.join(userData, "workspaces.json"));
  // §13 (2026-10-05): Pi's built-in MCP reads <agentDir>/mcp.json directly, so the
  // adapter-era keys are translated before the first spawn — every launch, idempotent.
  // Stored mcp: rules are respelled once (Pi writes `-` as `_` in tool names).
  try {
    migrateGlobalMcpFile(path.join(agentDir(), "mcp.json"));
    if (!getMcpRulesMigrated()) {
      const servers = [path.join(agentDir(), "mcp.json"), ...workspaces.list().map((w) => path.join(w, ".mcp.json"))]
        .flatMap((f) => Object.keys(readMcpFile(f).mcpServers));
      const rf = rulesFile();
      if (fs.existsSync(rf)) {
        const { rules, changed } = migrateMcpRules(parseRulesFile(fs.readFileSync(rf, "utf8")), servers);
        if (changed) fs.writeFileSync(rf, JSON.stringify(rules, null, 2));
      }
      setMcpRulesMigrated(true);
    }
  } catch (e) {
    console.warn("[hv] MCP launch migration failed:", e);
  }
  /**
   * §29 worktrees — discovered roots beside the registered ones.
   *
   * Two directions, and mixing them is the mistake to avoid. `roots()` is the
   * admission list for anything that touches FILES: a worktree's own checkout
   * is what a session there reads and writes. `projectOf()` is the redirect for
   * anything that reads CONFIG: a worktree is short-lived and has no settings
   * page, so its model override, bypass, activations and memory toggle are the
   * parent's.
   */
  const worktrees = new WorktreeIndex(() => workspaces.list(), listWorktreesSync);
  const roots = (): string[] => worktrees.roots();
  /**
   * Ask git what worktrees a REGISTERED workspace has, and push only when the
   * answer changed. Parents only: a worktree is not a parent, and discovering
   * from one would nest rows under rows.
   */
  const refreshWorktrees = async (workspaceId: string): Promise<void> => {
    if (!workspaces.list().some((w) => normPath(w) === normPath(workspaceId))) return;
    if (worktrees.set(workspaceId, await listWorktrees(workspaceId))) {
      send("hv:worktrees-changed", { workspaceId, worktrees: worktrees.of(workspaceId) });
    }
  };
  // §35: declared up here because spawnOpts reads it — a read-only schedule's
  // run is clamped by the ENVIRONMENT, re-derived at every spawn.
  const scheduleStore = new ScheduleStore(path.join(userData, "schedules.json"));
  // §39: the EventLog tap. Its state is declared before `log` so an early
  // append can never reach an uninitialised binding.
  const promptShownAt = new Map<string, { at: number; sid: string }>(); // ui-request id → when, whose
  const answeredWaits = new Map<string, number[]>(); // sessionId → FIFO of wait ms
  const lastCommitDraft = new Map<string, string>(); // workspaceId → last generated message
  const tap: TapContext = {
    waitSec: (sid) => {
      const ms = answeredWaits.get(sid)?.shift();
      return ms === undefined ? undefined : Math.round(ms / 1000);
    },
    aiMessage: (ws, m) => typeof m === "string" && !!ws && lastCommitDraft.get(ws)?.trim() === m.trim(),
    isStorePlugin: storePluginId,
    isScheduleSession: (sid) => !!(sid && index.get(sid)?.scheduleId),
    inWorktree: (ws) => !!ws && worktrees.projectOf(ws) !== ws,
  };
  // Round 29: each session's "Allow for session" grants, handed back on every respawn of it.
  const sessionGrants = new SessionGrants();
  const log = new EventLog(path.join(userData, "events.jsonl"), (e) => {
    const r = eventFromLog(e, tap);
    if (r) track(r.name, r.params);
  });
  // §37: crash rows written before this point (a boot crash, which is the one
  // we most want) were buffered — hand them the log now.
  attachCrashAudit(log);
  const pidFile = path.join(userData, "pi-pids.json");

  // ── §26 Terminals ──────────────────────────────────────────────────────────
  // PTYs are owned by MAIN, so they outlive a renderer reload — which is the
  // whole reason a re-attaching tab can repaint from the headless mirror
  // instead of starting a fresh shell. Data goes straight out on a push
  // channel; the renderer writes it into xterm without it ever touching React
  // state (§7's streaming invariant).
  // §26 part 2: terminal_read's `waitMs` settles for quiet rather than making
  // the agent sleep in bash. One tap on the data callback, no other consumer.
  const termDataTaps = new Map<string, Set<() => void>>();
  const onTerminalData = (id: string, cb: () => void): (() => void) => {
    const set = termDataTaps.get(id) ?? new Set();
    termDataTaps.set(id, set);
    set.add(cb);
    return () => set.delete(cb);
  };
  const terminals = new TerminalManager(
    (id, data) => {
      for (const cb of termDataTaps.get(id) ?? []) cb();
      send("hv:term-data", { id, data });
    },
    (id, code) => send("hv:term-exit", { id, code }),
    (id, title) => send("hv:term-title", { id, title }),
  );
  // §26 part 2: who owns which terminal, the cap, the busy-reuse refusal and the
  // interleave hold. TerminalManager stays session-ignorant.
  const agentTerminals = new AgentTerminals(terminals);
  // A PTY is a child of main, not of a Pi session, so nothing else tears them
  // down. Without this a quit leaks every running shell.
  app.on("before-quit", () => terminals.killAll());

  // ── §28 Embedded browser ───────────────────────────────────────────────────
  // Panes are owned by MAIN for the same reason PTYs are: they outlive a
  // renderer reload and a Pi respawn. Every request the guest makes is logged
  // here — the egress gate lives on the partition (browsers.ts), not on the
  // tool call, because JS inside the page can navigate without any tool.
  const browsers = new BrowserManager(
    (info) => send("hv:browser-state", info),
    (id, req) => {
      // Deliberately NOT one EventLog entry per subresource: a single page load
      // is dozens, and drowning the audit trail is how it stops being read. The
      // ring buffer holds them all for browser_read_network; the LOG records
      // main-frame navigations, which is what a human audits.
      if (req.resourceType === "mainFrame") {
        void log.append({ type: "browser.nav", data: { browserId: id, url: req.url, method: req.method } });
      }
    },
  );
  const agentBrowsers = new AgentBrowsers(browsers);
  app.on("before-quit", () => browsers.destroyAll());

  /**
   * §26: resolve when the terminal has produced no bytes for ~400ms, or when
   * the cap expires. Without it the agent's only way to wait is bash("sleep 3"),
   * a second gated tool call per poll, forever.
   */
  const settleQuiet = (terminalId: string, capMs: number): Promise<void> => {
    const QUIET_MS = 400;
    return new Promise((resolve) => {
      let last = Date.now();
      const started = last;
      const off = onTerminalData(terminalId, () => {
        last = Date.now();
      });
      const tick = setInterval(() => {
        if (Date.now() - last >= QUIET_MS || Date.now() - started >= capMs) {
          clearInterval(tick);
          off();
          resolve();
        }
      }, 100);
      tick.unref?.();
    });
  };

  // ── §14 Skills ─────────────────────────────────────────────────────────────
  const skillRegistry = new SkillRegistry(path.join(userData, "skills-approvals.jsonl"));
  // Pre-approve bundled starter skills (ON by default for new items, PRD §14 2026-09-27) — idempotent.
  try {
    installBundledSkills(bundledSkillsDir(piRuntimeDir()), skillRegistry, new Date().toISOString());
  } catch (e) {
    console.warn("[hv] bundled skills install failed:", e);
  }
  const skillsManifestDir = path.join(userData, "skills-manifests");
  const globalScanDirs = () => ({
    managedDir: managedSkillsDir(agentDir()),
    bundledDir: bundledSkillsDir(piRuntimeDir()),
    linkedDirs: getLinkedSkillDirs(),
  });
  /** Global-scope skills (bundled + managed + linked), current on-disk snapshot. */
  const discoverGlobalSkills = (): DiscoveredSkill[] => discoverGlobal(globalScanDirs());
  /** The (skill, scope) entries a session in this workspace should spawn with. */
  const activeSkillEntries = (
    workspace: string,
    project: string = workspace,
  ): Array<{ skill: DiscoveredSkill; scope: "global" | "workspace" }> => {
    // §29 worktrees: the activation checklist is the PROJECT's (a worktree has
    // no settings page); the skill FILES are read from the root itself.
    const activation = workspaces.getSkillsActive(project);
    const global = discoverGlobalSkills();
    const ws = discoverWorkspace(workspace);
    const activeGlobal = new Set(resolveActiveSkills(global, skillRegistry, activation));
    const activeWs = new Set(resolveActiveSkills(ws, skillRegistry, activation));
    return [
      ...global.filter((s) => activeGlobal.has(s.id)).map((skill) => ({ skill, scope: "global" as const })),
      ...ws.filter((s) => activeWs.has(s.id)).map((skill) => ({ skill, scope: "workspace" as const })),
    ];
  };
  /** Write this session's loaded-skills manifest → HV_SKILLS_FILE. Returns the path. */
  const writeSkillsManifest = (sessionId: string, entries: ReturnType<typeof activeSkillEntries>): string => {
    fs.mkdirSync(skillsManifestDir, { recursive: true });
    const file = path.join(skillsManifestDir, `${sessionId}.json`);
    fs.writeFileSync(file, JSON.stringify(buildManifest(entries)));
    // The renderer's session chip + /skill: menu read THIS file. skillsChanged()
    // fires when config changes, which is BEFORE the debounced respawn rewrites
    // the manifest — so notify again here, once the new set is actually on disk,
    // or the chip shows the pre-change set until the user switches sessions.
    send("hv:skills-changed");
    return file;
  };
  const skillsChanged = (): void => send("hv:skills-changed");

  // ── §24 Commands (prompt templates) ────────────────────────────────────────
  // The §14 shape, one axis simpler: a command is ONE .md file, so the approval
  // key is a file path and the gate is `--no-prompt-templates` + one
  // `--prompt-template <file>` per approved command. There is NO manifest —
  // Pi expands templates itself, so the bridge is handed nothing about commands.
  const promptTemplateRegistry = new PromptTemplateRegistry(path.join(userData, "prompt-templates-approvals.jsonl"));
  try {
    installBundledPromptTemplates(bundledPromptTemplatesDir(piRuntimeDir()), promptTemplateRegistry, new Date().toISOString());
  } catch (e) {
    console.warn("[hv] bundled prompts install failed:", e);
  }
  const globalPromptTemplateDirs = () => ({
    managedDir: managedPromptTemplatesDir(agentDir()),
    bundledDir: bundledPromptTemplatesDir(piRuntimeDir()),
    linkedDirs: getLinkedPromptTemplateDirs(),
  });
  const globalPromptTemplates = (): DiscoveredPromptTemplate[] => discoverGlobalPromptTemplates(globalPromptTemplateDirs());
  /** The command FILES a session in this workspace should spawn with (--prompt-template args). */
  const activePromptTemplateEntries = (workspace: string, project: string = workspace): string[] => {
    // §29 worktrees: activation is the PROJECT's, the files are the root's —
    // the same split as activeSkillEntries above.
    const activation = workspaces.getPromptTemplatesActive(project);
    return [
      ...resolveActivePromptTemplates(globalPromptTemplates(), promptTemplateRegistry, activation),
      ...resolveActivePromptTemplates(discoverWorkspacePromptTemplates(workspace), promptTemplateRegistry, activation),
    ];
  };
  const promptTemplatesChanged = (): void => send("hv:prompt-templates-changed");
  /**
   * §24: main's OUTGOING message → what the user actually typed. Only populated
   * when the two differ, i.e. when a command's @mentions were rewritten to paths
   * (commandMentions.ts). The bridge can only ever report the outgoing form, so
   * without this the card would be titled `/explain src/audio/Sfx.ts` while the
   * user typed `/explain @Sfx.ts`. Consumed once, when the pairing notify lands.
   * ponytail: cleared wholesale past a generous cap — a stale miss costs a card
   * title, never a message.
   */
  const typedByOutgoing = new Map<string, string>();
  /**
   * Round 11: the open-file set last sent to each session, so the block rides a
   * prompt only when it CHANGED. Without this every turn carries its own
   * snapshot and the model sees a history of stale lists. Cleared when the
   * session ends (an id is never reused).
   */
  const lastOpenFiles = new Map<string, string[]>();
  // §9: a session's "pre" capture in flight. A message sent to the same session
  // while it runs waits for it, so the two reach Pi in the order they were sent.
  const pendingPre = new Map<string, Promise<unknown>>();
  // §9: whether Rewind keeps a copy of this workspace's files (Settings › Permissions ›
  // Rewind, or the workspace's override). Read per capture, so a change applies to the
  // next message; a worktree reads its project's setting, like bypass.
  const fileRewindOn = (workspaceId: string): boolean => resolveFileRewind(worktrees.projectOf(workspaceId));
  /**
   * §26 part 2: the same idea for the terminals a session started. The RENDERED
   * block is stored rather than the list, because it is sorted and therefore
   * byte-stable — so the change check is a string compare and needs no
   * openFilesChanged twin.
   */
  const lastOpenTerminals = new Map<string, string>();
  /** §28: the same trick for the one-line open-browser block. */
  const lastOpenBrowser = new Map<string, string>();
  /**
   * §24: the typed form of every command invocation logged for a session, keyed
   * by sha256(expanded). Restore hashes each user message against this map, so a
   * reloaded transcript shows the card instead of the expansion (restore.ts).
   */
  const promptTemplatePairs = async (sessionId: string): Promise<Map<string, string>> =>
    new Map(
      (await log.read({ type: "prompt-template.invoked", sessionId }))
        .map((ev) => [String(ev.data?.expandedHash ?? ""), String(ev.data?.typed ?? "")] as const)
        .filter(([hash, typed]) => hash && typed),
    );

  // Kill pi processes a previous app run left behind (crash / force-quit).
  const swept = sweepOrphans(pidFile);
  if (swept.length) console.warn("[hv] swept orphan pi processes:", swept);

  // B6: install/refresh the bundled built-in agents into the app-owned agent
  // dir (idempotent, never clobbers user edits). tintinweb discovers them.
  try {
    installBuiltinAgents(path.join(piRuntimeDir(), "agents"));
  } catch (e) {
    console.warn("[hv] built-in agent install failed:", e);
  }

  // §12 (2026-09-26): tintinweb's global settings (subagentSettings.ts).
  try {
    writeTintinwebSettings();
  } catch (e) {
    console.warn("[hv] tintinweb settings write failed:", e);
  }

  // The Agents page's per-agent switch lives in this file's `agentOverrides`; the
  // bridge reads it live (twDisabledAgents), so it is written even with no overrides.
  try {
    writeSubagentSettings();
  } catch (e) {
    console.warn("[hv] subagent settings write failed:", e);
  }
  try {
    writePiCompactionSetting();
  } catch (e) {
    console.warn("[hv] compaction setting write failed:", e);
  }
  // A dropped connection pauses the turn for minutes instead of ending it (providerError.ts RETRY_POLICY).
  try {
    writePiRetrySetting();
  } catch (e) {
    console.warn("[hv] retry setting write failed:", e);
  }

  // §5 (2026-08-29): reclaim sub-agent data whose session is already gone. Before
  // deleteSessionChildren existed, every deleted session left its child Pi session
  // files and its subagent-artifacts behind — 18 orphaned directories and 13
  // unreferenced artifact run-ids on the machine this was found on. Cheap half
  // (directories, by name) needs no reads; the artifact half bails entirely if any
  // session file is unreadable. Non-blocking: a slow disk must not delay the window.
  setTimeout(() => {
    try {
      const swept = sweepOrphanedSubagentData(sessionDir());
      if (swept.dirs || swept.artifacts) {
        console.log(`[hv] swept ${swept.dirs} orphaned sub-agent dir(s), ${swept.artifacts} artifact file(s)`);
      }
    } catch (e) {
      console.warn("[hv] sub-agent sweep failed:", e);
    }
  }, 0).unref?.();


  // W1.3: main-side activity knowledge (busy / pending prompt / subagent) —
  // hibernation must never touch a genuinely active session.
  const activity = new SessionActivity();
  /** §35: when the current turn began, per session — the run duration a finish notification reports. */
  const turnStartedAt = new Map<string, number>();
  // §39: per-turn counts for `agent_turn_completed`, and the last assistant
  // message's end (the renderer's own rule: a failed attempt that was retried
  // does not count, the final one decides).
  const turns = new TurnTracker();
  // §39: a model-less session refuses on every respawn (wake, MCP reload); count it once.
  const noModelOnce = new OnceSet();
  // §39: the session bypass as last applied, so a repeated "/hv-dangerous on" is not a change.
  const sessionBypass = new Map<string, boolean>();
  const lastStop = new Map<string, { stopReason?: string; errorMessage?: string; provider?: string; model?: string }>();
  const endTurn = (sessionId: string, how: TurnEnd): void => {
    const p = turns.end(sessionId, how);
    const m = lastStop.get(sessionId);
    lastStop.delete(sessionId);
    if (p) track("agent_turn_completed", { ...p, ...turnModel(sessionId, m) });
  };
  // §39: the model the turn actually ran on (the final assistant message's),
  // falling back to the resolved chain; billing by the ledger's own rule.
  const turnModel = (sessionId: string, m?: { provider?: string; model?: string }): Record<string, string> => {
    const meta = index.get(sessionId);
    const r = m?.provider && m.model ? { provider: m.provider, modelId: m.model } : meta ? resolveSpawnModel(meta.workspaceId, sessionId) : null;
    if (!r) return {};
    // ponytail: plan vs metered from the provider alone; `unknown` needs the ledger's per-call price, which the pill owns.
    return { ...modelParams(r.provider, r.modelId), billing: planProvidersFor(providerKeyStatus()).has(r.provider) ? "plan" : "metered" };
  };
  const providerCount = (): number =>
    Object.values(providerKeyStatus()).filter(Boolean).length + listCustomEndpoints().length + authJsonProviders(agentDir()).length;
  const readonlyForSession = (sessionId?: string): boolean => {
    if (!sessionId) return false;
    const scheduleId = index.get(sessionId)?.scheduleId;
    return !!scheduleId && scheduleStore.get(scheduleId)?.mode === "readonly";
  };

  /**
   * §16 (2026-07-30): every provider a spawn could legitimately use. Sent to the
   * renderer via hv:get-providers so BOTH sides filter with the SAME set — an
   * auth-filtered list on one side and this one on the other made the chip claim
   * a model that the spawn did not use.
   */
  const knownProviders = (): string[] => [
    ...BYOK_PROVIDER_IDS,
    ...OAUTH_PROVIDERS.map((p) => p.id),
    "ollama",
    ...listCustomEndpoints().map((e) => e.providerKey),
  ];

  /**
   * The model a spawn should use: session → workspace → global, skipping any
   * tier whose provider no longer exists (a deleted custom endpoint). Mirrors
   * dropUnknownProvider in renderer composer.ts — change both or neither.
   * Used by EVERY spawn path (chat sessions, title generation, AGENTS.md
   * proposal) so the resolution lives in exactly one place on this side.
   */
  const resolveSpawnModel = (
    root?: string,
    sessionId?: string,
  ): { provider: string; modelId: string } | null => {
    const known = knownProviders();
    const live = (m: { provider: string; modelId: string } | null | undefined) =>
      m && known.includes(m.provider) ? m : null;
    // §29 worktrees: the middle tier is the PROJECT's override, and the routing
    // happens HERE rather than at the eight call sites — six of them hand over a
    // session's own root, and one that forgot would silently run a worktree on
    // the global default while its project says otherwise. `projectOf` is the
    // identity for a registered workspace, so this changes nothing without one.
    const project = root ? worktrees.projectOf(root) : undefined;
    return (
      live(sessionId ? index.get(sessionId)?.model : null) ??
      live(project ? workspaces.getModel(project) : null) ??
      live(getDefaultModel())
    );
  };

  /** §16 round 16: session override → global default. Mirrors resolveSpawnModel's
   *  shape but with two tiers, and returns null rather than inventing one. */
  const resolveSpawnThinking = (sessionId?: string): string | null =>
    resolveThinking(
      sessionId ? (index.get(sessionId)?.thinking as never) : null,
      getDefaultThinking() as never,
    );

  /**
   * §33 — the ONE place a scope becomes a directory. The envelope handler, the Memory page's
   * IPC and spawnOpts all route through it, so an agent save and a human edit can never land in
   * different folders.
   *
   * Returns null when the scope is unavailable: memory off globally, no workspace for a
   * workspace-scoped call, or that workspace's own toggle off. Null is a refusal with a reason,
   * never a silent fallback to the other scope.
   */
  const memoryDirFor = (
    scope: "global" | "workspace",
    workspaceId?: string | null,
    project: string | null | undefined = workspaceId,
  ): string | null => {
    if (!getBuiltinTools().memory) return null;
    if (scope === "global") return memoryRoot(agentDir());
    if (!workspaceId) return null;
    // §29 worktrees: the on/off toggle is the PROJECT's. The KEY needs no
    // routing — §33 already hashes the common dir's parent, so a worktree and
    // its project resolve to one folder (pinned in memory-store.test.ts).
    if (!workspaces.getMemoryActive(project ?? workspaceId)) return null;
    return workspaceMemoryDir(agentDir(), workspaceMemoryKey(workspaceId, gitCommonDir(workspaceId)));
  };

  /** Everything a Pi spawn needs from provider config (B3) + rules delivery (B4).
   *  Model resolution (W2.1, full PRD hierarchy): session override → workspace
   *  override → global default. Mirrors resolveModel in renderer composer.ts. */
  const spawnOpts = (workspace?: string, resumeFile?: string, sessionId?: string) => {
    /**
     * §29 worktrees — `workspace` stays the CWD (a session in a worktree edits
     * the worktree's files); `project` is who it reads config from. For a
     * registered workspace the two are the same string, so nothing below
     * changes meaning for a user who has no worktrees.
     */
    const project = workspace ? worktrees.projectOf(workspace) : undefined;
    // The session starts with this bypass (HV_BYPASS), so §39's session-bypass analytics
    // start from it: a click on the banner's "Turn off" is then a change, and counted.
    const bypass = resolveBypass(project ?? null);
    if (sessionId) sessionBypass.set(sessionId, bypass);
    // §14: resolve the approved ∩ enabled ∩ active-for-workspace skill set and
    // write the per-session manifest the bridge reads (HV_SKILLS_FILE). Only for
    // real chat sessions — the utility client ($HOME, no workspace/id) loads none.
    // §13 round 26: the Skills switch off ⇒ no entries, so no --skill and an empty manifest.
    const builtins = getBuiltinTools();
    const entries = workspace && sessionId && builtins.skills ? activeSkillEntries(workspace, project) : [];
    // §33: the two memory scopes, resolved per spawn like every other tier here.
    //
    // The utility client has no workspace and no session id and gets NEITHER — it drives
    // /hv-login, never a conversation, so a memory policy in its prompt would be pure cost.
    //
    // The workspace dir is omitted when the per-workspace toggle is off, and the bridge then
    // renders no workspace block at all (renderMemorySection's `workspace: null`). Both dirs
    // are created eagerly so the bridge's first read cannot race the first save.
    let memoryGlobalDir: string | undefined;
    let memoryWorkspaceDir: string | undefined;
    if (sessionId) {
      memoryGlobalDir = memoryDirFor("global") ?? undefined;
      memoryWorkspaceDir = (workspace ? memoryDirFor("workspace", workspace, project) : null) ?? undefined;
      // Created eagerly so the bridge's first per-turn read cannot race the first save.
      for (const d of [memoryGlobalDir, memoryWorkspaceDir]) if (d) fs.mkdirSync(d, { recursive: true });
    }
    return {
      model: resolveSpawnModel(project, sessionId),
      thinking: resolveSpawnThinking(sessionId),
      agentDir: agentDir(),
      providerEnv: providerEnv(),
      resumeFile,
      rulesFile: rulesFile(),
      // #14: persistent bypass resolved workspace ?? global ?? off; re-applied on
      // every (re)spawn so it survives respawns (unlike session dangerous mode).
      bypass,
      // §9: Rewind's copy of the files, resolved like bypass. Off ⇒ an edit asks (HV_FILE_REWIND=0).
      fileRewind: resolveFileRewind(project ?? null),
      // Round 29: "Allow for session" survives the respawn (never a fork — a fork is a new id).
      grants: sessionId ? sessionGrants.list(sessionId) : undefined,
      // §35: a run whose schedule says Read-only spawns clamped. Re-derived here
      // rather than stored on the session, so a resume, a hibernation wake and
      // an MCP reload all recompute it — the clamp cannot be lost by a respawn.
      readonly: readonlyForSession(sessionId),
      // §4 Windows round: Git Bash if Pi can find one, else Pi's powershell tool.
      // Probed at EVERY spawn — installing Git for Windows then takes effect on the
      // next session, with no restart and nothing to configure.
      agentShell: platform.agentShell().shell,
      // §13 round 6: global on/off for built-in custom tools, re-applied on
      // every (re)spawn — mirrors bypass, but global-only (no workspace tier).
      // §17 round 30: a session a session tool started gets none of the eight tools.
      builtinTools: builtinsForSession(builtins, sessionId ? index.get(sessionId) : undefined),
      memoryGlobalDir,
      memoryWorkspaceDir,
      // Prompt-cache retention: global, spawn-time (PI_CACHE_RETENTION).
      longCache: getLongCache(),
      // Privacy round D10: Model list off (or locked) → this Pi skips pi.dev and the fd/rg download.
      offline: !getSwitch("modelList"),
      // §13 round 27: generate_image exists only with the switch on AND an OpenRouter credential.
      imageModel: builtins.images && openRouterReady() ? resolveImageModel(IMAGE_MODELS, getImageModel()) ?? undefined : undefined,
      skills: entries.map((e) => e.skill.id),
      skillsFile: sessionId ? writeSkillsManifest(sessionId, entries) : undefined,
      // §24: one --prompt-template per approved ∩ enabled ∩ active command. No
      // manifest counterpart — the bridge reads nothing about commands.
      promptTemplates: workspace && sessionId ? activePromptTemplateEntries(workspace, project) : [],
      // §16 round 21: the identity paragraph is unconditional (spawn.ts), and
      // passing it REPLACES Pi's discovery of APPEND_SYSTEM.md — so the user's
      // own additions must be handed over explicitly or they stop applying.
      appendFile: globalAppendFile(agentDir()),
    };
  };

  /**
   * §28: can THIS session's model read an image?
   *
   * Pi's registry is the only thing that knows (`input` includes "image"), and
   * it answers over the utility client, so the list is fetched once and cached.
   * Deliberately resolved here rather than mirrored into a second capability
   * table: `resolveSpawnModel` is already the one place that knows which model a
   * session runs, and a second list is a second thing to be wrong.
   * Unknown model, or no list yet ⇒ FALSE — the honest default is text, exactly
   * as the composer's attach button defaults to disabled (composer.ts
   * supportsVision, same rule).
   */
  let visionModels: Array<{ provider: string; id: string; input?: string[] }> | null = null;
  /** §13 round 27: OpenRouter is the only provider Pi lists image models under — a key or a sign-in. */
  const openRouterReady = (): boolean => !!providerKeyStatus().openrouter || authJsonProviders(agentDir()).includes("openrouter");
  const sessionCanSeeImages = async (workspace?: string, sessionId?: string): Promise<boolean> => {
    try {
      const ref = resolveSpawnModel(workspace, sessionId);
      if (!ref) return false;
      if (!visionModels) {
        const c = await ensureUtility();
        const res = await c.send({ type: "get_available_models" });
        visionModels = (res.data as { models?: Array<{ provider: string; id: string; input?: string[] }> })?.models ?? [];
      }
      const m = visionModels.find((x) => x.provider === ref.provider && x.id === ref.modelId);
      return m?.input?.includes("image") ?? false;
    } catch {
      return false;
    }
  };

  const manager = new SessionManager({
    pidFile,
    spawn: (workspace, resumeFile, sessionId) => {
      // §16 finding 7 (2026-08-29): refuse rather than spawn a chat session with
      // no model. The app used to pin one to a hardcoded deepseek/deepseek-v4-
      // flash — a provider the user may never have configured. This is the ONE
      // choke point every chat spawn routes through (create, resume, hibernation
      // wake), and it is deliberately not in resolvePiSpawn: the utility client
      // must still spawn model-less to drive /hv-login before any provider
      // exists. The renderer blocks send on the same condition (ChatView
      // noModel), so this is the backstop, not the message the user reads.
      if (!resolveSpawnModel(workspace, sessionId)) {
        if (noModelOnce.first(sessionId ?? workspace ?? "")) track("session_start_failed", { reason: "no_model" });
        throw new Error("No model configured — add a provider in Settings → Models.");
      }
      // §13 (2026-10-05): chat sessions — and only they — load Pi's MCP.
      return new PiClient(resolvePiSpawn(workspace, sessionDir(), piRuntimeDir(), { ...spawnOpts(workspace, resumeFile, sessionId), mcp: true }));
    },
    // W1.3: called at the cap — hibernate the oldest idle session (stats
    // captured best-effort like close-session, index marked, renderer told),
    // or return null so the manager refuses honestly.
    hibernate: async (liveIds) => {
      const victim = activity.oldestIdle(liveIds);
      if (!victim) return null;
      const client = manager.get(victim) as PiClient | null;
      let stats: unknown = null;
      if (client) {
        try {
          stats = (await client.send({ type: "get_session_stats" })).data ?? null;
        } catch {
          /* unresponsive — hibernate without stats */
        }
      }
      const meta = index.get(victim);
      void log.append({
        type: "session.hibernate",
        sessionId: victim,
        workspaceId: meta?.workspaceId,
        data: { stats: stats as Record<string, unknown> | null },
      });
      index.update(victim, { hibernated: true });
      sessionsChanged();
      return victim;
    },
  });

  // Which client owns a pending extension_ui_request id (permission modal, auth flows).
  const UTILITY = "__utility__";
  const uiOwners = new Map<string, string>();
  /**
   * §7 round 23 — name the ONE window that should show this prompt.
   *
   * Round 21 put a session's dialog inside that session's pane; this says whose
   * pane. Stamped on every `hv:ui-request`, but only the two MODAL kinds
   * (permission, ask_user) are gated on it in the renderer — a notify draws a
   * transcript card, and every window keeps every session's transcript so that
   * moving a tab later finds the history already there.
   */
  /**
   * §35: a `schedule_delete` prompt arrives naming a uuid, because the bridge
   * cannot read the schedules file. Rewritten HERE because stampPrompt is the
   * one choke point every `hv:ui-request` passes through — including the
   * `hv:pending-ui-requests` replay, which is the case a scheduled run needs.
   */
  const nameSchedule = (title?: string): string | undefined => {
    if (!title || !title.includes("schedule_delete")) return undefined;
    try {
      const p = JSON.parse(title) as Record<string, unknown>;
      const named = permissionSummary(p, (id) => scheduleStore.get(id));
      return named === null ? undefined : JSON.stringify({ ...p, summary: named });
    } catch {
      return undefined;
    }
  };
  /** §17 round 30: a send_to_session prompt names its target by title (same choke point). */
  const nameSessionTarget = (r: { sessionId?: string; title?: string }): string | undefined => {
    if (!r.title || !r.title.includes("send_to_session") || !r.sessionId) return undefined;
    const caller = index.get(r.sessionId);
    if (!caller) return undefined;
    try {
      const p = JSON.parse(r.title) as Record<string, unknown>;
      const named = sessionPermissionSummary(p, (ref) => {
        const hit = resolveRef(ref, sessionPool(caller));
        return "meta" in hit ? hit.meta.title : undefined;
      });
      return named === null ? undefined : JSON.stringify({ ...p, summary: named });
    } catch {
      return undefined;
    }
  };
  const stampPrompt = <T extends { sessionId?: string; title?: string }>(r: T): T & { promptWindowId?: number } => {
    const named = nameSchedule(r.title) ?? nameSessionTarget(r);
    const base = named === undefined ? r : { ...r, title: named };
    const id = promptWindowFor(
      r.sessionId === UTILITY ? undefined : r.sessionId,
      (sid) => windows.holderOf(sid),
      BrowserWindow.getFocusedWindow()?.id ?? null,
      windows.primary()?.id ?? null,
    );
    return id === null ? base : { ...base, promptWindowId: id };
  };
  /**
   * How many prompts each session is waiting on — computed in MAIN because it is
   * the only place that knows all of them. A renderer counting its own queue
   * would report only the prompts it was chosen to show, so the OTHER window's
   * sidebar would claim nothing is pending.
   */
  /**
   * BLOCKING ones only, and that is the whole point of a second map.
   *
   * `uiOwners` holds EVERY ui-request, notifies included — and a notify is
   * fire-and-forget, so nothing ever deletes it. Counting that map made the
   * sidebar's attention count climb with every transcript card a session ever
   * drew, and kept counting sessions that had been deleted. The renderer's old
   * count could not have this bug: its queue only ever held parsed modals.
   *
   * §35: it now retains the ENVELOPE rather than just the owner id, because a
   * scheduled run can raise a prompt when no window is open at all — see
   * pendingPrompts.ts and the `hv:pending-ui-requests` handler below.
   */
  const pendingUi = new PendingPrompts(BLOCKING_UI_METHODS);
  // docs round #2: the latest ON `hv.dangerous` notify per session, replayed to a window that opens later.
  const bypassNotices = new BypassNotices();
  /**
   * The app's ONE Notification constructor (§35's schedule messages, §10 round 25's
   * permission ask). The app can be running with every window closed on macOS —
   * which is the whole point of a scheduled run — so a click may have to open one.
   */
  const postNotification = (body: string, silent: boolean, onClick: () => void): void => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: "HappyVibe", body, silent });
    n.on("click", () => {
      const w = windows.primary() ?? openWindow();
      w.show();
      w.focus();
      onClick();
    });
    n.show();
  };
  /**
   * §10 round 25 — the Dock badge, the bounce, the taskbar flash and dot all come
   * from HERE: pendingUi already knows every blocking prompt across sessions and
   * windows, even with no window open (a §35 run at 3 a.m.). The renderer used to
   * report a per-window count that main summed — two sources for one number.
   */
  const applyAttention = (arrived: boolean, sessionId?: string): void => {
    const total = Object.values(pendingUi.counts(UTILITY)).reduce((a, b) => a + b, 0);
    const plan = attentionPlan({
      platform: platform.name,
      total,
      arrived,
      focused: BrowserWindow.getFocusedWindow() !== null,
      notified: getAttentionNotified(),
    });
    try {
      if (plan.badge !== null) app.setBadgeCount(plan.badge);
    } catch {
      /* no launcher API on this desktop */
    }
    const win = windows.primary();
    if (plan.overlay !== null && win) {
      win.setOverlayIcon(
        plan.overlay ? nativeImage.createFromBitmap(dotBitmap(16), { width: 16, height: 16 }) : null,
        plan.overlay ? `${total} waiting for your answer` : "",
      );
    }
    if (plan.flash && win) win.flashFrame(true);
    if (plan.bounce) app.dock?.bounce("informational");
    if (plan.notify && Notification.isSupported()) {
      setAttentionNotified(true);
      postNotification(ATTENTION_BODY, false, () => {
        const meta = sessionId ? index.get(sessionId) : undefined;
        if (meta) send("hv:show-session", { sessionId: meta.id, workspaceId: meta.workspaceId });
      });
    }
  };
  app.on("browser-window-focus", (_e, w) => w.flashFrame(false));
  const pendingChanged = (): void => {
    send("hv:pending-changed", pendingUi.counts(UTILITY));
    applyAttention(false);
  };
  const notePending = (r: { id: string; method?: string; title?: string; message?: string; options?: string[] }, sessionId: string): void => {
    if (r.method && pendingUi.note({ ...r, method: r.method, sessionId })) {
      send("hv:pending-changed", pendingUi.counts(UTILITY));
      applyAttention(sessionId !== UTILITY, sessionId);
    }
    if (!isSubagentPrompt(r.title)) promptShownAt.set(r.id, { at: Date.now(), sid: sessionId }); // §39: permission_answered.waitSec
  };
  const clearPending = (id: string): void => {
    if (pendingUi.clear(id)) pendingChanged();
  };
  /**
   * §35: what a freshly opened window has to catch up on.
   *
   * Re-stamped HERE rather than replayed as recorded: `promptWindowId` names
   * the window that was holding the session when the prompt was raised, and
   * the case this exists for is precisely that no such window exists any more.
   */
  ipcMain.handle("hv:pending-ui-requests", () => {
    // The COUNTS have the same gap the envelopes had, and a GUI pass found it:
    // `hv:pending-changed` is a push that only fires when something moves, so a
    // window that opens while a prompt is already waiting starts with an empty
    // badge. The replayed prompt reaches its queue, but nothing on screen says
    // to go and look at it — which for an unattended run is the whole point.
    pendingChanged();
    // The bypass banner's notifies ride along (docs round #2). Notifies, so nothing answers them.
    return [...pendingUi.list().map((r) => stampPrompt(r)), ...bypassNotices.list().map((r) => stampPrompt(r))];
  });
  /**
   * What each window currently shows, declared by its own renderer on every
   * layout change. Main never derives this from a tab id.
   */
  ipcMain.on("hv:window-holds", (e, h: { sessions: string[]; terminals: string[]; browsers: string[] }) => {
    const w = windows.bySender(e.sender);
    if (!w) return;
    windows.setHolds(w.id, {
      sessions: Array.isArray(h?.sessions) ? h.sessions : [],
      terminals: Array.isArray(h?.terminals) ? h.terminals : [],
      browsers: Array.isArray(h?.browsers) ? h.browsers : [],
    });
  });
  const clientFor = (owner: string | undefined): PiClient | null =>
    owner === UTILITY ? utility : owner ? (manager.get(owner) as PiClient | null) : null;

  // ── utility client (B3) ──────────────────────────────────────────
  // Auth/model bridge commands ride the RPC prompt channel (s0.2), so they
  // need a live Pi even before any workspace session exists. A $HOME session
  // outside the SessionManager (and outside the index) serves those ops.
  let utility: PiClient | null = null;
  let utilityStarting: Promise<PiClient> | null = null;

  /**
   * Round 11: last-known provider auth status, held in main so a successful
   * sign-in survives whatever the user is looking at. The result arrives as ONE
   * fire-and-forget `hv.auth` notify; before this it was only ever read by a
   * mounted ModelsView, so navigating away mid-browser-round-trip lost it.
   * Mirrors the MCP status map's shape (get + push).
   */
  let authState: Record<string, AuthProviderState> = {};
  /** Ask the bridge to re-report status; the answer lands as an hv.auth notify. */
  const requestAuthStatus = async (): Promise<void> => {
    const c = await ensureUtility();
    void c.send({ type: "prompt", message: "/hv-auth-status" }).catch(() => {});
  };

  const startUtility = async (): Promise<PiClient> => {
    utility?.stop();
    utility = null;
    // Sync Ollama models into the app-owned agent dir so local models are
    // selectable with zero config.
    await syncModelsJson(agentDir(), listCustomEndpoints()).catch(() => {});
    const c = new PiClient(resolvePiSpawn(os.homedir(), sessionDir(), piRuntimeDir(), spawnOpts()));
    c.on("ui-request", (r: { id: string; method?: string; title?: string; message?: string }) => {
      // Same hang as the session path (see uiFallback.ts), and this client has
      // no method filtering at all — a foreign blocking request would wedge the
      // auth/model bridge. No notice: there is no session to attach one to.
      if (isUnhandledBlockingUi(r)) {
        c.respondUi(r.id, UI_CANCEL_RESPONSE);
        void log.append({ type: "ui.unhandled", data: { method: r.method, title: r.title?.slice(0, 200), utility: true } });
        return;
      }
      uiOwners.set(r.id, UTILITY);
      notePending(r, UTILITY);
      send("hv:ui-request", stampPrompt({ ...r, sessionId: UTILITY }));
      // Auth landed/left → the model list changed (OAuth results only flow as
      // hv.auth ui-requests, so this is where main learns about them).
      try {
        const p = JSON.parse(r.message ?? "") as {
          kind?: string;
          stage?: string;
          providers?: Record<string, AuthProviderState>;
        };
        if (p?.kind !== "hv.auth") return;
        // Round 11: hold the status HERE. It used to live only in a mounted
        // ModelsView, so navigating away during the browser round-trip dropped
        // the one fire-and-forget success notify — permanently, since nothing
        // persisted it and only that page listened.
        if (p.stage === "status" && p.providers) {
          authState = p.providers;
          send("hv:auth-state-changed", authState);
          return;
        }
        if (p.stage === "success" && typeof (p as { provider?: unknown }).provider === "string") {
          track("provider_connected", { provider: modelParams((p as { provider: string }).provider, "").provider, method: "oauth", providerCount: providerCount() });
        }
        if (p.stage === "success" || p.stage === "logged_out") {
          // Tell the renderer straight away — but do NOT try to fill the default
          // model yet. See below.
          send("hv:providers-changed");
          // Pi's AuthStorage reads its file ONCE at process start, so the utility
          // must respawn or it keeps serving the pre-login credential set — the
          // api-key path already does this (hv:set-provider-key). Then re-ask for
          // status so the stored state (and every renderer) catches up.
          void (async () => {
            await restartUtility();
            await requestAuthStatus();
            // ORDER IS THE BUG THIS FIXES. ensureDefaultModel used to run inside
            // the providersChanged() above, i.e. BEFORE the respawn — so it asked
            // the pre-login client for models, got the pre-login set (nothing),
            // set no default, and was never asked again. A fresh OAuth sign-in
            // then finished onboarding and the session it opened for you died on
            // "No model configured". Asking after the respawn is the whole fix.
            await ensureDefaultModel();
            send("hv:providers-changed");
          })().catch(() => {});
        }
      } catch {
        /* not JSON — not an hv.auth notify */
      }
    });
    c.on("exit", () => {
      if (utility === c) utility = null; // crashed — next auth/model op respawns it
    });
    await c.start();
    utility = c;
    return c;
  };
  const ensureUtility = async (): Promise<PiClient> => {
    if (utility) return utility;
    // Guard against concurrent first calls (settings fires status+models together).
    utilityStarting ??= startUtility().finally(() => { utilityStarting = null; });
    return utilityStarting;
  };
  /** Respawn so key changes (they ride spawn env) take effect for auth/model ops. */
  const restartUtility = async (): Promise<void> => {
    if (utility) await startUtility();
  };

  // First user message per session, kept until the model title lands.
  const firstPrompt = new Map<string, string>();

  const sessionsChanged = (): void => send("hv:sessions-changed", index.list());

  // V2.A: single "model config changed" broadcast — fired on BYOK key add/
  // remove, OAuth login/logout (main sees every utility hv.auth notify), and
  // default/workspace-model edits. The chat bar refetches its model list and
  // resolution tiers on it, so the chip and menu are never stale.
  const providersChanged = (): void => {
    void ensureDefaultModel();
    send("hv:providers-changed");
  };

  /**
   * §22 round 19 — a configured provider with no default model is a dead end,
   * and it was the FIRST RUN dead end.
   *
   * Measured on a fresh profile: two provider keys, 348 models offered, and
   * `defaultModel: null`, so the very first session died on §16 finding 7's
   * refusal — "No model configured — add a provider in Settings → Models" —
   * which points the user back at the page they just finished. Saving a key has
   * never set a default, and `ModelsView` HIDES its Default-model section while
   * `firstRun` is true, so the first-run path could not set one at all.
   *
   * This does NOT reverse finding 7. That decision killed a HARDCODED spawn-time
   * fallback which silently pinned a session to a provider the user might never
   * have configured. This picks from the models the user's OWN configured
   * providers list, at the moment they configure one, writes it where the Models
   * page shows and edits it, and leaves the spawn-time refusal untouched — a
   * default that is stale or removed still refuses.
   *
   * Only ever fills a NULL default, so it cannot fight the user's choice, and
   * the guard is also what stops it looping through providersChanged().
   */
  const ensureDefaultModel = async (): Promise<void> => {
    if (getDefaultModel()) return;
    try {
      const c = await ensureUtility();
      const res = await c.send({ type: "get_available_models" });
      const models = (res.data as { models?: { provider: string; id: string }[] })?.models ?? [];
      // Pi's own registry order, first entry from a provider that is actually
      // configured. No curated shortlist — §16's generated catalog exists to
      // kill exactly that, and the Models page's searchable picker is one click
      // away for anyone who wants a different one.
      const first = models[0];
      if (!first) return;
      setDefaultModel({ provider: first.provider, modelId: first.id });
      await utility?.send({ type: "set_model", provider: first.provider, modelId: first.id }).catch(() => {});
      send("hv:providers-changed");
    } catch {
      /* no utility, no models, no default — the spawn refusal still explains it */
    }
  };

  // ── MCP status model ─────────────────────────────────────────────────────
  // §13 (2026-10-05): main is no longer an MCP client. It ASKS Pi: `pi mcp list --json |
  // login | logout` for global servers (mcpPi.ts), and a short-lived Pi in the workspace for
  // .mcp.json servers, which only the bridge registers (mcpWorkspaceProbe.ts). No keychain
  // anywhere, so nothing here can raise an OS credential dialog.
  type McpState = "connected" | "needs-auth" | "failed" | "checking" | "overridden";
  interface McpServerStatus {
    name: string;
    scope: "global" | "workspace";
    workspaceId: string | null;
    state: McpState;
    toolCount: number;
    tools?: { name: string; description?: string }[];
    error?: string;
    lastChecked: number;
  }
  const mcpStatusMap = new Map<string, McpServerStatus>();
  const mcpStatusChanged = (): void =>
    send("hv:mcp-status-changed", Array.from(mcpStatusMap.values()));
  const piCli = (): PiCliOpts => ({ runtimeDir: piRuntimeDir(), agentDir: agentDir(), env: providerEnv() });
  const putStatus = (scope: "global" | "workspace", workspaceId: string | null, name: string, s: Pick<McpServerStatus, "state" | "toolCount" | "tools" | "error">): void => {
    mcpStatusMap.set(statusKey(scope, workspaceId, name), { name, scope, workspaceId, ...s, lastChecked: Date.now() });
  };
  /** A registered workspace, or a throw — the same trust boundary every fs writer here uses. */
  const knownWorkspace = (workspaceId: string): string => {
    const ws = path.resolve(workspaceId);
    if (!workspaces.list().some((w) => path.resolve(w) === ws)) throw new Error("Unknown workspace");
    return ws;
  };
  /** The Pi a workspace probe runs: the chat spawn's own args (mcp on), model-less. */
  const workspaceSpec = (workspaceId: string) => {
    const ws = knownWorkspace(workspaceId);
    return resolvePiSpawn(ws, sessionDir(), piRuntimeDir(), { ...spawnOpts(ws), mcp: true });
  };

  const refreshGlobal = async (): Promise<void> => {
    const servers = readMcpFile(path.join(agentDir(), "mcp.json")).mcpServers;
    for (const [k, v] of mcpStatusMap) if (v.scope === "global" && !(v.name in servers)) mcpStatusMap.delete(k);
    const on = Object.entries(servers).filter(([, c]) => !isMcpServerOff(c)).map(([n]) => n);
    for (const [n, c] of Object.entries(servers)) if (isMcpServerOff(c)) mcpStatusMap.delete(statusKey("global", null, n));
    for (const n of on) putStatus("global", null, n, { state: "checking", toolCount: 0 });
    mcpStatusChanged();
    if (!on.length) return;
    let list: Awaited<ReturnType<typeof piMcpList>>;
    try {
      list = await piMcpList(piCli());
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      for (const n of on) putStatus("global", null, n, { state: "failed", toolCount: 0, error });
      mcpStatusChanged();
      return;
    }
    for (const n of on) {
      const row = list.servers.find((s) => s.name === n);
      const st = row ? statusFromList(row) : null;
      if (st) putStatus("global", null, n, st);
      // Pi skipped it as invalid (SSE, a stray adapter key…): keep the row, with Pi's reason.
      else if (!row) putStatus("global", null, n, { state: "failed", toolCount: 0, error: configErrorFor(n, list.errors) ?? "Pi did not report this server" });
      else mcpStatusMap.delete(statusKey("global", null, n));
    }
    mcpStatusChanged();
  };

  const refreshWorkspace = async (workspaceId: string): Promise<void> => {
    const servers = readMcpFile(path.join(knownWorkspace(workspaceId), ".mcp.json")).mcpServers;
    const on = Object.entries(servers).filter(([, c]) => !isMcpServerOff(c)).map(([n]) => n);
    for (const [k, v] of mcpStatusMap) {
      if (v.scope === "workspace" && v.workspaceId === workspaceId && !on.includes(v.name)) mcpStatusMap.delete(k);
    }
    for (const n of on) putStatus("workspace", workspaceId, n, { state: "checking", toolCount: 0 });
    mcpStatusChanged();
    if (!on.length) return;
    try {
      for (const r of await probeMcpWorkspace(workspaceSpec(workspaceId), on)) {
        if (r.state === "off") mcpStatusMap.delete(statusKey("workspace", workspaceId, r.name));
        else putStatus("workspace", workspaceId, r.name, { state: r.state, toolCount: r.toolCount, tools: r.tools, error: r.error });
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      for (const n of on) putStatus("workspace", workspaceId, n, { state: "failed", toolCount: 0, error });
    }
    mcpStatusChanged();
  };

  // Coalesced per tier: every refresh starts servers, so overlapping ones must not stack.
  const refreshOnce = coalescer();
  const refreshTier = (scope: "global" | "workspace", workspaceId: string | null): Promise<void> =>
    scope === "global"
      ? refreshOnce("global", refreshGlobal)
      : refreshOnce(`ws:${workspaceId ?? ""}`, () => refreshWorkspace(workspaceId ?? ""));

  // Boot: global servers only. Every workspace probe is a Pi that starts ALL servers (Pi has
  // no lazy start), so workspace rows refresh when the MCP page opens — the precedent is the
  // §13 2026-08-14 remote sweep on page mount.
  void refreshTier("global", null)
    .then(() => {
      const byState: Record<string, number> = {};
      for (const st of mcpStatusMap.values()) byState[st.state] = (byState[st.state] ?? 0) + 1;
      void log.append({ type: "mcp.startup_check", data: { total: mcpStatusMap.size, byState, tier: "global" } });
    })
    .catch((e) => console.warn("[hv] mcp startup check failed:", e));

  // Called by the MCP page on mount: global servers, plus the ONE workspace on screen (each
  // workspace probe is a Pi that starts every server — never all workspaces at once).
  ipcMain.handle("hv:mcp-refresh", async (_e, workspaceId?: string | null) => {
    await refreshTier("global", null).catch((e) => console.warn("[hv] mcp refresh failed:", e));
    if (workspaceId && Object.keys(readMcpFile(path.join(knownWorkspace(workspaceId), ".mcp.json")).mcpServers).length > 0) {
      await refreshTier("workspace", workspaceId).catch((e) => console.warn("[hv] mcp workspace refresh failed:", e));
    }
    return Array.from(mcpStatusMap.values());
  });

  // ── Sign-in: one at a time; a second request cancels the first ───────────
  let signin: { cancel(): void } | null = null;
  const runSignin = async (scope: "global" | "workspace", workspaceId: string | null, name: string): Promise<{ ok: boolean; message: string }> => {
    signin?.cancel();
    const s = scope === "global" ? piMcpLogin(piCli(), name) : signInWorkspace(workspaceSpec(workspaceId ?? ""), name);
    signin = s;
    void s.url.then((url) => { if (url) send("hv:mcp-signin", { name, scope, workspaceId, url }); });
    const r = await s.done;
    if (signin === s) signin = null;
    void log.append({ type: "mcp.auth", workspaceId: workspaceId ?? undefined, data: { name, action: r.ok ? "authenticated" : "auth-failed" } });
    return r;
  };
  ipcMain.handle("hv:mcp-signin-cancel", () => { signin?.cancel(); });

  /**
   * Connect one server: ask Pi; sign in only when Pi says it needs it (a key-based or stdio
   * server has nothing to sign in to — `pi mcp login` would refuse it). Returns the row's
   * final status.
   */
  const connectServer = async (scope: "global" | "workspace", workspaceId: string | null, name: string): Promise<{ status?: McpServerStatus; signedIn: boolean; error?: string }> => {
    await refreshTier(scope, workspaceId);
    const key = statusKey(scope, workspaceId, name);
    if (mcpStatusMap.get(key)?.state !== "needs-auth") return { status: mcpStatusMap.get(key), signedIn: false };
    const r = await runSignin(scope, workspaceId, name);
    if (!r.ok) {
      putStatus(scope, workspaceId, name, { state: "needs-auth", toolCount: 0, error: r.message });
      mcpStatusChanged();
      return { status: mcpStatusMap.get(key), signedIn: false, error: r.message };
    }
    await refreshTier(scope, workspaceId);
    return { status: mcpStatusMap.get(key), signedIn: true };
  };

  const maybeTitle = (sessionId: string): void => {
    const meta = index.get(sessionId);
    const msg = firstPrompt.get(sessionId);
    if (!meta || meta.titleSource !== "fallback" || !msg) return;
    firstPrompt.delete(sessionId);
    // §19 (2026-08-30): off means no call at all. The truncated-first-message
    // fallback title stays, which is exactly what someone who switched this off
    // asked for — this is the one of the three that fires unasked.
    const task = getAssistantTasks().title;
    if (!task.enabled) return;
    // Fire-and-forget — never blocks the chat; fallback title stays on failure.
    void generateTitle(piRuntimeDir(), meta.workspaceId, msg, {
      // §19 (2026-08-30): session → workspace → global, identically to a chat
      // spawn. This was `resolveSpawnModel()` with NO arguments, so a workspace
      // model override was honoured for a commit message and ignored for the
      // title of the session it belonged to — with both ids already in hand on
      // the lines above. §16 still holds: the resolution is the guarded one, so
      // a removed endpoint's ref never reaches a one-shot Pi call either.
      model: task.model ?? resolveSpawnModel(meta.workspaceId, sessionId),
      append: task.append,
      // BYOK keys via env; OAuth creds live in auth.json under the agent dir.
      env: { ...providerEnv(), PI_CODING_AGENT_DIR: agentDir() },
      onDone: oneShot("title", meta.workspaceId, sessionId),
    }).then((title) => {
      const cur = index.get(sessionId);
      if (title && cur && cur.titleSource === "fallback") {
        index.update(sessionId, { title, titleSource: "model" });
        sessionsChanged();
      }
    });
  };

  const captureSessionFile = async (sessionId: string, client: PiClient): Promise<void> => {
    try {
      const state = (await client.send({ type: "get_state" })).data as { sessionFile?: string } | undefined;
      if (state?.sessionFile) index.update(sessionId, { piSessionFile: state.sessionFile });
    } catch {
      /* crashed before answering — piSessionFile stays unset */
    }
  };

  const attach = (sessionId: string, client: PiClient): void => {
    const meta = index.get(sessionId);
    client.on("event", (e: Record<string, unknown>) => {
      activity.event(sessionId, e); // W1.3: busy/subagent state + last-activity
      try {
        // §39: counts only — never an argument, a path or a message leaves here.
        turns.onEvent(sessionId, e as { type: string; toolName?: string; args?: unknown });
        if (e.type === "tool_execution_start" && typeof e.toolName === "string") {
          const f = featureOfTool(e.toolName);
          if (f) trackFeature(sessionId, f, "agent");
        } else if (e.type === "message_end") {
          const m = (e as { message?: { role?: string; stopReason?: string; errorMessage?: string; provider?: string; model?: string } }).message;
          if (m?.role === "assistant") lastStop.set(sessionId, m);
        } else if (e.type === "auto_retry_start") {
          lastStop.delete(sessionId);
        } else if (e.type === "agent_end") {
          const how = turnEndFor(e, lastStop.get(sessionId));
          if (how) endTurn(sessionId, how);
        }
      } catch {
        /* analytics never costs the stream its forward */
      }
      // §9 rewind: stamp the pending "pre" snapshot with the turn's FIRST
      // toolCallId (the only id durable across a reload), and record what the
      // agent left behind at agent_end — that record is the stale-check's
      // reference. Best-effort and queued on the snapshot worker, which keeps
      // them in this order: snapshotting must never disturb the stream.
      const snapWsId = index.get(sessionId)?.workspaceId;
      if (snapWsId) {
        try {
          if (e.type === "tool_execution_start" && typeof e.toolCallId === "string") {
            void snapshotHost.stamp(snapshotDir(), sessionId, e.toolCallId).catch(() => {});
          } else if (e.type === "agent_end" && fileRewindOn(snapWsId)) {
            void snapshotHost.capture(
              { root: snapshotDir(), sessionId, roots: roots(), workspaceId: snapWsId, kind: "post", now: new Date().toISOString() },
              SNAPSHOT_BUDGET_MS.post,
            ).catch(() => {});
          }
        } catch {
          /* never disturb the event stream */
        }
      }
      // The ONLY event carrying a delegation's `agent`: args ride
      // tool_execution_start and nothing later repeats them. Captured outside the
      // snapshot try/catch above so a snapshot failure cannot lose the name.
      if (e.type === "tool_execution_start" && isDelegationTool((e as { toolName?: string }).toolName)) {
        const id = typeof e.toolCallId === "string" ? e.toolCallId : undefined;
        const agent = delegationAgent((e as { args?: unknown }).args);
        if (id && agent) delegatedAgentByCall.set(id, agent);
      }
      send("hv:pi-event", { ...e, sessionId });
      // ── An async delegation announces itself HERE, not on a lifecycle notify ──
      // pi-subagents 0.50 runs every top-level delegation as a workflow, and that
      // path emits `subagent:async-complete` but never `subagent:async-started`
      // (measured — docs/validation/d1.md §pi-subagents 0.50). 0.55 unwrapped
      // single-child launches, so at 0.58 that notify fires again; announcing from
      // the tool result still wins because it needs no notify at all. THREE things used to
      // hang off that dead notify and all failed silently:
      //   1. activity.asyncStarted — without it `isIdle` is true while a delegation
      //      runs, so hibernation or an MCP live-reload could manager.stop() the
      //      session mid-run. That is a correctness bug, not a cosmetic one.
      //   2. the status poller — the card had no `currentTool`/turn/tool counts, so
      //      a three-minute run showed "working · 3m21s" and looked frozen.
      //   3. the audit record.
      // The dispatch RESULT carries both ids we need (`asyncId` === the runId the
      // completion notify uses, and `asyncDir` to tail), so it is the reliable
      // trigger — and it needs no cooperation from upstream. `complete` still ends
      // all three symmetrically.
      if (e.type === "tool_execution_end" && isDelegationTool((e as { toolName?: string }).toolName)) {
        const d = (e as { result?: { details?: Record<string, unknown> } }).result?.details;
        const runId = delegationRunId(d);
        // Guard the (theoretical) race where a very fast child completes before its
        // own dispatch event is processed: `complete` has then already run, and
        // starting a poller here would leak a 500 ms timer nothing stops.
        // Carry the agent name from the START event across to the run id.
        const callId = typeof e.toolCallId === "string" ? e.toolCallId : undefined;
        const agent = callId ? delegatedAgentByCall.get(callId) : undefined;
        if (runId && agent) delegatedAgentByRun.set(runId, agent);
        if (callId) delegatedAgentByCall.delete(callId);
        // The busy marker only for a run still going (a FOREGROUND delegation has already
        // completed by now) — but the row is written either way: its toolCallId is how a
        // reopened session attaches the run's spend to its card, foreground runs included.
        if (runId && !finishedAsyncRuns.has(runId)) activity.asyncStarted(sessionId, runId);
        if (runId) {
          void log.append({
            type: "subagent.async_started",
            sessionId,
            workspaceId: meta?.workspaceId,
            // `toolCallId` is what lets a REOPENED session attach a run's spend
            // to the right card: a restored transcript has tool cards keyed by
            // call id and no memory of run ids. The child's session-file paths
            // are NOT stored — they are resolved from the run id (store.ts
            // childSessionFiles), so there is one mechanism, not two.
            data: { runId, agent, ...(callId ? { toolCallId: callId } : {}) },
          });
        }
      }
      // The compaction session-file entry carries no reason — only this event
      // does. Log it so a restored boundary bubble can say WHY the history is
      // gone: Pi's auto-compaction is ON by default (settings default
      // `compaction.enabled ?? true`, and we never call set_auto_compaction), so
      // "you didn't ask for this one" is the honest label. `firstKeptEntryId` is
      // the join key back to the file entry (history.ts compactionReason). Also
      // closes the §11 promise that the audit log records context compactions.
      if (e.type === "compaction_end") {
        const c = e as { reason?: string; result?: { firstKeptEntryId?: string; tokensBefore?: number } };
        void log.append({
          type: "context.compact",
          sessionId,
          workspaceId: meta?.workspaceId,
          data: {
            reason: c.reason ?? "unknown",
            firstKeptEntryId: c.result?.firstKeptEntryId ?? null,
            tokensBefore: c.result?.tokensBefore ?? null,
          },
        });
      }
      if (e.type === "agent_end") {
        // §35: a scheduled run's turn ending IS the run ending. The cost comes
        // from the same ledger as the cost bubble; unknown stays unknown.
        if (index.get(sessionId)?.scheduleId) {
          const started = turnStartedAt.get(sessionId);
          scheduler.onAgentEnd(sessionId, started ? Date.now() - started : 0, runCost(sessionId));
        }
        maybeTitle(sessionId);
        if (meta && !index.get(sessionId)?.piSessionFile) void captureSessionFile(sessionId, client);
        drainPendingReload(sessionId); // apply a deferred MCP reload now the turn is done
        // §29: the third refresh seam, and the one that pays for suppressing the
        // other two. Forced: the session is still marked busy at this instant,
        // so a gated push would drop exactly the refresh the user is waiting for.
        if (meta) pushGitChanged(meta.workspaceId, { force: true });
        // §14: the fs watcher only runs while a file tree or tab is open — without this, a skill
        // written with skill-creator stays needs-review and never spawns.
        if (meta) autoApproveCreatedSkills(meta.workspaceId);
      }
    });
    client.on("ui-request", (r: { id: string; method?: string; title?: string; message?: string }) => {
      // B4 audit channel: hv.audit notifies are fire-and-forget (never respond)
      // and land in the EventLog, not the renderer.
      const audit = parseAuditNotify(r);
      if (audit) {
        if (audit.decision === "allow-session" && typeof audit.tool === "string") sessionGrants.record(sessionId, audit.tool);
        void log.append({ type: "permission.decision", sessionId, workspaceId: meta?.workspaceId, data: audit });
        return;
      }
      // §32: an aborted turn. Fire-and-forget, never forwarded: abort the HTTP
      // call so a dropped crawl stops holding one of the service's two slots.
      const webCancel = parseWebCancel(r);
      if (webCancel) {
        webInflight.get(webCancel.toolCallId)?.abort();
        return;
      }
      // §14: skill invocation — audit it and forward to the renderer (invocation
      // card). Raw-read fallbacks are flagged heuristic (detected:true).
      const skill = parseSkillNotify(r);
      if (skill) {
        void log.append({ type: "skill.invoked", sessionId, workspaceId: meta?.workspaceId, data: skill });
        send("hv:ui-request", stampPrompt({ ...r, sessionId }));
        return;
      }
      // §24: a prompt template expanded. Log {typed, sha256(expanded)} — the
      // expansion itself is already in the session file, and the hash is what
      // re-pairs the card after a reload (restore.ts pairPromptTemplateItems). Forward
      // the envelope too, so the live transcript can draw the card now.
      const command = parsePromptTemplateNotify(r);
      if (command) {
        // §24: the bridge reports MAIN's outgoing text, which is not what the
        // user typed — @mentions have been rewritten to paths by then. Recover
        // the original so the card is titled with the keystrokes, live and after
        // a reload alike (they must not disagree; that is the whole point).
        const typed = typedByOutgoing.get(command.typed) ?? command.typed;
        typedByOutgoing.delete(command.typed);
        void log.append({
          type: "prompt-template.invoked",
          sessionId,
          workspaceId: meta?.workspaceId,
          data: { sessionId, typed, expandedHash: expandedHash(command.expanded) },
        });
        send("hv:ui-request", stampPrompt({ ...r, message: promptTemplateNotifyMessage(command, typed), sessionId }));
        return;
      }
      // Async subagents: lifecycle relays drive activity gating (a live async run
      // keeps the session non-idle so a respawn can't kill it), status polling,
      // and the audit log. The envelope still forwards to the renderer below.
      const sub = parseSubagentNotify(r);
      if (sub) {
        if (sub.stage === "started" && sub.runId) {
          // Belt-and-braces for the paths that DO still emit a start event (nested
          // and single runs). The dispatch-result branch above is what fires for a
          // top-level delegation at 0.50; `subagentPollers` dedupes the poller and
          // `asyncStarted` is set-based, so the only thing worth guarding is the
          // audit line, which must not be written twice for one run.
          if (sub.agent && !delegatedAgentByRun.has(sub.runId)) delegatedAgentByRun.set(sub.runId, sub.agent);
          activity.asyncStarted(sessionId, sub.runId);
          // No audit row here: tintinweb's `started` arrives BEFORE the tool result (the bus fires
          // during spawn), and the tool-result branch above logs the same run WITH its toolCallId —
          // the id a reopened session joins spend on.
        } else if (sub.stage === "session" && sub.runId && typeof sub.sessionFile === "string") {
          startTwPoll(sessionId, sub.runId, sub.sessionFile);
        } else if (sub.stage === "workflow-progress" && sub.runId && Array.isArray(sub.entries)) {
          // §12 (2026-09-26): a workflow's children, folded onto the run card's child list.
          let acc = workflowProgress.get(sub.runId);
          if (!acc) workflowProgress.set(sub.runId, (acc = new Map()));
          send("hv:subagent-status", { sessionId, runId: sub.runId, status: foldWorkflowProgress(acc, sub.entries) });
        } else if (sub.stage === "complete" && sub.runId) {
          workflowProgress.delete(sub.runId);
          finishedAsyncRuns.add(sub.runId);
          activity.asyncEnded(sessionId, sub.runId);
          stopSubagentPoll(sub.runId);
          drainPendingReload(sessionId); // a deferred reload can now proceed
          // `children` is what a REOPENED session reads to show what this
          // delegation cost. It has to be persisted rather than re-derived: the
          // child's directory is named after the run's INNER id, which appears
          // only in the run's status.json — and that lives in a tmpdir.
          void log.append({
            type: "subagent.async_complete",
            sessionId,
            workspaceId: meta?.workspaceId,
            data: {
              runId: sub.runId,
              status: sub.status,
              ...(childSessionsByRun.has(sub.runId) ? { children: childSessionsByRun.get(sub.runId) } : {}),
            },
          });
          // §15 round 21: the agents-md-maker's draft is written HERE, not by a
          // dialog. Delegations are async by default, so `tool_execution_end`
          // carries a dispatch receipt with no results at all — the renderer's
          // listener never matched, and from chat there was no listener. This is
          // the one moment main holds both halves: which agent the run was, and
          // where its child wrote. Done BEFORE the delete below, because that
          // map is the only record of the child's session file.
          const finishedAgent = sub.agent ?? delegatedAgentByRun.get(sub.runId);
          if (finishedAgent === "agents-md-maker" && sub.status === "success" && meta?.workspaceId) {
            const ws = meta.workspaceId;
            // The child's OWN session file, untruncated — the notify's summary
            // is capped at 500 chars in the bridge and would cut a draft
            // mid-string, which is the failure this replaces.
            const files = (childSessionsByRun.get(sub.runId) ?? [])
              .map((k) => parseAgentsMdOutput(finalTextFromSessionFile(readSessionFile(sessionDir(), k.sessionFile))))
              .find((f) => f !== null);
            if (files) {
              try {
                const written = writeAgentsMdFiles(roots(), ws, files);
                void log.append({ type: "agents_md.written", workspaceId: ws, data: { files: written, runId: sub.runId } });
                send("hv:agents-md-written", { workspaceId: ws, files: written });
              } catch (e) {
                // A confinement refusal or an unwritable path must be a ROW, not
                // a silent nothing — the panel is waiting for this event.
                void log.append({
                  type: "agents_md.write_failed",
                  workspaceId: ws,
                  data: { runId: sub.runId, error: String(e) },
                });
              }
            }
          }
          childSessionsByRun.delete(sub.runId);
          delegatedAgentByRun.delete(sub.runId);
        } else if (sub.stage === "active") {
          const runs = sub.runs ?? [];
          activity.asyncSet(sessionId, runs.map((x) => x.runId));
          // After a respawn nothing runs (children die with their Pi process): stop this
          // session's pollers for runs that are gone, leave other sessions' be.
          const live = new Set(runs.map((x) => x.runId));
          for (const [runId, p] of subagentPollers) if (p.sessionId === sessionId && !live.has(runId)) stopSubagentPoll(runId);
        } else if (sub.stage === "interrupt-sent" && sub.runId) {
          void log.append({ type: "subagent.interrupt", sessionId, workspaceId: meta?.workspaceId, data: { runId: sub.runId } });
        }
        send("hv:ui-request", stampPrompt({ ...r, sessionId }));
        return;
      }
      // §26 part 2: the blocking terminal inputs. Main ALWAYS respondUi — a
      // failure is a JSON {ok:false,reason}, never a dropped response, or the
      // bridge waits on ctx.ui.input forever and the turn hangs.
      const term = parseTerminalReq(r as { method?: string; title?: string });
      if (term) {
        void (async () => {
          const rid = r.id;
          const reply = (v: unknown): void => client.respondUi(rid, { value: JSON.stringify(v) });
          // The card is a transcript item, so it rides the same ui-request
          // channel the delegation card does. A notify carries its payload in
          // `message` (a blocking input uses `title`) — the renderer's parsers
          // all read `message`, so this must too.
          const notify = (payload: Record<string, unknown>): void =>
            send("hv:ui-request", stampPrompt({
              id: `hv-term-${Date.now()}`,
              method: "notify",
              message: JSON.stringify({ kind: "hv.terminal", ...payload }),
              sessionId,
            }));
          try {
            const wsId = meta?.workspaceId;
            if (!wsId) throw new Error("No workspace for this session");
            if (term.kind === "run") {
              const res = await agentTerminals.run(
                sessionId, wsId, wsId, getTerminalSettings(), term.command, term.terminalId,
              );
              if (res.ok) {
                // §26: every terminal_run is audited WITH its command — the one
                // thing `npm run dev &> /tmp/log &` gives you nothing of.
                void log.append({
                  type: "terminal.run",
                  sessionId,
                  workspaceId: wsId,
                  data: { terminalId: res.terminalId, command: term.command },
                });
                notify({
                  stage: "started",
                  terminalId: res.terminalId,
                  title: res.title,
                  command: term.command,
                  intent: term.intent,
                  // A1: echoed straight back. This notify is sent BEFORE the
                  // tool result, so the renderer holds the join before the card
                  // it belongs to has even settled.
                  toolCallId: term.toolCallId,
                  workspaceId: wsId,
                });
              }
              reply(res);
            } else if (term.kind === "read") {
              if (term.waitMs && term.waitMs > 0) {
                await settleQuiet(term.terminalId, Math.min(term.waitMs, 15_000));
              }
              reply(agentTerminals.read(sessionId, term.terminalId, term.lines));
            } else {
              const res = agentTerminals.kill(sessionId, term.terminalId);
              if (res.ok) {
                void log.append({
                  type: "terminal.kill",
                  sessionId,
                  workspaceId: wsId,
                  data: { terminalId: term.terminalId },
                });
                notify({ stage: "killed", terminalId: term.terminalId });
              }
              reply(res);
            }
          } catch (e) {
            reply({ ok: false, reason: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      // §28: the blocking browser inputs. Same contract as the terminal block
      // above — main ALWAYS respondUi, an error is a JSON {ok:false,reason},
      // never a dropped response.
      const br = parseBrowserReq(r as { method?: string; title?: string });
      if (br) {
        void (async () => {
          const rid = r.id;
          // §28: main ALWAYS answers, and "always" has to survive an operation
          // that never settles — not just one that throws.
          //
          // Measured, from a wedged session: `executeJavaScript` on a pane that
          // is DESTROYED mid-call never resolves and never rejects, so the reply
          // was never sent, the bridge sat on ctx.ui.input forever, the tool card
          // stayed RUNNING, and every later prompt queued behind a turn that
          // could not end. A try/catch cannot see that; only a deadline can.
          //
          // `answered` makes the reply idempotent so the deadline and the real
          // result can race harmlessly.
          let answered = false;
          const reply = (v: unknown): void => {
            if (answered) return;
            answered = true;
            client.respondUi(rid, { value: JSON.stringify(v) });
          };
          const deadline = setTimeout(() => {
            reply({
              ok: false,
              reason:
                "That browser action never finished — the page or the browser pane probably went away. " +
                "Open it again with browser_open before retrying.",
            });
          }, BROWSER_OP_TIMEOUT_MS);
          const notify = (payload: Record<string, unknown>): void =>
            send("hv:ui-request", stampPrompt({
              id: `hv-browser-${Date.now()}`,
              method: "notify",
              // A notify's payload rides `message` (a blocking input uses
              // `title`). Every renderer parser reads `message`, so this must.
              message: JSON.stringify({ kind: "hv.browser", ...payload }),
              sessionId,
            }));
          try {
            const wsId = meta?.workspaceId;
            if (!wsId) throw new Error("No workspace for this session");
            if (br.kind === "open") {
              const res = agentBrowsers.open(sessionId, wsId, br.url);
              if (res.ok) {
                void log.append({
                  type: "browser.open",
                  sessionId,
                  workspaceId: wsId,
                  data: { browserId: res.browserId, url: br.url, reused: res.reused },
                });
                notify({ stage: "opened", browserId: res.browserId, url: br.url, intent: br.intent, workspaceId: wsId });
                reply({ ok: true, browserId: res.browserId, text: `The browser is open at ${br.url}. Use browser_get_text to read it.` });
              } else {
                reply(res);
              }
              return;
            }
            // Everything else acts on the pane this session already owns.
            const owned = agentBrowsers.require(sessionId);
            if (!owned.ok) return reply(owned);
            const bid = owned.browserId;
            switch (br.kind) {
              case "navigate": {
                browsers.navigate(bid, br.url, "agent");
                void log.append({ type: "browser.nav", sessionId, workspaceId: wsId, data: { browserId: bid, url: br.url, origin: "agent" } });
                notify({ stage: "navigated", browserId: bid, url: br.url, intent: br.intent, workspaceId: wsId });
                reply({ ok: true, text: `Navigating to ${br.url}. Read it with browser_get_text once it settles.` });
                return;
              }
              case "screenshot": {
                const png = await browsers.screenshot(bid);
                if (!png) return reply({ ok: false, reason: "The page could not be captured." });
                const b64 = png.toString("base64");
                // Deliberately NO image on this notify. §28's "the user always
                // sees it" means IN THE PANE — the live page is on screen right
                // beside the transcript — so shipping a multi-megabyte data URL
                // to a renderer that has the real thing already would be pure
                // waste. The card's label carries the action.
                notify({ stage: "screenshot", browserId: bid, intent: br.intent });
                // §28: the IMAGE reaches the model only when the model can read
                // one. The user always sees it either way (the notify above) —
                // which is why a non-vision session still gets a useful result
                // instead of a refusal.
                const canSee = await sessionCanSeeImages(wsId, sessionId);
                reply(
                  canSee
                    ? { ok: true, imageBase64: b64, text: "Screenshot captured and shown to the user." }
                    : { ok: true, text: "Screenshot captured and shown to the user. This session's model cannot read images — call browser_get_text to find out what is on the page." },
                );
                return;
              }
              case "get-text": {
                const text = await browsers.getText(bid);
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "read-console": {
                const text = browsers.readConsole(bid, br.lines);
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "read-network": {
                const text = browsers.readNetwork(bid, br.limit);
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "click": {
                const text = await browsers.click(bid, br.selector);
                notify({ stage: "acted", browserId: bid, action: "click", detail: br.selector, intent: br.intent });
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "type": {
                const text = await browsers.type(bid, br.selector, br.text);
                notify({ stage: "acted", browserId: bid, action: "type", detail: br.selector, intent: br.intent });
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "evaluate": {
                const text = await browsers.evaluate(bid, br.code);
                void log.append({ type: "browser.evaluate", sessionId, workspaceId: wsId, data: { browserId: bid, code: br.code.slice(0, 500) } });
                notify({ stage: "acted", browserId: bid, action: "evaluate", detail: br.code.slice(0, 200), intent: br.intent });
                reply(text === null ? { ok: false, reason: "That browser is gone." } : { ok: true, text, untrusted: true });
                return;
              }
              case "close": {
                browsers.destroy(bid);
                agentBrowsers.forgetBrowser(bid);
                send("hv:browser-closed", { id: bid });
                notify({ stage: "closed", browserId: bid });
                reply({ ok: true, text: "The browser pane is closed." });
                return;
              }
            }
          } catch (e) {
            reply({ ok: false, reason: e instanceof Error ? e.message : String(e) });
          } finally {
            // Reached on every path that returns; a body that hangs forever never
            // gets here, which is exactly when the deadline above must fire.
            clearTimeout(deadline);
          }
        })();
        return;
      }
      // §32: the blocking web-tool inputs. Main calls the web service, applies
      // the caps, formats what the model reads, logs one web.call row, and
      // ALWAYS answers — the browser block's idiom above, for the same reason:
      // a bridge left waiting on ctx.ui.input hangs the turn with no way out.
      const wr = parseWebReq(r as { method?: string; title?: string });
      if (wr) {
        void (async () => {
          const rid = r.id;
          const t0 = Date.now();
          const wsId = meta?.workspaceId;
          const resolved = resolveWebServiceForCall();
          // §32 amendment: a custom service with a bad URL refuses the call —
          // it is never quietly routed to the default box. §39: so does the
          // default box while remote config has it paused.
          if ("error" in resolved) {
            client.respondUi(rid, { value: JSON.stringify({ ok: false, reason: resolved.error }) });
            void log.append({
              type: "web.call",
              sessionId,
              workspaceId: wsId,
              data: { tool: `web_${wr.kind}`, ms: 0, ok: false, service: resolved.service, code: resolved.code },
            });
            return;
          }
          const svc = resolved;
          const o = { baseUrl: svc.baseUrl, ...(svc.key ? { key: svc.key } : {}) };
          const ac = new AbortController();
          if (wr.toolCallId) webInflight.set(wr.toolCallId, ac);
          let answered = false;
          const finish = (v: Record<string, unknown>, logData: Record<string, unknown>): void => {
            if (answered) return;
            answered = true;
            clearTimeout(deadline);
            if (wr.toolCallId) webInflight.delete(wr.toolCallId);
            client.respondUi(rid, { value: JSON.stringify(v) });
            // §19: telemetry without content — never the page text, never the
            // query itself, just its length.
            void log.append({
              type: "web.call",
              sessionId,
              workspaceId: wsId,
              data: { tool: `web_${wr.kind}`, ms: Date.now() - t0, ok: v.ok === true, service: svc.service, ...logData },
            });
          };
          // A crawl gets the longer budget; +5 s so the client's own deadline
          // fires first and gets to DELETE the job rather than being cut off.
          const budget = (wr.kind === "crawl" ? WEB_CAPS.crawlDeadlineMs : WEB_CAPS.deadlineMs) + 5_000;
          const deadline = setTimeout(() => {
            ac.abort();
            finish(
              { ok: false, reason: `The web service did not answer within ${Math.round(budget / 1000)} s. Try again, or ask for less.` },
              { code: "DEADLINE" },
            );
          }, budget);
          try {
            if (wr.kind === "search") {
              const limit = clampInt(wr.limit, WEB_CAPS.search.defaultLimit, WEB_CAPS.search.maxLimit);
              const hits = await webSearch(o, wr.query, { limit, includeContent: wr.includeContent === true }, ac.signal);
              const text = formatSearch(wr.query, hits, wr.includeContent === true);
              finish(
                { ok: true, text, untrusted: true, meta: { results: hits.length } },
                { queryChars: wr.query.length, resultChars: text.length },
              );
            } else if (wr.kind === "fetch") {
              const maxChars = clampInt(wr.maxChars, WEB_CAPS.fetch.defaultChars, WEB_CAPS.fetch.maxChars);
              const startIndex = clampInt(wr.startIndex, 0, Number.MAX_SAFE_INTEGER, 0);
              const page = await webScrape(o, wr.url, { fresh: wr.fresh === true }, ac.signal);
              const { text, meta: m } = formatFetch(page, startIndex, maxChars);
              finish(
                { ok: true, text, untrusted: true, meta: { ...m, ...(page.title ? { title: page.title } : {}) } },
                { host: m.host, resultChars: text.length, ...(m.status ? { status: m.status } : {}) },
              );
            } else if (wr.kind === "map") {
              const limit = clampInt(wr.limit, WEB_CAPS.map.defaultLimit, WEB_CAPS.map.maxLimit);
              const links = await webMapSite(o, wr.url, { search: wr.search, limit }, ac.signal);
              const text = formatMap(wr.url, links);
              finish(
                { ok: true, text, untrusted: true, meta: { host: hostOf(wr.url), count: links.length } },
                { host: hostOf(wr.url), resultChars: text.length },
              );
            } else {
              const limit = clampInt(wr.limit, WEB_CAPS.crawl.defaultLimit, WEB_CAPS.crawl.maxLimit);
              const maxDepth = clampInt(wr.maxDepth, WEB_CAPS.crawl.defaultDepth, WEB_CAPS.crawl.maxDepth, 0);
              const perPage = clampInt(wr.maxCharsPerPage, WEB_CAPS.crawl.defaultCharsPerPage, WEB_CAPS.crawl.maxCharsPerPage);
              const res = await webCrawl(
                o,
                wr.url,
                { limit, maxDepth, includePaths: wr.includePaths, excludePaths: wr.excludePaths },
                ac.signal,
                WEB_CAPS.crawlDeadlineMs,
              );
              const { text, meta: m } = formatCrawl(wr.url, res.pages, perPage, res.stopped);
              finish(
                { ok: true, text, untrusted: true, meta: { ...m, stopped: res.stopped } },
                { host: m.host, resultChars: text.length, pages: m.pages, included: m.included },
              );
            }
          } catch (e) {
            const err = e instanceof WebServiceError ? e : new WebServiceError("UNAVAILABLE", e instanceof Error ? e.message : String(e));
            // UNAVAILABLE on the DEFAULT service is the shared-box case, and it
            // gets the sentence that names the way out. On a custom service the
            // user owns the box, so they get the raw reason instead.
            const reason =
              err.code === "CANCELLED"
                ? "That request was cancelled."
                : err.code === "UNAVAILABLE" && svc.service === "default"
                  ? SERVICE_UNAVAILABLE_TEXT
                  : err.code === "UNAVAILABLE"
                    ? `Your web service did not answer: ${err.message}`
                    : err.message;
            finish(
              { ok: false, reason },
              { code: err.code, ...(wr.kind === "search" ? { queryChars: wr.query.length } : { host: hostOf(wr.url) }) },
            );
          }
        })();
        return;
      }
      // §31: the blocking document read. Same never-hang contract as the blocks
      // above. The conversion itself carries the deadline (documents.ts
      // SIGKILLs at 30 s), so this needs no second timer — but the reply stays
      // idempotent, because "always answers" has to survive a throw as well.
      // §13 round 27: generate_image's file. Main writes, confined and never overwriting, and
      // ALWAYS answers — or the bridge hangs.
      const ir = parseImageSave(r as { method?: string; title?: string });
      if (ir) {
        let answered = false;
        const reply = (v: unknown): void => {
          if (answered) return;
          answered = true;
          client.respondUi(r.id, { value: JSON.stringify(v) });
        };
        try {
          const wsId = meta?.workspaceId;
          if (!wsId) throw new Error("This session has no workspace to save into.");
          writeNewFile(roots(), wsId, ir.path, Buffer.from(ir.data, "base64"));
          void log.append({ type: "image.generated", sessionId, workspaceId: wsId, data: { path: ir.path, model: ir.model, bytes: Math.floor((ir.data.length * 3) / 4) } });
          reply({ ok: true, path: ir.path });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          reply({
            ok: false,
            error: /EEXIST/.test(msg)
              ? takenNameRefusal(ir.path)
              : msg === "Path escapes workspace"
                ? `${ir.path} is outside the workspace. Save inside it.`
                : msg,
          });
        }
        return;
      }
      const dr = parseDocumentReq(r as { method?: string; title?: string });
      if (dr) {
        void (async () => {
          const rid = r.id;
          let answered = false;
          const reply = (v: unknown): void => {
            if (answered) return;
            answered = true;
            client.respondUi(rid, { value: JSON.stringify(v) });
          };
          const wsId = meta?.workspaceId;
          // Absolute paths are allowed and relative ones resolve against the
          // workspace — `read`'s rule (decision D). Deliberately NOT confined:
          // a contract.pdf in Downloads is exactly the case this exists for, and
          // read has no such check to mirror.
          const abs = path.isAbsolute(dr.path) ? dr.path : path.resolve(wsId ?? process.cwd(), dr.path);
          const name = path.basename(abs);
          try {
            if (!getBuiltinTools().document) {
              reply({ ok: false, path: abs, name, text: documentErrorSentence({ code: "disabled" }, { hasVision: false }) });
              return;
            }
            const hasVision = await sessionCanSeeImages(wsId, sessionId);
            const res = await convertDocument(abs, { runtimeDir: piRuntimeDir(), offset: dr.offset, limit: dr.limit });
            // The audit row carries the path and the sizes, never the content —
            // §31's privacy line, and the same rule §11 applies to every row.
            void log.append({
              type: "document.read",
              sessionId,
              workspaceId: wsId,
              data: {
                path: abs,
                ok: res.ok,
                format: res.ok ? res.format : undefined,
                bytes: res.ok ? res.totalBytes : 0,
                shown: res.ok ? res.to - res.from + 1 : 0,
                code: res.ok ? undefined : res.error.code,
              },
            });
            if (!res.ok) {
              reply({ ok: false, path: abs, name, text: documentErrorSentence(res.error, { hasVision, name: res.name }) });
              return;
            }
            reply({
              ok: true,
              path: abs,
              name: res.name,
              text: res.text,
              facts: {
                format: res.format,
                totalLines: res.totalLines,
                totalBytes: res.totalBytes,
                from: res.from,
                to: res.to,
              },
            });
          } catch (e) {
            reply({ ok: false, path: abs, name, text: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      // §33 Memory. Blocking inputs, exactly the plan-write contract: main writes, main
      // answers, an error still RESOLVES with a message rather than leaving the bridge stuck.
      // The renderer never sees these — it learns about the change from hv:memory-changed and
      // from the tool card the bridge's own result produces.
      const memEnv = parseMemoryEnvelope(r as { method?: string; title?: string });
      if (memEnv) {
        void (async () => {
          const rid = r.id;
          const wsId = meta?.workspaceId;
          let answer = "ERROR: memory is unavailable.";
          try {
            const dir = memoryDirFor(memEnv.scope, wsId);
            if (!dir) {
              answer = `ERROR: memory is turned off for this ${memEnv.scope === "workspace" ? "workspace" : "app"}.`;
            } else if (memEnv.kind === "hv.memory-save") {
              const res = await saveMemory(dir, {
                name: memEnv.name,
                description: memEnv.description,
                type: memEnv.type,
                content: memEnv.content,
                // The saving session, so the Memory page's inspector can say WHERE it came
                // from without an audit lookup. Cleared on a human edit (that is what makes
                // "edited by you" honest) and never set on an import.
                originSessionId: sessionId,
              });
              if (res.ok) {
                answer = `${res.replaced ? "replaced" : "ok"}:${res.slug}`;
                void log.append({
                  type: "memory.saved",
                  sessionId,
                  workspaceId: wsId,
                  // NEVER the body (§19: telemetry without content). Scope, type, name and the
                  // one-line description are what a reader of the audit log needs.
                  data: { scope: memEnv.scope, type: memEnv.type, name: res.slug, description: memEnv.description, replaced: res.replaced, who: "agent" },
                });
              } else {
                answer = `ERROR: ${res.reason}`;
                void log.append({
                  type: "memory.refused",
                  sessionId,
                  workspaceId: wsId,
                  data: { scope: memEnv.scope, type: memEnv.type, name: memEnv.name, reason: res.reason },
                });
              }
            } else if (memEnv.kind === "hv.memory-recall") {
              const slug = slugify(memEnv.name);
              const doc = slug ? readMemory(dir, slug) : null;
              if (doc) {
                answer = doc.body;
                void log.append({ type: "memory.recalled", sessionId, workspaceId: wsId, data: { scope: memEnv.scope, type: doc.type, name: slug } });
              } else {
                answer = `ERROR: there is no ${memEnv.scope} memory named "${memEnv.name}". The memory index in your instructions lists the names.`;
              }
            } else {
              const slug = slugify(memEnv.name);
              const doc = slug ? readMemory(dir, slug) : null;
              const gone = slug ? await forgetMemory(dir, slug) : false;
              if (gone) {
                answer = "ok";
                void log.append({
                  type: "memory.forgotten",
                  sessionId,
                  workspaceId: wsId,
                  data: { scope: memEnv.scope, type: doc?.type, name: slug, who: "agent" },
                });
              } else {
                answer = `ERROR: there is no ${memEnv.scope} memory named "${memEnv.name}".`;
              }
            }
          } catch (e) {
            answer = `ERROR: ${e instanceof Error ? e.message : String(e)}`;
          }
          client.respondUi(rid, { value: answer });
          // A recall changes nothing, and an error changed nothing — only push when the store
          // actually moved, or the Memory page re-fetches on every read the agent does.
          if (!answer.startsWith("ERROR:") && memEnv.kind !== "hv.memory-recall") {
            send("hv:memory-changed", { scope: memEnv.scope, workspaceId: wsId });
          }
        })();
        return;
      }
      // §23 Plan Mode. plan-write is a BLOCKING input: main writes the workspace
      // file and answers with its path (never forwards to the renderer, never
      // leaves the bridge hanging — an error still resolves with a message).
      // §35: the four schedule tools. Blocking, like hv.plan-write, and main
      // ALWAYS answers — a branch that returns without respondUi hangs the
      // bridge, and an unanswered tool call hangs the whole turn.
      // §17 round 30: the eight session tools. Blocking, and main ALWAYS answers.
      const sessEnv = parseSessionEnvelope(r as { method?: string; title?: string });
      if (sessEnv) {
        void answerSessionTool(sessionId, sessEnv)
          .catch((e: unknown) => `ERROR: ${e instanceof Error ? e.message : String(e)}`)
          .then((v) => client.respondUi(r.id, { value: v }));
        return;
      }
      const sched = parseScheduleEnvelope(r as { method?: string; title?: string });
      if (sched) {
        void (async () => {
          const rid = r.id;
          const ws = meta?.workspaceId;
          const answer = (v: string): void => client.respondUi(rid, { value: v });
          try {
            if (!ws) return answer("ERROR: this session has no workspace.");
            // SCOPING, and it lives here rather than in the bridge: an id from
            // another workspace is simply not found. The model cannot name a
            // workspace — there is no such parameter — so this is the only way
            // one could be reached.
            const mine = scheduleStore.list().filter((s) => normPath(s.workspaceId) === normPath(ws));
            if (sched.kind === "hv.schedule-list") {
              return answer(renderScheduleList(mine, (s) => s.runs.at(-1)?.costUsd));
            }
            if (sched.kind === "hv.schedule-delete") {
              const s = mine.find((x) => x.id === sched.id);
              if (!s) return answer("not found");
              scheduleStore.remove(s.id);
              void log.append({
                type: "schedule.delete",
                sessionId,
                workspaceId: ws,
                data: { scheduleId: s.id, title: s.title, source: "agent" },
              });
              schedulesChanged();
              return answer("deleted");
            }
            const existing = sched.kind === "hv.schedule-update" ? mine.find((x) => x.id === sched.id) : undefined;
            if (sched.kind === "hv.schedule-update" && !existing) return answer("not found");
            // Never a write without the drawer, even under a workspace bypass:
            // a schedule is future unattended spend, and the drawer is where the
            // mode card and the cost line are actually visible.
            const draft: Record<string, unknown> = sched.kind === "hv.schedule-update"
              ? { ...existing!, ...sched.patch }
              : { mode: "full", catchUp: "ask", reuseSession: false, notifyOnDone: true, enabled: true, ...sched.draft, workspaceId: ws };
            const res = await requestScheduleDrawer({ workspaceId: ws, draft, existingId: existing?.id, sessionId });
            if ("cancelled" in res) return answer("declined");
            if (!existing) {
              // docs-round #32: provenance the drawer never sends. editPatch
              // (scheduleStore.ts) keeps it out of every later edit.
              scheduleStore.update(res.saved.id, { createdBy: { source: "agent", sessionId } }, new Date());
              schedulesChanged();
              track("schedule_created", scheduleParams(res.saved, "agent"));
            }
            void log.append({
              type: existing ? "schedule.update" : "schedule.create",
              sessionId,
              workspaceId: ws,
              data: {
                scheduleId: res.saved.id,
                title: res.saved.title,
                mode: res.saved.mode,
                recurrence: humanRecurrence(res.saved.repeat, res.saved.at),
                source: "agent",
              },
            });
            return answer(`${existing ? "updated" : "created"} ${res.saved.id}`);
          } catch (e) {
            answer(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
          }
        })();
        return;
      }
      // end schedule envelopes

      const planWrite = parsePlanWrite(r as { method?: string; title?: string });
      if (planWrite) {
        void (async () => {
          const rid = r.id;
          const wsId = meta?.workspaceId;
          try {
            if (!wsId) throw new Error("No workspace for this session");
            const now = new Date().toISOString();
            const relPath = await writePlanFile(roots(), wsId, planWrite.plan, now, planState.get(sessionId)?.planPath);
            planState.set(sessionId, { enabled: true, planPath: relPath });
            void log.append({ type: "plan.ready", sessionId, workspaceId: wsId, data: { path: relPath } });
            client.respondUi(rid, { value: relPath });
          } catch (e) {
            client.respondUi(rid, { value: `ERROR: ${e instanceof Error ? e.message : String(e)}` });
          }
        })();
        return;
      }
      // Plan-family notifies (mode toggle, terminal status, blocked tool) —
      // fire-and-forget: audit, update main-side plan state, forward to renderer.
      const planN = parsePlanNotify(r);
      if (planN) {
        const wsId = meta?.workspaceId;
        if (planN.kind === "hv.plan" && typeof planN.enabled === "boolean") {
          // Self-heal a wedged respawn: plan mode only makes sense while the plan
          // file is still a draft. A `restored` (session_start) notify that comes
          // back enabled:true over a non-draft or missing plan file is the
          // mid-turn-toggle wedge surviving a respawn — force it off so the
          // session isn't stuck read-only. Only on restore: a live toggle to "on"
          // (e.g. re-planning after implementing) must be honored, not reverted.
          if (planN.restored === true && planN.enabled && wsId && typeof planN.planPath === "string") {
            const parsed = readPlan(roots(), wsId, planN.planPath);
            if (shouldReconcilePlanOff(true, true, parsed?.status ?? null)) {
              planCmd(sessionId, "/hv-plan off"); // emits a corrected hv.plan notify
              planState.set(sessionId, { enabled: false, planPath: planN.planPath });
              void log.append({ type: "plan.exit", sessionId, workspaceId: wsId, data: { reconciled: true, status: parsed?.status ?? "missing" } });
              return;
            }
          }
          const prev = planState.get(sessionId);
          // The BRIDGE is authoritative for planPath — it sets it before every
          // emit (plan_complete) and clears it on every entry into a NEW plan
          // (`/hv-plan on`, plan_start both assign planPath: undefined). Falling
          // back to the previous value resurrected the finished plan's path:
          // plan #2's plan_complete then passed it as writePlanFile's
          // `existingRelPath`, so the second plan OVERWROTE the first file
          // instead of creating NNN+1 (measured 2026-08-16 — one file left on
          // disk carrying plan 1's slug/createdAt and plan 2's body), and the
          // renderer's ensurePlanCard deduped the repeat path away, leaving the
          // second plan with no card and therefore no Implement button.
          planState.set(sessionId, { enabled: planN.enabled, planPath: typeof planN.planPath === "string" ? planN.planPath : undefined });
          if (prev?.enabled !== planN.enabled) {
            void log.append({ type: planN.enabled ? "plan.enter" : "plan.exit", sessionId, workspaceId: wsId, data: {} });
          }
          // Round 9: the notify carries only the PATH, so the active-plan pill
          // would have to guess the status — and guessing "draft" is exactly the
          // bug 833a966 removed (an implemented plan reported as still pending).
          // Push the file's real status instead. `sessionId` is set here (and
          // only here) so the renderer can attach the plan to a session it does
          // not otherwise know about on a respawn.
          const restoredPath = planState.get(sessionId)?.planPath;
          if (restoredPath && wsId) {
            const parsed = readPlan(roots(), wsId, restoredPath);
            if (parsed) {
              send("hv:plan-changed", {
                sessionId, workspaceId: wsId, path: restoredPath,
                status: parsed.status, done: parsed.done, total: parsed.total,
              });
            }
          }
        } else if (planN.kind === "hv.plan-status" && wsId) {
          const relPath = planState.get(sessionId)?.planPath;
          const status = planN.status;
          if (relPath && (status === "implemented" || status === "cancelled")) {
            void setPlanStatus(roots(), wsId, relPath, status, new Date().toISOString())
              .then((parsed) => {
                void log.append({ type: "plan.status", sessionId, workspaceId: wsId, data: { path: relPath, status, who: "model", note: planN.note ?? "" } });
                send("hv:plan-changed", { workspaceId: wsId, path: relPath, status: parsed.status, done: parsed.done, total: parsed.total });
              })
              .catch(() => {});
          }
        } else if (planN.kind === "hv.plan.blocked") {
          void log.append({ type: "plan.blocked", sessionId, workspaceId: wsId, data: { toolName: planN.toolName } });
        }
        send("hv:ui-request", stampPrompt({ ...r, sessionId }));
        return;
      }
      // Nothing above recognised it. If it BLOCKS the extension and carries no
      // hv.* envelope, no HappyVibe surface will ever render it — answer it
      // here or the extension's await never settles and the turn/session
      // freezes silently (see uiFallback.ts). Do NOT register an owner or
      // forward: the renderer would queue a prompt nobody can answer.
      if (isUnhandledBlockingUi(r)) {
        client.respondUi(r.id, UI_CANCEL_RESPONSE);
        void log.append({
          type: "ui.unhandled",
          sessionId,
          workspaceId: meta?.workspaceId,
          data: { method: r.method, title: r.title?.slice(0, 200) },
        });
        send("hv:ui-unhandled", { sessionId, method: r.method });
        return;
      }
      uiOwners.set(r.id, sessionId);
      notePending(r, sessionId);
      if (r.method) bypassNotices.note({ ...r, method: r.method, sessionId });
      // W1.3: an unanswered permission prompt protects the session from hibernation.
      if (isPermissionPrompt(r)) {
        activity.promptOpened(sessionId);
        // §35: nobody is watching an unattended run, so say so — once per run,
        // however many times it asks.
        if (index.get(sessionId)?.scheduleId) scheduler.onNeedsYou(sessionId);
      }
      send("hv:ui-request", stampPrompt({ ...r, sessionId }));
    });
  };

  // Sessions deferred for an MCP reload (declared here so session-exit can clear them).
  const pendingMcpReload = new Set<string>();

  // §23: per-session plan mode + current plan-file path (fed by hv.plan notifies).
  const planState = new Map<string, { enabled: boolean; planPath?: string }>();

  // ── Async subagent status pollers (one per live detached run, by runId) ────
  const subagentPollers = new Map<string, { sessionId: string; stop: () => void }>();
  // Runs whose completion we have already handled. An async delegation is
  // announced from its dispatch RESULT (0.50 emits no start event — see the
  // tool_execution_end branch above), and a child fast enough to finish before
  // that result is processed would otherwise be "started" after it ended,
  // leaving a poller nothing ever stops. Bounded: one short id per delegation
  // for the life of the window, and only for runs that actually completed.
  const finishedAsyncRuns = new Set<string>();
  /**
   * toolCallId → the delegated agent's name, and then runId → the same.
   *
   * Needed because NOTHING else in the event stream carries it at the moment we
   * need it. `tool_execution_end` has no `args` at all (args ride
   * tool_execution_start only), and the completion notify reports upstream's
   * generic `agent:"workflow"`, which the bridge drops. So the agent name has to
   * be correlated START→END on toolCallId — the same correlation the run card
   * does, for the same reason.
   *
   * This also fixes a pre-existing quiet bug: the `subagent.async_started` audit
   * row read `agent` off the END event and had therefore always logged undefined.
   */
  const delegatedAgentByCall = new Map<string, string>();
  const delegatedAgentByRun = new Map<string, string>();
  /**
   * A running delegation's spend so far, from the child's own session file.
   *
   * Recomputed on each status push rather than on a timer of its own: a child
   * turn is what appends to that file AND what moves `turnCount`, so the poll's
   * existing change-gate already fires exactly when the number can have moved.
   * Nothing is priced here — the child is a Pi process and these are Pi's own
   * figures, classified by the same rules as the session's own calls (PRD §19).
   */
  const runCostNow = (sessionId: string, status: SubagentStatus): LedgerTotal | undefined => {
    const meta = index.get(sessionId);
    if (!meta || !status.children?.length) return undefined;
    const calls = callsFromChildSessions(sessionDir(), status.children, planProvidersFor(providerKeyStatus()));
    return calls.length ? ledgerTotal(calls) : undefined;
  };
  /**
   * The child session file each run is writing, remembered from its `session` notify so
   * completion can persist it for a reopened session.
   */
  const childSessionsByRun = new Map<string, Array<{ sessionFile: string; agent?: string }>>();
  /** §12 (2026-09-26): a running workflow's latest progress per child, for its card. */
  const workflowProgress = new Map<string, Map<number, { agent?: string; label?: string; state?: string; toolCalls?: number }>>();
  /**
   * §12 (2026-09-26): a tintinweb child has no status.json — its own session file IS its
   * status. Same push, same shape (twChildStatus), same poller map, so `complete` stops it
   * exactly as before and the card needs nothing new.
   */
  const startTwPoll = (sessionId: string, runId: string, file: string): void => {
    if (subagentPollers.has(runId)) return;
    const agent = delegatedAgentByRun.get(runId);
    childSessionsByRun.set(runId, [{ sessionFile: file, ...(agent ? { agent } : {}) }]);
    let last: SubagentStatus | null = null;
    const tick = (): void => {
      const status = twChildStatus(sessionDir(), file, agent);
      if (!status) return;
      // §12 decision 8: shown, never killed — the card asks, the user decides.
      let idleMs = 0;
      try { idleMs = Date.now() - fs.statSync(file).mtimeMs; } catch { /* not flushed yet */ }
      if (isStuck(status.awaitingModel === true, idleMs)) {
        status.activityState = "needs_attention";
        status.attentionReason = "no-activity";
      }
      if (statusUnchanged(last, status)) return;
      last = status;
      send("hv:subagent-status", { sessionId, runId, status, cost: runCostNow(sessionId, status) });
    };
    tick();
    const iv = setInterval(tick, 500);
    subagentPollers.set(runId, { sessionId, stop: () => clearInterval(iv) });
  };
  const stopSubagentPoll = (runId: string): void => {
    subagentPollers.get(runId)?.stop();
    subagentPollers.delete(runId);
  };
  manager.on("session-exit", ({ sessionId, code, intentional, stderr, stderrLines }: SessionExit) => {
    activity.remove(sessionId);
    // §39: an exited Pi never sends agent_end — close the in-flight turn here.
    answeredWaits.delete(sessionId); // §39: its unpaired waits and open prompts die with it
    for (const [id, p] of promptShownAt) if (p.sid === sessionId) promptShownAt.delete(id);
    sessionBypass.delete(sessionId); // spawnOpts re-seeds it at the next spawn
    bypassNotices.drop(sessionId); // the respawned Pi announces its own bypass at session_start
    noModelOnce.forget(sessionId);
    // An exit WE asked for (hibernate, close, reload) mid-turn is a stop, not a crash.
    if (turns.isBusy(sessionId)) endTurn(sessionId, intentional ? { outcome: "aborted" } : { outcome: "error", errorKind: "pi_exit" });
    pendingMcpReload.delete(sessionId); // don't reload a session that's gone
    // Stop this session's status pollers — its children died with its Pi process.
    for (const [runId, p] of subagentPollers) if (p.sessionId === sessionId) stopSubagentPoll(runId);
    const meta = index.get(sessionId);
    if (!intentional) {
      // The stderr tail is recorded too: a crash entry without its cause is the
      // exact gap this exists to close, and a crash is often not reproducible.
      // No more sensitive than the commands and MCP arguments already logged,
      // and the EventLog is local-only.
      void log.append({
        type: "session.crash",
        sessionId,
        workspaceId: meta?.workspaceId,
        data: { code, ...(stderr ? { stderr } : {}) },
      });
      // §37: report it remotely ONLY when the stderr yields a frame inside our
      // own bundle. Pi dies for user reasons constantly — a bad provider key,
      // `402 Insufficient Balance`, the EPERM uv_cwd path, a terminal the user
      // killed — and none of those is our bug. With no frames they all collapse
      // onto ONE fingerprint (`reason|signal|name`, code excluded), so a single
      // empty account would file the same report every day and bury the Pi
      // crash that IS ours. A frame is the line between the two.
      //
      // `message` is empty on purpose: the sentence after the colon is where a
      // path or a prompt would be, and it stays in the local row above.
      const frames = piFrames(stderrLines ?? []);
      if (frames.length > 0) {
        captureCrash({
          kind: "child-exit",
          exit: { code: code ?? undefined, name: "pi" },
          exception: { type: piErrorType(stderrLines ?? []), message: "", handled: false, frames },
        });
      }
    }
    // §7 round 23: a crashed or closed session must not leave a phantom count
    // in every window's sidebar — the renderer does the same with dropSession.
    if (pendingUi.dropSession(sessionId)) pendingChanged();
    // §35: a run whose child died never reaches agent_end, so its outcome has to
    // be recorded here or the schedule waits on it forever.
    if (!intentional && meta?.scheduleId) {
      scheduler.onSessionCrash(sessionId, (stderr ? stderr.slice(-200).trim() : "") || `exit ${code}`);
    }
    send("hv:pi-exit", { sessionId, code, intentional, stderr });
  });

  const startClient = async (meta: SessionMeta, resume: boolean): Promise<PiClient> => {
    // The workspace dir is the pi child's cwd. If the app can't stat it, the
    // child can't getcwd() and dies with a cryptic `EPERM: uv_cwd`. Two distinct
    // causes, two honest messages: EPERM/EACCES = macOS TCC denying the app
    // access to a protected folder (Documents/Desktop/Downloads — grant it in
    // System Settings → Privacy & Security → Files & Folders); anything else =
    // the folder is genuinely gone (deleted repo / cleaned-up worktree).
    try {
      if (!fs.statSync(meta.workspaceId).isDirectory()) throw new Error("not a directory");
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      track("session_start_failed", { reason: "folder_unavailable" });
      throw new Error(
        code === "EPERM" || code === "EACCES"
          ? `macOS denied access to ${meta.workspaceId} — grant HappyVibe/Electron access to this folder in System Settings → Privacy & Security → Files & Folders`
          : `Workspace folder no longer exists: ${meta.workspaceId}`,
      );
    }
    await syncModelsJson(agentDir(), listCustomEndpoints()).catch(() => {});
    const client = (await manager
      .start(meta.id, meta.workspaceId, resume ? meta.piSessionFile : undefined)
      .catch((err: unknown) => {
        // §39: the no-model refusal is counted where it is thrown; the cap is SessionManager's.
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("running sessions are actively working")) track("session_start_failed", { reason: "session_cap" });
        throw err;
      })) as PiClient;
    attach(meta.id, client);
    // W1.3: waking a hibernated session — restore is otherwise the plain resume path.
    if (index.get(meta.id)?.hibernated) {
      index.update(meta.id, { hibernated: false });
      sessionsChanged();
    }
    void log.append({ type: "session.start", sessionId: meta.id, workspaceId: meta.workspaceId, data: { resume } });
    if (!resume) void captureSessionFile(meta.id, client);
    // A resume keeps the same Pi session file → same session id, so detached
    // async runs are still deliverable. restoreActiveJobs re-adopts them but does
    // NOT re-emit started, so resync our run cards + activity counter from disk.
    if (resume) void client.send({ type: "prompt", message: "/hv-subagent-list" }).catch(() => {});
    return client;
  };

  // ── MCP live-reload ──────────────────────────────────────────────────────
  // Pi/the adapter read MCP config only at spawn (no live tool-reload API), so
  // "apply changes live" = respawn the affected sessions resumed (conversation
  // preserved via the session file). Idle sessions reload now; busy ones defer
  // to their next idle. A respawn resets that session's in-memory permission
  // grants + dangerous mode to safe defaults — surfaced via hv:session-reloading.
  // (pendingMcpReload is declared earlier so the session-exit handler can clear it.)
  const reloadingMcp = new Set<string>();

  // Reason for each pending/in-flight reload (mcp | skills | promptTemplates | tools) —
  // cosmetic (renderer notice text); coalesced last-writer-wins per session.
  const reloadReasons = new Map<string, ReloadReason>();
  const reloadSession = async (sessionId: string): Promise<void> => {
    if (reloadingMcp.has(sessionId) || !manager.get(sessionId)) return;
    reloadingMcp.add(sessionId);
    const reason = reloadReasons.get(sessionId) ?? "mcp";
    try {
      // Capture the session file first so the conversation survives the respawn.
      if (!index.get(sessionId)?.piSessionFile) {
        const c = manager.get(sessionId) as PiClient | null;
        if (c) await captureSessionFile(sessionId, c);
      }
      const meta = index.get(sessionId);
      if (!meta) return;
      send("hv:session-reloading", { sessionId, reason });
      const exited = new Promise<void>((resolve) => {
        const onExit = (e: SessionExit): void => {
          if (e.sessionId !== sessionId) return;
          manager.off("session-exit", onExit);
          resolve();
        };
        manager.on("session-exit", onExit);
      });
      manager.stop(sessionId); // intentional — renderer clears crash status
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([exited, new Promise<void>((r) => { timer = setTimeout(r, 5_000); })]);
      clearTimeout(timer);
      // If the process didn't exit within the grace window its record still
      // exists — startClient would return the dying client (the manager never
      // double-spawns the same id), losing the session. Abort: leave the old
      // process running; the change applies on its next natural restart.
      if (manager.get(sessionId)) {
        void log.append({ type: "session.mcp_reload_failed", sessionId, data: { error: "stop timed out; left running" } });
        return;
      }
      const client = await startClient(meta, !!meta.piSessionFile);
      void client.send({ type: "prompt", message: "/hv-tools" }).catch(() => {}); // refresh renderer tool list
    } catch (err) {
      void log.append({ type: "session.mcp_reload_failed", sessionId, data: { error: String(err) } });
    } finally {
      reloadingMcp.delete(sessionId);
      reloadReasons.delete(sessionId);
    }
  };

  // Reload a deferred session once it goes idle (called from event/prompt-close paths).
  const drainPendingReload = (sessionId: string): void => {
    if (pendingMcpReload.has(sessionId) && activity.isIdle(sessionId)) {
      pendingMcpReload.delete(sessionId);
      void reloadSession(sessionId);
    }
  };

  let mcpReloadTimer: ReturnType<typeof setTimeout> | undefined;
  // `alive`: sessions live when the change was scheduled — one spawned after it
  // already has the new config and must not be reloaded (mcpReloadScope.ts).
  const pendingScopes: Array<{ scope: "global" | "workspace"; workspaceId: string | null; reason: ReloadReason; alive: Set<string> }> = [];
  const runMcpReloadPass = async (): Promise<void> => {
    const scopes = pendingScopes.splice(0);
    const live: ReloadSession[] = manager
      .activeIds()
      .map((id) => { const m = index.get(id); return m ? { id, workspaceId: m.workspaceId } : null; })
      .filter((s): s is ReloadSession => s !== null);
    const affected = new Set<string>();
    for (const { scope, workspaceId, reason, alive } of scopes)
      for (const id of affectedSessionIds(scope, workspaceId, live, alive)) {
        affected.add(id);
        reloadReasons.set(id, reason);
        // Round 29: a server name may point elsewhere after the change — its grants go.
        if (reason === "mcp") sessionGrants.dropMcp(id);
      }
    for (const id of affected) {
      if (activity.isIdle(id)) await reloadSession(id); // sequential — avoid a spawn burst
      else pendingMcpReload.add(id);
    }
  };
  // Debounced so add-then-authenticate (or approve-then-toggle) coalesces into a
  // single reload pass. §14 skills and §24 commands reuse the exact same
  // machinery (one mechanism, three config sources) — only the label differs.
  const scheduleRuntimeReload = (reason: ReloadReason, scope: "global" | "workspace", workspaceId: string | null): void => {
    pendingScopes.push({ scope, workspaceId, reason, alive: new Set(manager.activeIds()) });
    clearTimeout(mcpReloadTimer);
    mcpReloadTimer = setTimeout(() => { void runMcpReloadPass(); }, 500);
  };
  const scheduleMcpReload = (scope: "global" | "workspace", workspaceId: string | null): void =>
    scheduleRuntimeReload("mcp", scope, workspaceId);
  const scheduleSkillReload = (scope: "global" | "workspace", workspaceId: string | null): void =>
    scheduleRuntimeReload("skills", scope, workspaceId);
  // §24: same machinery again — approving/toggling/importing a command changes
  // the --prompt-template set, which Pi only reads at spawn.
  const schedulePromptTemplateReload = (scope: "global" | "workspace", workspaceId: string | null): void =>
    scheduleRuntimeReload("promptTemplates", scope, workspaceId);

  app.on("will-quit", () => {
    clearTimeout(mcpReloadTimer); // don't spawn during teardown
    manager.stopAll();
    utility?.stop();
    unwatchAll(); // WS8: close fs watchers
    unwatchAllGit(); // §29: and the narrow .git ones
  });

  // ── config / folder picking ──────────────────────────────────────

  // ── workspaces ───────────────────────────────────────────────────
  ipcMain.handle("hv:list-workspaces", () => workspaces.list());
  /**
   * §29: every project's worktrees in one call — the renderer's boot read.
   *
   * It DISCOVERS rather than reading the cache, and that is load-bearing: the
   * first call is the boot one, the layout's alive set is built from its answer,
   * and at that moment no `hv:git-status` has run so the cache is empty. Cold,
   * it answered `{}` and every tab open in a worktree was pruned on restart —
   * found in the GUI pass, invisible to the unit test, which feeds the alive set
   * directly. One `git worktree list` per registered project, in parallel.
   */
  ipcMain.handle("hv:worktree-list", async () => {
    await Promise.all(workspaces.list().map((w) => refreshWorktrees(w)));
    return worktrees.all();
  });
  // §22: the "Start fresh…" door. Path-confined by construction — the name is
  // a segment, never a path (files.ts createWorkspaceFolder).
  ipcMain.handle("hv:create-workspace-folder", (_e, name: string) => {
    const dir = createWorkspaceFolder(String(name));
    workspaces.add(dir);
    track("workspace_added", { isGitRepo: false, workspaceCount: workspaces.list().length });
    return dir;
  });
  ipcMain.handle("hv:add-workspace", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), { properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths[0]) return null;
    workspaces.add(r.filePaths[0]);
    const count = workspaces.list().length;
    void probeWorkspace(r.filePaths[0])
      .then((st) => track("workspace_added", { isGitRepo: st.kind === "repo", workspaceCount: count }))
      .catch(() => {});
    return r.filePaths[0];
  });
  /**
   * Round 11: removal is a confirmed choice between two outcomes.
   *
   *   forget — stop its running agents and leave its sessions as they are.
   *            Only registered workspaces render, so they are hidden, and
   *            re-adding the folder brings them back unchanged — archived ones
   *            stay archived (docs-round #27). Nothing on disk is touched.
   *   delete — permanently remove them, session files and snapshots included.
   *
   * Both stop an agent through `endSession`, the path `hv:archive-session` and
   * `hv:delete-session` already take, rather than a second implementation.
   */
  ipcMain.handle("hv:remove-workspace", async (_e, ws: string, mode: "forget" | "delete" = "forget") => {
    forgetSessionFeatures(ws); // §39: the per-workspace first-use set goes with it
    // §29 worktrees: round 11's orphan defect, one level down. A worktree's
    // sessions carry the WORKTREE's path, so `sessionsOfWorkspace` would leave
    // every one of them pointing at a project that is no longer listed.
    const wtPaths = worktrees.of(ws).map((w) => w.path);
    const affected = sessionsOfProject(index.list(), ws, wtPaths);
    for (const s of affected) {
      // docs-round #26: both outcomes stop a running agent first, as archiving
      // does (hv:archive-session). Nothing hibernates it otherwise, so a turn
      // nobody can see would keep running — and spending — until quit.
      if (manager.get(s.id)) await endSession(s.id);
      // docs-round #27: forget writes nothing else to the session.
      if (mode === "delete") {
        index.remove(s.id);
        // §5: before the session file, never after — the run ids its sub-agent
        // artifacts are filed under exist only inside it.
        deleteSessionChildren(sessionDir(), s.piSessionFile);
        deleteSessionFile(sessionDir(), s.piSessionFile);
        void snapshotHost.deleteSession(snapshotDir(), s.id).catch(() => {});
        void log.append({ type: "session.delete", sessionId: s.id, workspaceId: s.workspaceId });
        forgetSessionFeatures(s.id);
      }
    }
    // §26: a terminal belongs to the workspace, not to a session, so nothing
    // above touches it. Both outcomes kill them — "forget" stops showing the
    // workspace, and a shell you can no longer see or close is a leak.
    terminals.killWorkspace(ws);
    for (const p of wtPaths) terminals.killWorkspace(p);
    workspaces.remove(ws);
    // The cache is keyed by a parent that no longer exists; dropping it here
    // means `roots()` stops admitting those paths in the same tick.
    worktrees.remove(ws);
    sessionsChanged();
    return { sessions: affected.length };
  });
  /** Count for the confirm dialog — asked BEFORE anything is written. */
  ipcMain.handle("hv:workspace-session-count", (_e, ws: string) =>
    sessionsOfProject(index.list(), ws, worktrees.of(ws).map((w) => w.path)).length);

  // ── sessions ─────────────────────────────────────────────────────
  ipcMain.handle("hv:list-sessions", () => index.list());

  ipcMain.handle("hv:create-session", async (_e, workspaceId: string): Promise<SessionMeta> => {
    // Backstop for every caller, not just onboarding: a provider can exist while
    // no default model does, and the spawn callback below refuses synchronously.
    // Free when a default is already set.
    await ensureDefaultModel();
    const meta = index.create(workspaceId);
    try {
      await startClient(meta, false);
    } catch (err) {
      index.remove(meta.id); // never spawned — don't leave a ghost entry
      throw err;
    }
    sessionsChanged();
    return meta;
  });

  /**
   * The user went to this session — order it first in the sidebar.
   *
   * Deliberately NOT folded into `hv:open-session`, which the renderer also
   * calls when it hydrates the chats that are already on screen at boot and on
   * tab mount. Bumping there would re-stamp a handful of sessions at every
   * launch and quietly destroy the ordering; only a real open touches.
   */
  ipcMain.on("hv:touch-session", (_e, sessionId: string) => {
    if (index.touch(sessionId)) sessionsChanged();
  });

  ipcMain.handle(
    "hv:open-session",
    async (_e, sessionId: string): Promise<{
      meta: SessionMeta;
      messages: RestoreItem[] | null;
      compaction: { count: number; reason: string | null } | null;
      plan: { path: string; status: string; done: number; total: number } | null;
    }> => {
      const meta = index.get(sessionId);
      if (!meta) throw new Error("Unknown session");

      // §9 round 9: the boundary the rebuilt transcript must stop at. DERIVED,
      // never persisted — Pi's `compaction` entry IS the record, and its own
      // rule is [latest compaction] + entries from firstKeptEntryId onward. A
      // line scan, not a full parse: this runs on every open, while the earlier
      // region is parsed only when the user asks for it.
      const compactionFor = async (): Promise<{ count: number; reason: string | null } | null> => {
        const info = compactionInfo(readSessionFile(sessionDir(), meta.piSessionFile));
        if (!info) return null;
        const rows = await log.read({ type: "context.compact", sessionId });
        return { count: info.count, reason: compactionReason(rows, info.firstKeptEntryId) };
      };

      // §23: the session's active plan. Returned here because a renderer reload
      // gets no session_start replay — main's planState outlives the renderer,
      // so the active-plan pill survives ⌘R.
      const planFor = (): { path: string; status: string; done: number; total: number } | null => {
        const p = planState.get(sessionId)?.planPath;
        if (!p) return null;
        const parsed = readPlan(roots(), meta.workspaceId, p);
        return parsed ? { path: p, status: parsed.status, done: parsed.done, total: parsed.total } : null;
      };

      const typedByHash = await promptTemplatePairs(sessionId); // §24: card pairing (see restore.ts)
      // §12/§19 (2026-08-22): what each delegation cost, re-derived from the
      // child's own session files by the SAME function the live card uses — two
      // paths, one fact, the stampTurnDurations pattern. A run whose files are
      // gone, or one logged before `toolCallId` was recorded, yields no entry
      // and its card renders exactly as it did before.
      const subagentTotals = runTotalsByCall(
        sessionDir(),
        await log.read({ sessionId }),
        planProvidersFor(providerKeyStatus()),
      );

      // Rebuild the transcript from Pi's session FILE, not `get_messages`.
      // That RPC is the first thing a freshly spawned child has to answer, so it
      // absorbs the whole boot — 1.35–2.86 s, 90%+ of every restore — while the
      // file is already on disk and needs no child at all. Same source as the
      // cost ledger (§19) and the earlier region (§9). See history.ts.
      const loadMessages = (): RestoreItem[] => {
        const items = contextItems(readSessionFile(sessionDir(), meta.piSessionFile));
        // §23: fill each restored plan card with the plan file's real status +
        // checklist progress, so a reopened card shows "implementing" (etc.)
        // and the right CTA — not a stale "draft".
        for (const it of items) {
          if (it.kind === "tool") {
            const total = subagentTotals.get(it.toolCallId);
            if (total) it.subagentCost = total;
            continue;
          }
          if (it.kind !== "plan") continue;
          const parsed = readPlan(roots(), meta.workspaceId, it.planPath);
          if (parsed) { it.status = parsed.status; it.done = parsed.done; it.total = parsed.total; }
        }
        return pairPromptTemplateItems(items, typedByHash);
      };

      /** Fallback for a live session with no session file yet (see below). */
      const loadFromClient = async (c: PiClient): Promise<RestoreItem[]> => {
        try {
          const res = await c.send({ type: "get_messages" });
          return pairPromptTemplateItems(
            restoreItems((res.data as { messages?: Parameters<typeof restoreItems>[0] })?.messages ?? []),
            typedByHash,
          );
        } catch {
          return []; // history unreadable — start visually fresh
        }
      };

      // Already active: serve history from the LIVE client instead of assuming
      // the renderer still holds it. That assumption breaks on a renderer reload
      // (⌘R / Vite full-reload), which wipes renderer state while this process
      // keeps running — the session then rendered as an empty "Ready when you
      // are." even though nothing was lost. Safe for a normal tab switch too:
      // the renderer adopts a rebuilt transcript ONLY when it holds no
      // conversation of its own (App.tsx `hasConversation`). No respawn here, so
      // session grants and dangerous mode are untouched.
      // A young session whose file we have not captured yet has nothing to read,
      // so it keeps the RPC — the client is already warm there, so the boot cost
      // this change removes does not apply.
      // (cast: the manager stores PiClients behind the narrower ManagedClient
      // handle — same pattern as every other send site in this file.)
      const active = manager.get(sessionId) as PiClient | null;
      if (active) {
        const messages = meta.piSessionFile ? loadMessages() : await loadFromClient(active);
        return { meta, messages, compaction: await compactionFor(), plan: planFor() };
      }

      // Read BEFORE the spawn: the transcript no longer depends on the child, so
      // nothing here waits on it.
      const messages = meta.piSessionFile ? loadMessages() : null;
      await startClient(meta, !!meta.piSessionFile);
      sessionsChanged();
      return { meta, messages, compaction: await compactionFor(), plan: planFor() };
    }
  );

  // §9 round 9: the pre-compaction transcript, DISPLAY ONLY. Reads the session
  // file (which keeps everything) rather than any RPC (which returns live
  // context only). No client call at all, so no respawn, no session-grant reset
  // — this works on a hibernated session too. Loading these does NOT put them
  // back in the model's context; the renderer marks them as outside it.
  ipcMain.handle("hv:load-earlier", async (_e, sessionId: string): Promise<RestoreItem[]> => {
    const meta = index.get(sessionId);
    if (!meta) throw new Error("Unknown session");
    // §24: pair command cards here too — the earlier region is still transcript,
    // and a half-paired transcript is exactly the disagreement §24 exists to fix.
    return pairPromptTemplateItems(earlierItems(readSessionFile(sessionDir(), meta.piSessionFile)), await promptTemplatePairs(sessionId));
  });

  // Shared by close and delete: capture stats best-effort, log session.end,
  // stop the process.
  //
  // §26 part 2: a session that started terminals must not silently kill them
  // (hostile — a dev server dies because a chat closed) and must not silently
  // leak them either. The renderer asks first, with two named outcomes, and
  // passes the answer here. `keep` needs no work in main: an agent terminal
  // already IS an ordinary workspace terminal — releasing the claim is the
  // whole promotion. Absent decision = keep, the safe direction.
  const endSession = async (sessionId: string, terminals_?: "stop" | "keep"): Promise<void> => {
    const owned = agentTerminals.releaseSession(sessionId);
    if (terminals_ === "stop") for (const id of owned) terminals.kill(id);
    // §28: the browser pane is NOT killed with the session, and there is no
    // "stop them?" question for it either — a page is not a running process, and
    // the tab the user is looking at should not vanish because a chat ended. The
    // claim is released; the pane becomes an ordinary browser tab.
    agentBrowsers.releaseSession(sessionId);
    const client = manager.get(sessionId) as PiClient | null;
    const meta = index.get(sessionId);
    let stats: unknown = null;
    if (client) {
      /**
       * Bounded, because `PiClient.send` has no timeout of its own: the promise
       * settles only when the child answers, and a child that CANNOT answer
       * hangs this await forever — taking the ipc handler that called us with
       * it. §29 found the case: removing a worktree deleted the child's cwd out
       * from under it, and the app wedged. The catch below already says this
       * path tolerates a dying process; a hang is just the other way to die.
       */
      let timer: NodeJS.Timeout | undefined;
      try {
        const answered = client.send({ type: "get_session_stats" });
        const gaveUp = new Promise<null>((r) => { timer = setTimeout(() => r(null), 3_000); });
        const res = await Promise.race([answered, gaveUp]);
        stats = (res as { data?: unknown } | null)?.data ?? null;
      } catch {
        /* dying process — end without stats */
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    void log.append({
      type: "session.end",
      sessionId,
      workspaceId: meta?.workspaceId,
      data: { stats: stats as Record<string, unknown> | null },
    });
    manager.stop(sessionId);
  };

  /**
   * Round 15 — an empty session leaves nothing behind.
   *
   * A session whose last tab closes without a single prompt ever sent is
   * deleted outright, with no confirm: there is nothing to confirm losing, and
   * the sidebar filling with "New session" rows is the whole complaint. Shares
   * the delete path below rather than reimplementing it, so snapshots, the
   * session file and the last-open-* maps go with it.
   *
   * Returns whether it deleted, so the renderer knows not to keep the row.
   */
  /**
   * Round 15 — one place the four one-shot callers report to.
   *
   * Each returns its own resolved model and byte counts; this binds them to the
   * EventLog with the right kind and workspace. Tokens only, never dollars —
   * see oneShotLog.ts for why that is a rule and not an omission.
   */
  const oneShot =
    (kind: OneShotKind, workspaceId?: string, sessionId?: string) =>
    (o: { model: { provider: string; modelId: string }; promptChars: number; outputChars: number; ok: boolean }): void => {
      logOneShot(log, { kind, workspaceId, sessionId, ...o });
    };

  const purgeIfEmpty = (sessionId: string): boolean => {
    const meta = index.get(sessionId);
    if (!meta || !isSessionEmpty(meta, sessionDir())) return false;
    index.remove(sessionId);
    // A no-op for an empty session (it never delegated), and one code path beats
    // a special case. Still before deleteSessionFile, for the same reason.
    deleteSessionChildren(sessionDir(), meta.piSessionFile);
    deleteSessionFile(sessionDir(), meta.piSessionFile);
    void snapshotHost.deleteSession(snapshotDir(), sessionId).catch(() => {});
    lastOpenFiles.delete(sessionId);
    lastOpenTerminals.delete(sessionId);
    lastOpenBrowser.delete(sessionId);
    void log.append({ type: "session.delete", sessionId, workspaceId: meta.workspaceId, data: { reason: "empty" } });
    forgetSessionFeatures(sessionId);
    sessionsChanged();
    return true;
  };

  // §17 round 28: fork / duplicate make a NEW session. The original's file is only read and its
  // process never touched; hv:open-session then paints the new one from its file and resumes it.
  const forkInto = async (meta: SessionMeta, kind: "fork" | "duplicate", entryId?: string, fresh = false): Promise<{ sessionId: string }> => {
    const src = sessionFilePath(sessionDir(), meta.piSessionFile);
    if (!fresh && (!src || !fs.existsSync(src))) throw new Error("This session has nothing to copy yet.");
    const at = new Date().toISOString();
    const file = fresh || !src
      ? undefined
      : await forkSessionFile(resolveForkSpawn(meta.workspaceId, sessionDir(), piRuntimeDir(), src, agentDir()), sessionDir(), entryId);
    const next = index.create(meta.workspaceId);
    index.update(next.id, { ...forkMeta(meta, kind, at), ...(file ? { piSessionFile: file } : {}) });
    sessionsChanged();
    return { sessionId: next.id };
  };
  ipcMain.handle("hv:session-fork", async (_e, sessionId: string, piTs: number) => {
    const meta = index.get(sessionId);
    if (!meta) throw new Error("Unknown session");
    const hit = userEntryAt(readSessionFile(sessionDir(), meta.piSessionFile), Number(piTs));
    if (!hit) throw new Error("That message is no longer in this conversation.");
    return forkInto(meta, "fork", hit.entryId, hit.first);
  });
  ipcMain.handle("hv:session-duplicate", async (_e, sessionId: string) => {
    const meta = index.get(sessionId);
    if (!meta) throw new Error("Unknown session");
    if (activity.isBusy(sessionId)) throw new Error("Wait for the turn to finish, then duplicate.");
    return forkInto(meta, "duplicate");
  });
  /**
   * §17 round 24 — export a session as HTML.
   *
   * Reads the session FILE, so a live, hibernated, archived and closed session
   * all export identically. The user picks where it lands: the app does not
   * write to their disk unasked, and the default name is the session's own
   * title. A cancel is not a failure and the renderer says nothing about it.
   */
  ipcMain.handle("hv:session-export-html", async (e, sessionId: string) => {
    const meta = index.get(sessionId);
    if (!meta) return { ok: false as const, error: "That session is gone." };
    // piSessionFile is Pi-REPORTED, so it is untrusted on this route too.
    const file = sessionFilePath(sessionDir(), meta.piSessionFile);
    if (!file || !fs.existsSync(file)) {
      return { ok: false as const, error: "Nothing to export yet — this session has no messages." };
    }
    // A session title is free text and routinely holds a slash or a colon,
    // which macOS and Windows both refuse in a filename.
    const safe = (meta.title || "session").replace(/[/\\?%*:|"<>]/g, "-").slice(0, 80).trim() || "session";
    const r = await dialog.showSaveDialog(ownerOf(e), {
      title: "Export session as HTML",
      defaultPath: `${safe}.html`,
      filters: [{ name: "HTML page", extensions: ["html"] }],
    });
    if (r.canceled || !r.filePath) return { ok: false as const, canceled: true };
    return exportSessionHtml(piRuntimeDir(), file, r.filePath);
  });

  // §7: any picture's zoom view — Copy puts a real image on the clipboard, Save… writes the file.
  // Electron 44's clipboard is the W3C shape (`write([ClipboardItem])`). Always PNG: a JPEG or WebP
  // entry doesn't paste into most apps, and nativeImage re-encodes any raster type.
  ipcMain.handle("hv:image-copy", async (_e, dataUrl: string) => {
    const img = parseImageDataUrl(dataUrl);
    const png = img ? nativeImage.createFromBuffer(img.bytes).toPNG() : null;
    if (!png?.length) throw new Error("That picture can't be copied.");
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }) })]);
  });
  ipcMain.handle("hv:image-save-as", async (e, dataUrl: string, name?: string) => {
    const img = parseImageDataUrl(dataUrl);
    if (!img) throw new Error("That picture can't be saved.");
    const base = (typeof name === "string" ? name : "image").replace(/[/\\?%*:|"<>]/g, "-").replace(/\.[a-z0-9]+$/i, "").slice(0, 80).trim() || "image";
    const r = await dialog.showSaveDialog(ownerOf(e), {
      title: "Save picture",
      defaultPath: `${base}.${img.ext}`,
      filters: [{ name: "Image", extensions: [img.ext] }],
    });
    if (r.canceled || !r.filePath) return { ok: false as const, canceled: true };
    fs.writeFileSync(r.filePath, img.bytes);
    return { ok: true as const, path: r.filePath };
  });

  ipcMain.handle("hv:close-session", async (_e, sessionId: string, terminals_?: "stop" | "keep") => {
    sessionGrants.forget(sessionId);
    await endSession(sessionId, terminals_);
    return { deleted: purgeIfEmpty(sessionId) };
  });

  /**
   * Round 15: …and on quit. Deliberately NOT on a workspace switch — two
   * projects get worked in parallel and the user comes back to them, so a
   * switch must never be a delete. This sweeps EVERY workspace's metas rather
   * than the live children only: an empty session whose process was never
   * started (or was hibernated away) is exactly the row being cleaned up.
   */
  app.on("will-quit", () => {
    for (const s of index.list()) purgeIfEmpty(s.id);
  });

  // §26 part 2: what the close/delete confirm has to name. Empty ⇒ no confirm,
  // so a session with no terminals closes exactly as it did before.
  ipcMain.handle("hv:session-terminals", (_e, sessionId: string) =>
    agentTerminals
      .ownedBy(sessionId)
      .map((id) => terminals.get(id))
      .filter((i): i is NonNullable<typeof i> => !!i && i.running)
      .map((i) => ({ id: i.id, title: i.title })),
  );

  // V2.C2: permanent delete — confirm happens renderer-side. Stop first if
  // live (same stats/session.end capture as close), drop the index entry,
  // delete the Pi session file (sessionDir-confined; missing file fine).
  /** Everything a session leaves behind, removed — the trash's Delete and a failed start_session (§17 round 30). */
  const discardSession = async (sessionId: string, terminals_?: "stop" | "keep"): Promise<void> => {
    sessionGrants.forget(sessionId);
    const meta = index.get(sessionId);
    if (!meta) return;
    if (manager.get(sessionId)) await endSession(sessionId, terminals_);
    index.remove(sessionId);
    // §5 (2026-08-29): the child Pi session files and the flat
    // subagent-artifacts/<runId>_* sets die with the session too. MUST precede
    // deleteSessionFile — the artifact ids are only readable while it exists.
    deleteSessionChildren(sessionDir(), meta.piSessionFile);
    deleteSessionFile(sessionDir(), meta.piSessionFile);
    void snapshotHost.deleteSession(snapshotDir(), sessionId).catch(() => {}); // §9: snapshots die with the session
    lastOpenFiles.delete(sessionId); // round 11: no stale set for a dead session
    lastOpenTerminals.delete(sessionId); // §26: same, for the terminals block
    lastOpenBrowser.delete(sessionId); // §28: …and for the browser block
    void log.append({ type: "session.delete", sessionId, workspaceId: meta.workspaceId });
    forgetSessionFeatures(sessionId);
    sessionsChanged();
  };

  ipcMain.handle("hv:delete-session", (_e, sessionId: string, terminals_?: "stop" | "keep") => discardSession(sessionId, terminals_));

  ipcMain.handle("hv:rename-session", (_e, sessionId: string, title: string) => {
    const t = cleanTitle(typeof title === "string" ? title : "");
    if (t) {
      index.update(sessionId, { title: t, titleSource: "user" });
      return sessionsChanged();
    }
    // §17 round 30: an EMPTY name gives the automatic one back — the first message until
    // the title call lands again (when AI chat titles is on), never a made-up placeholder.
    const meta = index.get(sessionId);
    if (!meta) return;
    // A started session's first message carries the provenance line; the name is the task after it.
    const raw = firstUserText(readSessionFile(sessionDir(), meta.piSessionFile));
    const first = raw ? stripProvenance(raw) : null;
    index.update(sessionId, { title: first ? truncateTitle(first) : "New session", titleSource: "fallback" });
    sessionsChanged();
    if (first) {
      firstPrompt.set(sessionId, first);
      maybeTitle(sessionId);
    }
  });

  // ── §35 Schedules ────────────────────────────────────────────────────────
  const schedulesChanged = (): void => send("hv:schedules-changed", scheduleStore.list());

  /**
   * A run's cost, from the same ledger the cost bubble reads (§19: one source,
   * and nothing is priced here — these are Pi's own figures). `undefined` means
   * UNKNOWN, which the row renders as no figure at all rather than as $0.00.
   */
  const runCost = (sessionId: string): number | undefined => {
    const meta = index.get(sessionId);
    if (!meta) return undefined;
    const calls = sessionCalls(sessionDir(), meta.piSessionFile, planProvidersFor(providerKeyStatus()), undefined, meta.forkedFrom?.at);
    if (!calls?.length) return undefined;
    return ledgerTotal(calls).cost;
  };

  /**
   * The app's first use of Electron's Notification (§5.4). Two messages only:
   * a run needs you, and a run finished — plus the missed-runs nudge when the
   * app woke with no window to show the dialog in.
   */
  const showScheduleNotification = (kind: "done" | "needs_you" | "missed", s: Schedule, x: NotifyExtra): void => {
    if (!Notification.isSupported()) return;
    const cost = x.costUsd !== undefined && x.costUsd > 0 ? ` · $${x.costUsd.toFixed(2)}` : "";
    const mins = x.durationMs ? ` · ${Math.max(1, Math.round(x.durationMs / 60000))} min` : "";
    const body =
      kind === "needs_you" ? `${s.title} needs your permission`
      : kind === "missed" ? `${x.count} schedule${x.count === 1 ? "" : "s"} missed ${x.count === 1 ? "its" : "their"} time`
      : `${s.title} finished${mins}${cost}`;
    postNotification(body, kind === "done", () => {
      if (kind === "missed") send("hv:schedules-missed", scheduleStore.list().filter((x2) => x2.missed).map((x2) => x2.id));
      else if (x.sessionId) send("hv:show-session", { sessionId: x.sessionId, workspaceId: s.workspaceId });
    });
  };

  const scheduler = new Scheduler(scheduleStore, {
    now: () => new Date(),
    workspaceExists: (ws) => workspaces.list().some((w) => normPath(w) === normPath(ws)),
    // §5.2: the sessions of a workspace share one working tree, so a run waits
    // for all of them — the same idle gate §29's git operations use.
    workspaceIdle: (ws) => sessionsOfWorkspace(index.list(), ws).every((s) => manager.get(s.id) === null || activity.isIdle(s.id)),
    sessionExists: (id) => !!index.get(id),
    createRunSession: async (s, title) => {
      await ensureDefaultModel();
      const meta = index.create(s.workspaceId);
      // titleSource "user": a run is named by its schedule, and the model's
      // title generator must never rewrite it — the sidebar groups runs by that
      // name and archivePreviousRun reads it to spot a rename.
      index.update(meta.id, { scheduleId: s.id, title, titleSource: "user", ...(s.model ? { model: s.model } : {}) });
      try {
        await startClient(index.get(meta.id)!, false);
      } catch (err) {
        index.remove(meta.id); // never spawned — don't leave a ghost row
        throw err;
      }
      sessionsChanged();
      return meta.id;
    },
    resumeSession: async (id) => {
      const meta = index.get(id);
      if (!meta) throw new Error("that session is gone");
      if (!manager.get(id)) await startClient(meta, !!meta.piSessionFile);
    },
    archivePreviousRun: async (s) => {
      const prev = [...s.runs].reverse().find((r) => r.sessionId && index.get(r.sessionId) && !index.get(r.sessionId)!.archived);
      const m = prev?.sessionId ? index.get(prev.sessionId) : undefined;
      if (!m || !prev) return;
      // §4.4: a run the user ADOPTED stays. Two tells, and both are facts we
      // already record — they prompted it themselves (promptSession only
      // touches lastUsedAt for a human) or they renamed it away from the title
      // the schedule gave it.
      const adopted = (!!m.lastUsedAt && m.lastUsedAt > prev.firedAt) || m.title !== runTitle(s.title, new Date(prev.firedAt));
      if (adopted) return;
      if (manager.get(m.id)) await endSession(m.id);
      index.update(m.id, { archived: true });
      sessionsChanged();
    },
    prompt: async (sessionId, text) => {
      await promptSession(sessionId, text, undefined, undefined, undefined, undefined, undefined, { source: "schedule" });
    },
    log: (type: ScheduleEventType, s, data) => {
      void log.append({
        type,
        workspaceId: s.workspaceId,
        sessionId: typeof data.sessionId === "string" ? data.sessionId : undefined,
        data: { scheduleId: s.id, title: s.title, ...data },
      });
    },
    notify: showScheduleNotification,
    changed: schedulesChanged,
  });

  /**
   * The tick (§5.3). Sixty seconds, no cron library and no job runner.
   *
   * `powerMonitor` resume matters because setInterval does not fire while the
   * Mac is asleep: without it, closing the lid on Friday means Monday's first
   * tick is whenever the timer next happens to land.
   */
  const scheduleTick = setInterval(() => void scheduler.tick().catch(() => {}), 60_000);
  app.on("will-quit", () => clearInterval(scheduleTick));
  const catchUpAndTick = (): void => {
    void scheduler
      .catchUp()
      .then((parked) => {
        if (parked.length) send("hv:schedules-missed", parked);
        return scheduler.tick();
      })
      .catch(() => { /* a scheduling failure must never take the app down */ });
  };
  powerMonitor.on("resume", catchUpAndTick);
  catchUpAndTick();

  /**
   * The drawer as the confirm step for `schedule_create` / `schedule_update`.
   *
   * The renderer SAVES through the ordinary `hv:schedule-save` handler and then
   * reports what happened, so main keeps exactly one write path — the drawer
   * opened by a tool and the drawer opened by a click are the same drawer.
   *
   * There is no timeout, on purpose: this is a permission-shaped question and
   * those never expire here. What does resolve it is every window going away,
   * since there is then nothing left that could ever answer.
   */
  const scheduleDrawerWaits = new Map<string, (r: { saved: Schedule } | { cancelled: true }) => void>();
  const requestScheduleDrawer = (req: {
    workspaceId: string;
    draft: Record<string, unknown>;
    existingId?: string;
    sessionId: string;
  }): Promise<{ saved: Schedule } | { cancelled: true }> =>
    new Promise((resolve) => {
      const requestId = randomUUID();
      scheduleDrawerWaits.set(requestId, resolve);
      if (windows.all().length === 0) {
        scheduleDrawerWaits.delete(requestId);
        resolve({ cancelled: true });
        return;
      }
      send("hv:schedule-drawer-request", { requestId, ...req });
    });
  ipcMain.on("hv:schedule-drawer-answer", (_e, requestId: string, res: { saved?: Schedule } | { cancelled?: boolean }) => {
    const done = scheduleDrawerWaits.get(requestId);
    if (!done) return;
    scheduleDrawerWaits.delete(requestId);
    done("saved" in res && res.saved ? { saved: res.saved } : { cancelled: true });
  });

  ipcMain.handle("hv:schedules-list", () => scheduleStore.list());

  ipcMain.handle("hv:schedule-save", (_e, input: Partial<NewSchedule> & { id?: string }, requestId?: string) => {
    const v = validateScheduleInput(input, workspaces.list());
    const s = input.id ? scheduleStore.update(input.id, editPatch(v), new Date()) : scheduleStore.create(v as NewSchedule, new Date());
    if (!s) throw new Error("That schedule no longer exists.");
    // §39: the agent's drawer saves through here too (it passes its requestId); the
    // agent path below counts and logs that one as `agent`. Page saves pass none.
    const agentDrawer = !!requestId && scheduleDrawerWaits.has(requestId);
    if (!input.id && !agentDrawer) track("schedule_created", scheduleParams(s, "page"));
    // docs-round #32: an agent-opened drawer saves through here too, and the
    // agent path logs that create or update itself as `source: "agent"`.
    if (!agentDrawer) {
      void log.append({
        type: input.id ? "schedule.update" : "schedule.create",
        workspaceId: s.workspaceId,
        data: { scheduleId: s.id, title: s.title, mode: s.mode, recurrence: humanRecurrence(s.repeat, s.at), source: "user" },
      });
    }
    schedulesChanged();
    return s;
  });

  ipcMain.handle("hv:schedule-delete", (_e, id: string) => {
    const s = scheduleStore.get(id);
    scheduleStore.remove(id);
    if (s) void log.append({ type: "schedule.delete", workspaceId: s.workspaceId, data: { scheduleId: id, title: s.title } });
    schedulesChanged();
  });

  ipcMain.handle("hv:schedule-missed-answer", async (_e, id: string, answer: "run" | "skip") => {
    if (answer !== "run" && answer !== "skip") throw new Error("Invalid answer");
    // "Run all" / "Skip all" are the renderer calling this per id, so main keeps
    // exactly ONE decision path.
    await scheduler.answerMissed(id, answer);
  });

  ipcMain.handle("hv:schedule-run-now", (_e, id: string) => scheduler.runNow(id));

  /** Each recorded run's cost, for the row's expanded history and its 30-day total. */
  ipcMain.handle("hv:schedule-run-costs", (_e, id: string) => {
    const s = scheduleStore.get(id);
    if (!s) return { perRun: {}, last30: null };
    const perRun: Record<string, number | null> = {};
    let last30: number | null = null;
    const since = Date.now() - 30 * 24 * 3600 * 1000;
    for (const r of s.runs) {
      if (!r.sessionId) continue;
      const c = r.costUsd ?? runCost(r.sessionId);
      perRun[r.sessionId] = c ?? null;
      if (c !== undefined && new Date(r.firedAt).getTime() >= since) last30 = (last30 ?? 0) + c;
    }
    return { perRun, last30 };
  });

  /**
   * "Open HappyVibe at login". Hidden in development rather than disabled: in
   * dev this would register the Electron binary itself, which is not the app
   * the user thinks they are launching at login. Hidden on Linux too
   * (docs-round #29): Electron's login items are macOS and Windows only, so the
   * switch would flip and do nothing.
   */
  ipcMain.handle("hv:login-item-get", () => {
    const available = app.isPackaged && platform.name !== "linux";
    return {
      available,
      openAtLogin: available ? app.getLoginItemSettings().openAtLogin : false,
    };
  });
  ipcMain.handle("hv:login-item-set", (_e, on: boolean) => {
    if (!app.isPackaged) throw new Error("Opening at login is only available in the installed app.");
    app.setLoginItemSettings({ openAtLogin: !!on });
  });

  ipcMain.handle("hv:archive-session", async (_e, sessionId: string, archived: boolean) => {
    // §17 round 12: archiving used to flip a flag and leave the child running —
    // a defect rather than a design, and half of why "how do I stop a session?"
    // had no answer. endSession also captures the final stats the §19 ledger
    // reads, so an archived session's spend is recorded rather than lost.
    if (archived && manager.get(sessionId)) await endSession(sessionId);
    // §17 round 30: archiving unpins (deleting removes the record, pin and all).
    index.update(sessionId, archived ? { archived, pinnedAt: undefined } : { archived });
    sessionsChanged();
  });

  // §17 round 30: the wand. The title's one-shot with a different prompt, on the same model,
  // logged the same way — and NOT gated on the AI-titles switch: that switch stops the call
  // that fires unasked, and this one fires only on a click.
  ipcMain.handle("hv:suggest-session-name", async (_e, sessionId: string): Promise<string | null> => {
    const meta = index.get(sessionId);
    if (!meta) return null;
    const digest = sessionDigest(readSessionFile(sessionDir(), meta.piSessionFile));
    if (!digest) return null;
    const task = getAssistantTasks().title;
    return suggestTitle(piRuntimeDir(), meta.workspaceId, digest, {
      model: task.model ?? resolveSpawnModel(meta.workspaceId, sessionId),
      append: task.append,
      env: { ...providerEnv(), PI_CODING_AGENT_DIR: agentDir() },
      onDone: oneShot("title", meta.workspaceId, sessionId),
    });
  });

  // §17 round 30: pin to the top of its project, or unpin. Not a use: lastUsedAt is untouched.
  ipcMain.handle("hv:pin-session", (_e, sessionId: string, pinned: boolean) => {
    if (!index.get(sessionId)) return;
    index.update(sessionId, { pinnedAt: pinned ? new Date().toISOString() : undefined });
    sessionsChanged();
  });

  // behavior (B2, additive): renderer passes "steer" | "followUp" while the
  // agent is busy — Pi errors on a bare prompt mid-stream without it.
  // images (W2.1, additive): RPC ImageContent[] built renderer-side (composer.ts).
  // mentions (F3, additive): workspace-relative paths of @file references. Main
  // assembles the hidden <file> context blocks (files.ts) and appends them to
  // the message the model sees; the raw msg is still used for the title/echo.
  /**
   * Sending a prompt, factored out of the IPC handler so §35's scheduler can
   * reach the SAME path a person's keystrokes take.
   *
   * Re-implementing it for scheduled runs was the obvious shortcut and the
   * wrong one: @file mentions, prompt-template expansion, document conversion,
   * the open-files block and the rewind snapshot all live in this body, and a
   * second copy would drift from it silently — a schedule whose `/review`
   * command stopped expanding would look like the model ignoring instructions.
   *
   * `source: "schedule"` is the one behavioural difference, and it is small on
   * purpose: see the two guards below.
   */
  const promptSession = async (
    sessionId: string,
    msg: string,
    behavior?: PromptBehavior,
    images?: PromptImage[],
    mentions?: string[],
    openFiles?: string[],
    documents?: string[],
    opts: { source?: "user" | "schedule" | "session" } = {},
  ): Promise<{ warnings: string[]; disposition: PromptDisposition }> => {
    const bySchedule = opts.source === "schedule";
    // §17 round 30: a session tool's prompt is, like a schedule's, not the user's — no touch,
    // no first-prompt title, and main draws the bubble. `bySchedule` keeps §39's meaning only.
    const byApp = bySchedule || opts.source === "session";
    if (behavior !== undefined && behavior !== "steer" && behavior !== "followUp") {
      throw new Error("Invalid prompt behavior");
    }
    if (images !== undefined) {
      const ok = Array.isArray(images) &&
        images.every((i) => i?.type === "image" && typeof i.data === "string" && typeof i.mimeType === "string");
      if (!ok) throw new Error("Invalid images payload");
    }
    if (mentions !== undefined && !(Array.isArray(mentions) && mentions.every((m) => typeof m === "string"))) {
      throw new Error("Invalid mentions payload");
    }
    if (openFiles !== undefined && !(Array.isArray(openFiles) && openFiles.every((m) => typeof m === "string"))) {
      throw new Error("Invalid openFiles payload");
    }
    if (documents !== undefined && !(Array.isArray(documents) && documents.every((m) => typeof m === "string"))) {
      throw new Error("Invalid documents payload");
    }
    // §10 round 28: a typed extension command never reaches Pi (slashGuard.ts). Before the
    // wake, so a refusal never boots a hibernated session.
    const refusal = slashRefusal(msg);
    if (refusal) throw new Error(refusal);
    let client = manager.get(sessionId) as PiClient | null;
    const meta = index.get(sessionId);
    if (!client) {
      // W1.3: prompting a hibernated (or otherwise stopped) session wakes it
      // transparently — the user is never blocked by our internal cap.
      if (!meta) throw new Error("Unknown session");
      client = await startClient(meta, !!meta.piSessionFile);
    }
    // Round 27: what main knew BEFORE this prompt. agent_start now marks busy too, so a turn Pi
    // started on its own (an async sub-agent result) counts — the renderer's flag can't see it yet.
    const wasBusy = activity.isBusy(sessionId);
    activity.prompted(sessionId);
    // The sidebar orders by last use, and prompting IS use. `touch` rather than
    // `update` so `updatedAt` keeps meaning "metadata changed" — see store.ts.
    //
    // §35: a SCHEDULE prompting its own run is not use. The field has to keep
    // meaning "the human touched this", because that is exactly what
    // archivePreviousRun reads to decide whether the user adopted a run and it
    // should therefore be left in the sidebar.
    if (!byApp) index.touch(sessionId);
    sessionsChanged();
    if (!byApp && meta?.titleSource === "fallback" && !firstPrompt.has(sessionId) && meta.title === "New session") {
      firstPrompt.set(sessionId, msg);
      index.update(sessionId, { title: truncateTitle(msg) }); // fallback until generation lands
      sessionsChanged();
    }
    let outgoing = msg;
    let warnings: string[] = [];
    // §31: a MENTIONED document (@report.docx, or a drag from the file tree) is
    // partitioned out of buildMentionBlocks, which is synchronous and would
    // report it as "binary". It converts below, on the same seam and under the
    // same shared cap — decision I, and the asymmetry it accepts is that a
    // mention shows no size chip, exactly as @file behaves for text today.
    const docMentions = (mentions ?? []).filter(isDocumentPath);
    const textMentions = (mentions ?? []).filter((m) => !isDocumentPath(m));
    if (textMentions.length && meta?.workspaceId) {
      // §24 × F3: a message Pi will expand as a prompt template must NOT carry
      // the inline <file> blocks. The template's `${ARGUMENTS}` captures
      // everything after the command name, so the blocks would be substituted
      // into the middle of the prompt — inlined, markdown-mangled, and then read
      // AGAIN because the template says to read the path. Rewrite each mention
      // to its workspace-relative path instead and let the command do its job.
      // Skills are deliberately excluded (they APPEND args, so blocks already
      // land correctly) — see commandMentions.ts.
      if (willExpand(msg, activePromptTemplateEntries(meta.workspaceId, worktrees.projectOf(meta.workspaceId)))) {
        outgoing = inlineMentionPaths(msg, textMentions);
        if (outgoing !== msg) {
          if (typedByOutgoing.size > 64) typedByOutgoing.clear();
          typedByOutgoing.set(outgoing, msg);
        }
      } else {
        const { blocks, warnings: w } = buildMentionBlocks(roots(), meta.workspaceId, textMentions);
        if (blocks) outgoing = `${msg}\n\n${blocks}`;
        warnings = w;
      }
    }
    // §31: attached documents (absolute paths from the composer chips) and
    // mentioned ones convert here, after the mention blocks and under the SAME
    // shared cap — `used` is what those blocks already spent (decision E).
    //
    // A prompt-template expansion gets none: `${ARGUMENTS}` would substitute a
    // whole document into the middle of the generated prompt, which is the very
    // thing the mention branch above rewrites paths to avoid. Say so rather
    // than silently dropping them.
    {
      const docPaths = [
        ...(documents ?? []),
        ...(meta?.workspaceId ? docMentions.map((rel) => path.resolve(meta.workspaceId!, rel)) : []),
      ];
      if (docPaths.length) {
        // Ask the SAME question the mention branch asks, directly. Inferring it
        // from `typedByOutgoing` looked equivalent and was not: that map is only
        // written when a mention was actually rewritten, so a template command
        // carrying a document and no mentions would have fallen through here and
        // injected the blocks it exists to keep out.
        const expands = !!meta?.workspaceId && willExpand(msg, activePromptTemplateEntries(meta.workspaceId, worktrees.projectOf(meta.workspaceId)));
        if (expands) {
          warnings = [...warnings, "Documents are not attached to a prompt-template command — send them in a plain message."];
        } else {
          const hasVision = await sessionCanSeeImages(meta?.workspaceId, sessionId);
          const { blocks, warnings: dw } = await buildDocumentBlocks(docPaths, {
            runtimeDir: piRuntimeDir(),
            hasVision,
            used: outgoing.length - msg.length,
          });
          if (blocks) outgoing = `${outgoing}\n\n${blocks}`;
          warnings = [...warnings, ...dw];
        }
      }
    }
    // Round 11: which files the user has open, PATHS ONLY, appended after any
    // mention blocks. Sent only when the set CHANGED since this session's last
    // prompt — otherwise every turn would carry its own snapshot and turn 1's
    // stale list would sit in context beside turn 5's. The newest block is
    // therefore always the current one.
    //
    // §26 part 2: the terminals THIS session started ride the same seam under
    // the same toggle — one setting, one answer, disclosed in its description.
    // It is what lets an agent still find a dev server it opened three
    // compactions ago; with the toggle off it will lose track of one.
    if (getOpenFilesContext()) {
      if (openFiles && openFilesChanged(lastOpenFiles.get(sessionId), openFiles)) {
        const block = buildOpenFilesBlock(openFiles);
        if (block) outgoing = `${outgoing}\n\n${block}`;
        lastOpenFiles.set(sessionId, [...openFiles]);
      }
      // The block is sorted, so an unchanged set renders byte-identically and
      // the change check is a plain string compare (openFilesChanged's trick).
      const terms = agentTerminals.buildOpenTerminalsBlock(sessionId);
      if (terms && terms !== lastOpenTerminals.get(sessionId)) {
        outgoing = `${outgoing}\n\n${terms}`;
        lastOpenTerminals.set(sessionId, terms);
      }
      // §28: the same seam, one line, for the browser pane this session owns —
      // the URL and its state, never page content. Content is what get_text is
      // for, on request; injecting it every turn would be a page-sized tax.
      const browserBlock = agentBrowsers.buildOpenBrowserBlock(sessionId);
      if (browserBlock && browserBlock !== lastOpenBrowser.get(sessionId)) {
        outgoing = `${outgoing}\n\n${browserBlock}`;
        lastOpenBrowser.set(sessionId, browserBlock);
      }
    }
    // §9 rewind: the snapshot a rewind to THIS message restores to. A capture
    // failure must never block the prompt.
    //
    // Round 27: "steer" is now on EVERY send (Pi ignores it when idle), so the
    // guard reads MAIN's busy knowledge instead of the renderer's guess, and a
    // snapshot taken for a message Pi then QUEUES is discarded below.
    //
    // A message joining a running turn gets NO snapshot, and NOT as an oversight: it
    // means the agent is mid-turn BY DEFINITION, so captureSnapshot would copy
    // files while a write tool is running, record torn content, and a later
    // restore would write that torn content back. Non-steer prompts are safe
    // precisely because the agent is idle. Do not lift this guard without
    // coordinating the capture against in-flight tool calls.
    //
    // Consequence for a rewind anchored at a steer: stamps are the turn's FIRST
    // toolCallId, so if that call ran BEFORE the steer arrived, its `pre` is not
    // in the rewind tail and findRestoreTarget lands on a LATER turn's snapshot
    // (restores LESS than asked) or on nothing at all. The confirm dialog
    // reports the "nothing" case and disables Rewind when that is the whole
    // outcome (ChatView rewind confirm).
    //
    // The capture runs on the snapshot worker and this message WAITS for it
    // (up to SNAPSHOT_BUDGET_MS.pre): it is the state before the turn, so it
    // must be complete before Pi can write a file. Past the budget the message
    // goes without one. A message sent meanwhile to the same session waits for
    // this capture too (`pendingPre`), so it cannot reach Pi first.
    let snap: { seq: number } | null = null;
    const ahead = pendingPre.get(sessionId);
    if (!wasBusy && meta?.workspaceId && fileRewindOn(meta.workspaceId)) {
      const capture = snapshotHost.capture(
        { root: snapshotDir(), sessionId, roots: roots(), workspaceId: meta.workspaceId, kind: "pre", now: new Date().toISOString() },
        SNAPSHOT_BUDGET_MS.pre,
      ).catch((e: unknown) => {
        void log.append({
          type: "rewind.capture_failed", sessionId, workspaceId: meta.workspaceId,
          data: { error: e instanceof Error ? e.message : String(e) },
        });
        return null;
      });
      pendingPre.set(sessionId, capture);
      snap = await capture;
      if (pendingPre.get(sessionId) === capture) pendingPre.delete(sessionId);
    } else if (ahead) {
      await ahead;
    }
    // §35: when the turn started, for the run's duration. Set for every prompt
    // so a user-prompted run is measured the same way.
    turnStartedAt.set(sessionId, Date.now());
    // §39 D19: a turn a schedule started is marked, never dropped; and a
    // schedule run starting is when `session_opened` "scheduled" is counted
    // (new or reused session alike).
    // A steer or follow-up sent mid-turn joins that turn; it never restarts it.
    const startedHere = !turns.isBusy(sessionId) && startsTurn(msg);
    if (startedHere) turns.start(sessionId, bySchedule);
    if (bySchedule) {
      const ws = meta?.workspaceId;
      track("session_opened", { kind: "scheduled", inWorktree: !!ws && worktrees.projectOf(ws) !== ws });
    }
    // §35: a prompt MAIN sent has no composer behind it, so nothing has drawn
    // the user's message — the renderer only ever appends one for its own send
    // or for a queue delivery. Without this a scheduled run's transcript opens
    // straight into the reply, and the restore that would have filled it in is
    // refused by the "don't clobber a live conversation" guard.
    //
    // Pushed BEFORE the send so it cannot land after the first streamed token,
    // and it carries the TYPED text rather than `outgoing`: the user sees what
    // they wrote, exactly as the composer shows it.
    // §17 round 30: a session tool's follow-up to a BUSY session is queued by Pi, and the
    // renderer draws a queued message on delivery — drawing it here too would show it twice.
    if (bySchedule || (byApp && !wasBusy)) send("hv:session-prompted", { sessionId, text: msg });
    // Round 27: never refused for "already processing" — Pi ignores streamingBehavior when
    // idle, and its disposition says what it did. A follow-up keeps its own behavior.
    // §39: a prompt that started no turn of its own must not leave one open.
    const undo = (): void => {
      if (startedHere) turns.discard(sessionId);
      if (snap) void snapshotHost.discard(snapshotDir(), sessionId, snap.seq).catch(() => {});
    };
    let out;
    try {
      out = promptOutcome(await client.send(promptCommand(outgoing, behavior ?? "steer", images)));
    } catch (err) {
      undo();
      activity.restoreBusy(sessionId, wasBusy);
      throw err;
    }
    if (!out.ok) {
      undo();
      activity.restoreBusy(sessionId, wasBusy);
      throw new Error(describePromptRefusal(out.error));
    }
    // Queued: it joins the running turn — no turn of its own, and its snapshot was mid-turn.
    if (out.disposition === "queued") undo();
    // Handled: an extension command took it — no run started, so nothing will clear busy.
    if (out.disposition === "handled") {
      undo();
      activity.restoreBusy(sessionId, wasBusy);
    }
    // The composer guessed "busy" and sent a steer, but Pi started a turn: nothing drew the bubble.
    if (behavior === "steer" && out.disposition === "started" && !byApp) send("hv:session-prompted", { sessionId, text: msg });
    return { warnings, disposition: out.disposition };
  };

  // ── §17 round 30: the session tools ─────────────────────────────────────
  //
  // Every rule lives here and in sessionTools.ts, never in the bridge: the bridge has no idea
  // which project a session belongs to. Scope = the caller's project and its worktrees.

  /** The caller's project, minus the caller — the only sessions any tool can see. */
  const sessionPool = (caller: SessionMeta): SessionMeta[] =>
    index.list().filter((s) => s.id !== caller.id && inProject((p) => normPath(worktrees.projectOf(p)), caller, s));

  const stateOf = (id: string): SessionState =>
    sessionState({ busy: activity.isBusy(id), pending: pendingUi.counts(UTILITY)[id] ?? 0, alive: !!manager.get(id) });

  /**
   * Create a session in the caller's own folder, titled by the tool, with the caller's model and
   * thinking overrides (a fork's inheritance), and send it the prompt. A failure after the
   * create removes it — no ghost row.
   */
  const startSession = async (caller: SessionMeta, e: { title: string; prompt: string; pin: boolean }): Promise<SessionMeta> => {
    await ensureDefaultModel();
    return startSessionWith(
      {
        create: (ws) => index.create(ws),
        update: (id, patch) => void index.update(id, patch),
        start: async (meta) => {
          await startClient(meta, false);
          sessionsChanged();
        },
        prompt: async (id, text) => {
          await promptSession(id, text, undefined, undefined, undefined, undefined, undefined, { source: "session" });
        },
        discard: (id) => discardSession(id, "stop"),
        get: (id) => index.get(id),
      },
      caller,
      e,
    );
  };

  /** Starts each caller has in flight — booting, not yet busy — counted against the running cap. */
  const startsInFlight = new Map<string, number>();

  /** One session-tool envelope → the string the model reads. Errors start `ERROR:` and say what to do. */
  const answerSessionTool = async (callerId: string, env: SessionEnvelope): Promise<string> => {
    const caller = index.get(callerId);
    if (!caller) return "ERROR: this session is gone.";
    // No nesting. The spawn already withholds the tools (builtinsForSession); this is the second layer.
    if (caller.startedBy && (env.kind === "hv.session-start" || env.kind === "hv.session-send")) {
      return "ERROR: a session started by another session cannot start or message sessions. Tell the user they can do it themselves.";
    }
    const pool = sessionPool(caller);
    const target = (ref: string): SessionMeta | string => {
      if (ref.trim().toLowerCase() === caller.id.toLowerCase() || (ref.trim().length >= 8 && caller.id.startsWith(ref.trim().toLowerCase()))) {
        return "That is this session. Use find_sessions to pick another one.";
      }
      const r = resolveRef(ref, pool);
      return "meta" in r ? r.meta : r.error;
    };
    switch (env.kind) {
      case "hv.session-find": {
        const live = pool.filter((s) => !s.archived);
        const q = env.query;
        const byTitle = q ? live.filter((s) => contentMatches(s.title, q) || s.title.toLowerCase().includes(q.toLowerCase())) : live;
        const order = (a: SessionMeta, b: SessionMeta): number => (b.lastUsedAt ?? b.updatedAt).localeCompare(a.lastUsedAt ?? a.updatedAt);
        byTitle.sort(order);
        // Content search only for what the titles left room for — prefiltered, async, stopping early.
        const rest = q && byTitle.length < env.limit
          ? await searchSessions(live.filter((s) => !byTitle.includes(s)).sort(order), q, env.limit - byTitle.length, {
              readRaw: async (s) => {
                const f = sessionFilePath(sessionDir(), s.piSessionFile);
                return f ? fs.promises.readFile(f, "utf8").catch(() => null) : null;
              },
              textOf: entriesText,
            })
          : [];
        const hits = [...byTitle, ...rest].slice(0, env.limit);
        return renderFind(hits.map((s) => ({
          meta: s,
          state: stateOf(s.id),
          ...(normPath(s.workspaceId) !== normPath(worktrees.projectOf(s.workspaceId)) ? { worktree: `worktree ${path.basename(s.workspaceId)}` } : {}),
        })));
      }
      case "hv.session-open": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        if (env.pin) index.update(t.id, { pinnedAt: t.pinnedAt ?? new Date().toISOString() });
        sessionsChanged();
        send("hv:show-session", { sessionId: t.id, workspaceId: t.workspaceId });
        return `Opened “${t.title}” for the user${env.pin ? " and pinned it" : ""}. Nothing was sent to it.`;
      }
      case "hv.session-pin": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        const archived = archivedRefusal(caller, t);
        if (archived) return `ERROR: ${archived}`;
        index.update(t.id, { pinnedAt: env.pinned ? (t.pinnedAt ?? new Date().toISOString()) : undefined });
        sessionsChanged();
        return env.pinned ? `Pinned “${t.title}” to the top of the project.` : `Unpinned “${t.title}”.`;
      }
      case "hv.session-start": {
        // Pi runs tool calls in parallel: a start still booting is not busy yet, so starts in
        // flight count too — reserved BEFORE the first await, released in finally.
        const running = index.list().filter((s) => s.startedBy === caller.id && activity.isBusy(s.id)).length;
        const inFlight = startsInFlight.get(caller.id) ?? 0;
        const refusal = capRefusal(running + inFlight, getSessionsMaxRunning());
        if (refusal) return `ERROR: ${refusal}`;
        startsInFlight.set(caller.id, inFlight + 1);
        try {
          const made = await startSession(caller, env);
          return startedAnswer(made.title, made.id);
        } finally {
          const left = (startsInFlight.get(caller.id) ?? 1) - 1;
          if (left > 0) startsInFlight.set(caller.id, left);
          else startsInFlight.delete(caller.id);
        }
      }
      case "hv.session-send": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        const archived = archivedRefusal(caller, t);
        if (archived) return `ERROR: ${archived}`;
        await promptSession(t.id, provenance("sent", caller.title, env.message), "followUp", undefined, undefined, undefined, undefined, { source: "session" });
        // Re-read: a parallel send from the same caller may have written it since `caller` was read.
        const sentTo = index.get(caller.id)?.sentTo ?? [];
        if (!sentTo.includes(t.id)) index.update(caller.id, { sentTo: [...sentTo, t.id] });
        return sentAnswer(t.title);
      }
      case "hv.session-status": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        const level = access("status", caller, t);
        if (level !== "full" && level !== "sent") return `ERROR: ${level}`;
        const last = lastAssistantText(readSessionFile(sessionDir(), t.piSessionFile));
        return renderStatus(
          { meta: t, state: stateOf(t.id), lastReply: last.text, ...(last.error ? { error: last.error } : {}), ...(level === "full" ? { costUsd: runCost(t.id) } : {}) },
          level,
        );
      }
      case "hv.session-read": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        const level = access("read", caller, t);
        if (level !== "full") return `ERROR: ${level}`;
        return renderTranscriptPage(allItems(readSessionFile(sessionDir(), t.piSessionFile)), env.before, env.limit);
      }
      case "hv.session-rename": {
        const t = target(env.ref);
        if (typeof t === "string") return `ERROR: ${t}`;
        const level = access("rename", caller, t);
        if (level !== "full") return `ERROR: ${level}`;
        index.update(t.id, { title: env.title, titleSource: "user" });
        sessionsChanged();
        return `Renamed it “${env.title}”.`;
      }
    }
  };

  ipcMain.handle("hv:sessions-max-get", () => getSessionsMaxRunning());
  ipcMain.handle("hv:sessions-max-set", (_e, n: unknown) => setSessionsMaxRunning(n));

  ipcMain.handle(
    "hv:prompt-session",
    async (
      _e,
      sessionId: string,
      msg: string,
      behavior?: PromptBehavior,
      images?: PromptImage[],
      mentions?: string[],
      openFiles?: string[],
      documents?: string[],
    ) => {
      // §39: the session-scoped bypass switch is a slash command — counted once
      // it ran, and only when it changed something.
      const dangerous = /^\/hv-dangerous (on|off)$/.exec(String(msg).trim());
      const result = await promptSession(sessionId, msg, behavior, images, mentions, openFiles, documents);
      if (dangerous) {
        const on = dangerous[1] === "on";
        if ((sessionBypass.get(sessionId) ?? false) !== on) track("bypass_changed", { on, scope: "session" });
        sessionBypass.set(sessionId, on);
      }
      return result;
    },
  );

  // §13 round 27: the Images row — whether it can work, and the priced models.
  ipcMain.handle("hv:image-settings", () => ({
    available: openRouterReady(),
    model: resolveImageModel(IMAGE_MODELS, getImageModel()),
    models: IMAGE_MODELS,
  }));
  ipcMain.handle("hv:image-model-set", async (_e, id: string) => {
    if (!IMAGE_MODELS.some((m) => m.id === id)) throw new Error("Not an image model HappyVibe offers");
    setImageModel(id);
    scheduleRuntimeReload("tools", "global", null);
    await restartUtility();
  });

  // §7 round 27: take every queued message back. Pi's answer names exactly what it cleared,
  // which is how the renderer tells a cleared text from one Pi delivered at the same moment.
  ipcMain.handle("hv:clear-queue", async (_e, sessionId: string) => {
    const client = manager.get(sessionId) as PiClient | null;
    if (!client) return { steering: [], followUp: [] };
    return clearedTexts(await client.send({ type: "clear_queue" }));
  });

  ipcMain.handle("hv:abort-session", async (_e, sessionId: string) => {
    await (manager.get(sessionId) as PiClient | null)?.send({ type: "abort" });
  });

  // Per-call cost ledger. Read from Pi's own session file rather than
  // get_messages: that RPC returns the LIVE context, so a compaction would drop
  // calls the user was already billed for. The file is what get_session_stats
  // sums, so the pill and the drill-in can never disagree. See calls.ts.
  // Returns the total alongside the calls so the sum is computed ONCE, by the
  // unit-tested ledgerTotal — a renderer-side re-sum would be mirrored logic
  // free to drift from the list it labels.
  ipcMain.handle("hv:get-session-calls", async (_e, sessionId: string) => {
    const meta = index.get(sessionId);
    // Which providers are flat-subscription rather than per-token. Resolved here
    // because it depends on key configuration (no anthropic key ⇒ the Claude
    // subscription is what paid), which calls.ts stays pure of.
    const plans = planProvidersFor(providerKeyStatus());
    // A child's path does not carry the agent name; the delegation rows are the
    // only durable record of it. Read once per open — this is a click, not a tick.
    const agents = agentByFileFrom(await log.read({ sessionId }));
    const calls = (meta && sessionCalls(sessionDir(), meta.piSessionFile, plans, agents, meta.forkedFrom?.at)) || [];
    return { calls, total: ledgerTotal(calls) };
  });

  // §9 rewind file rollback. HUMAN-ONLY by construction: these are IPC handlers
  // with no tool, no bridge command and no model-reachable path — the same
  // invariant as the plan-mode power transitions.
  // Both run on the snapshot worker (snapshotHost.ts): each walks the workspace.
  ipcMain.handle("hv:rewind-preview", async (_e, sessionId: string, toolCallIds: string[]) => {
    const meta = index.get(sessionId);
    if (!meta?.workspaceId) return null;
    return snapshotHost.preview(snapshotDir(), sessionId, roots(), meta.workspaceId, toolCallIds);
  });

  ipcMain.handle("hv:rewind-restore", async (_e, sessionId: string, toolCallIds: string[]) => {
    const meta = index.get(sessionId);
    if (!meta?.workspaceId) return null;
    const hit = await snapshotHost.restore(
      snapshotDir(), sessionId, roots(), meta.workspaceId, toolCallIds, new Date().toISOString(),
    );
    if (!hit) return null;
    const { result } = hit;
    void log.append({
      type: "rewind.restore",
      sessionId,
      workspaceId: meta.workspaceId,
      data: {
        who: "human",
        seq: hit.seq,
        restored: result.restored.length,
        deleted: result.deleted.length,
        stale: result.stale,
        notCaptured: result.notCaptured,
      },
    });
    return result;
  });

  // getStats(sessionId?) — the optional sessionId is the additive B1 extension.
  // Only feeds the context gauge (App.tsx selStats → contextUsage / tokens fallback), where a fork's
  // copied history IS in its context — so Pi's totals are right here; spend comes from the ledger.
  ipcMain.handle("hv:get-stats", async (_e, sessionId?: string) => {
    const client = sessionId ? (manager.get(sessionId) as PiClient | null) : null;
    if (!client) return null;
    try {
      return (await client.send({ type: "get_session_stats" })).data ?? null;
    } catch {
      return null;
    }
  });

  // ── B5: context visibility ─────────────────────────────────────────
  // All three ride the RPC prompt channel as fire-and-forget /hv-context*
  // bridge commands; the hv.context notify streams back through hv:ui-request
  // (B4 hv.dangerous pattern). The renderer parses it — never opens the modal.
  const contextCmd = (sessionId: string, message: string): void => {
    void (manager.get(sessionId) as PiClient | null)?.send({ type: "prompt", message }).catch(() => {});
  };
  ipcMain.handle("hv:context-snapshot", (_e, sessionId: string) => contextCmd(sessionId, "/hv-context"));
  ipcMain.handle("hv:context-remove", (_e, sessionId: string, keys: string[]) =>
    contextCmd(sessionId, `/hv-context-remove ${keys.join(",")}`));
  ipcMain.handle("hv:context-restore", (_e, sessionId: string, keys: string[]) =>
    contextCmd(sessionId, `/hv-context-restore ${keys.join(",")}`));
  ipcMain.handle("hv:compact-session", (_e, sessionId: string) => {
    const client = manager.get(sessionId) as PiClient | null;
    if (!client) throw new Error("Session is not active");
    // Fire the compact RPC; compaction_start/end stream back as pi-events.
    void client.send({ type: "compact" }).catch(() => {});
  });

  // ── §23 Plan Mode: renderer-driven transitions ────────────────────────────
  // All power-granting transitions (implement, exit, reopen) live here — the
  // model can never invoke them (there is no plan_off tool), per the invariant.
  const planCmd = (sessionId: string, message: string): void => {
    void (manager.get(sessionId) as PiClient | null)?.send({ type: "prompt", message }).catch(() => {});
  };
  // Aborts a mid-turn session before flipping plan mode off, so no half-planning
  // turn survives with restored tools (the "must be idle" rule, like rewind).
  const abortIfBusy = async (sessionId: string): Promise<void> => {
    if (!activity.isIdle(sessionId)) {
      await (manager.get(sessionId) as PiClient | null)?.send({ type: "abort" }).catch(() => {});
    }
  };

  // Enter/leave plan mode (composer toggle). Abort a running turn in BOTH
  // directions first: flipping plan mode must never stack `/hv-plan on|off`
  // behind (or race) a live turn. Enabling mid-turn used to skip the abort, so
  // clicking Plan while implementing left the on/off commands queued behind the
  // turn — they interleaved with the abort and wedged the session busy.
  // Root-cause gate: /hv-plan is registered in the bridge only when the global
  // Plan-mode toggle is on (happyvibe-bridge.ts). Sending it while the toggle
  // is off falls through Pi's unregistered-command path as a literal user
  // message to the model — so every caller here (set/implement/discard) must
  // bail before calling planCmd, not just the renderer chip that happens to be
  // the one the reviewer clicked.
  const requirePlanEnabled = (): void => {
    if (!getBuiltinTools().plan) throw new Error("Plan mode is disabled");
  };
  ipcMain.handle("hv:plan-set", async (_e, sessionId: string, enabled: boolean) => {
    requirePlanEnabled();
    if (!index.get(sessionId)) throw new Error("Unknown session");
    await abortIfBusy(sessionId);
    planCmd(sessionId, `/hv-plan ${enabled ? "on" : "off"}`);
  });

  // Implement: exit plan mode, restore tools, hand the plan file to a normal
  // turn. Optional per-implementation model override (the reasonable-model nudge).
  ipcMain.handle(
    "hv:plan-implement",
    async (_e, sessionId: string, relPath: string, model?: { provider: string; modelId: string } | null) => {
      requirePlanEnabled();
      const meta = index.get(sessionId);
      if (!meta?.workspaceId) throw new Error("Unknown session");
      const wsId = meta.workspaceId;
      // §23 round 7: the baseline "Revert implementation" restores to. Labelled,
      // so the per-session cap never evicts it. Best-effort — a snapshot failure
      // must never block Implement — and on the snapshot worker, with the same
      // budget and the same rule as a message's capture: complete before the turn.
      if (fileRewindOn(wsId)) {
        const capture = snapshotHost.capture(
          { root: snapshotDir(), sessionId, roots: roots(), workspaceId: wsId, kind: "pre", now: new Date().toISOString(), label: "implement" },
          SNAPSHOT_BUDGET_MS.pre,
        ).catch(() => null); // never block the handoff
        pendingPre.set(sessionId, capture);
        await capture;
        if (pendingPre.get(sessionId) === capture) pendingPre.delete(sessionId);
      }
      const client = manager.get(sessionId) as PiClient | null;
      if (model && typeof model.provider === "string" && typeof model.modelId === "string") {
        index.update(sessionId, { model });
        sessionsChanged();
        await client?.send({ type: "set_model", provider: model.provider, modelId: model.modelId }).catch(() => {});
      }
      let parsed: Awaited<ReturnType<typeof setPlanStatus>> | null = null;
      try {
        parsed = await setPlanStatus(roots(), wsId, relPath, "implementing", new Date().toISOString());
      } catch { /* file may have been removed; proceed to hand off anyway */ }
      planCmd(sessionId, "/hv-plan off");
      const busy = !activity.isIdle(sessionId);
      // Deliberately states no MODE. This message lives in the conversation
      // forever, and mode is state that changes underneath it: when the user
      // re-entered Plan Mode for a SECOND plan, the model found this turn more
      // recent than the (correctly injected) read-only system prompt and
      // reasoned "I'm in normal mode now, not plan mode" — verbatim, measured
      // 2026-08-16. Describe the WORK, never the mode; the mode is enforced by
      // gatePlanCall and re-stated in the system prompt every single turn.
      const msg =
        `The user approved this plan for implementation. Execute the approved plan in ${relPath}. ` +
        `Keep the plan file in sync with your progress AS YOU GO: the moment you finish a task, ` +
        `use the edit tool on ${relPath} to change that task's "- [ ]" to "- [x]" (do this immediately ` +
        `after each task, not all at the end). Keep the implementation scoped to the plan, and if reality ` +
        `differs materially, edit the plan to match. When every task is done and the plan's Verification ` +
        `section passes, call plan_status_update with status "implemented".`;
      await client?.send(promptCommand(msg, busy ? "followUp" : undefined)).catch(() => {});
      activity.prompted(sessionId);
      void log.append({ type: "plan.implement", sessionId, workspaceId: wsId, data: { path: relPath } });
      if (parsed) send("hv:plan-changed", { workspaceId: wsId, path: relPath, status: parsed.status, done: parsed.done, total: parsed.total });
    }
  );

  // Discard: leave plan mode; the plan file stays on disk (the user's artifact).
  ipcMain.handle("hv:plan-discard", async (_e, sessionId: string) => {
    requirePlanEnabled();
    const meta = index.get(sessionId);
    if (!meta) throw new Error("Unknown session");
    await abortIfBusy(sessionId);
    planCmd(sessionId, "/hv-plan off");
    void log.append({ type: "plan.exit", sessionId, workspaceId: meta.workspaceId, data: { discard: true } });
  });

  // Human status override (mark implemented / cancelled / reopen→implementing).
  ipcMain.handle("hv:plan-status", async (_e, sessionId: string, relPath: string, status: PlanStatus) => {
    const meta = index.get(sessionId);
    if (!meta?.workspaceId) throw new Error("Unknown session");
    const parsed = await setPlanStatus(roots(), meta.workspaceId, relPath, status, new Date().toISOString());
    void log.append({ type: "plan.status", sessionId, workspaceId: meta.workspaceId, data: { path: relPath, status, who: "human" } });
    send("hv:plan-changed", { workspaceId: meta.workspaceId, path: relPath, status: parsed.status, done: parsed.done, total: parsed.total });
  });

  // §23 round 7: roll the workspace back to the Implement baseline. Human-only,
  // like every other power transition in this block. Files changed since the
  // agent touched them are left alone by the same stale-check rewind uses.
  ipcMain.handle("hv:plan-revert", async (_e, sessionId: string) => {
    const meta = index.get(sessionId);
    if (!meta?.workspaceId) return null;
    const result = await snapshotHost.revertImplement(
      snapshotDir(), sessionId, roots(), meta.workspaceId, new Date().toISOString(),
    );
    if (!result) return null;
    void log.append({
      type: "plan.revert", sessionId, workspaceId: meta.workspaceId,
      data: {
        who: "human", restored: result.restored.length,
        deleted: result.deleted.length, stale: result.stale,
      },
    });
    return result;
  });

  // Payload field must match docs/validation/d1.md — select permission response uses { value: <choice string> }
  ipcMain.on("hv:respond-permission", (_e, id: string, choice: string) => {
    const owner = uiOwners.get(id);
    uiOwners.delete(id);
    // §7 round 23: only one window was shown this prompt, but the others are
    // counting it. Tell them all it is answered, then re-publish the counts.
    send("hv:ui-resolved", { id });
    clearPending(id);
    // §39: the audit row the bridge writes next has no wait time; answers
    // arrive in order per session, so a FIFO pairs each with its row.
    const shown = promptShownAt.get(id);
    promptShownAt.delete(id);
    if (shown !== undefined && owner && owner !== UTILITY) {
      const q = answeredWaits.get(owner) ?? [];
      q.push(Date.now() - shown.at);
      answeredWaits.set(owner, q);
    }
    if (owner && owner !== UTILITY) {
      activity.promptClosed(owner);
      drainPendingReload(owner); // prompt closed → session may be idle now
    }
    clientFor(owner)?.respondUi(id, { value: choice });
  });

  // ── B3: providers & onboarding ────────────────────────────────────
  // input/select responses use { value }; null → { cancelled: true } (rpc-mode.js).
  ipcMain.on("hv:respond-input", (_e, id: string, value: string | null) => {
    promptShownAt.delete(id); // §39: only permission answers are timed
    const owner = uiOwners.get(id);
    uiOwners.delete(id);
    send("hv:ui-resolved", { id });
    clearPending(id);
    clientFor(owner)?.respondUi(id, value === null ? { cancelled: true } : { value });
  });

  // §22 kit: the context-window read that picks the kit preset must see the default
  // model, and every door (and a local runner found at boot, which never passes
  // through providersChanged) announces itself BEFORE ensureDefaultModel has set it.
  // Free when a default exists; swallows failure, so it always resolves (null = unknown).
  ipcMain.handle("hv:ensure-default-model", async () => {
    await ensureDefaultModel();
    return getDefaultModel();
  });
  ipcMain.handle("hv:get-providers", () => {
    const status = providerKeyStatus();
    return {
      // The generated catalog (2026-08-29): `featured` decides which cards sit
      // above the "More providers…" search, `modelCount` is what the search rows
      // show. Both come from Pi's own registry — see providerCatalog.generated.ts.
      byok: PROVIDER_CATALOG.map((p) => ({
        id: p.id,
        label: p.label,
        source: status[p.id],
        featured: (FEATURED_PROVIDER_IDS as readonly string[]).includes(p.id),
        modelCount: p.modelCount,
      })),
      // The sign-in list travels the same way the key list does. It used to be
      // hardcoded a SECOND time in ModelsView, and adding a provider to one copy
      // left the other behind — main owns it now, the renderer just renders it.
      oauth: OAUTH_PROVIDERS,
      defaultModel: getDefaultModel(),
      // §16: the set BOTH sides filter model refs with (see resolveSpawnModel).
      knownProviders: knownProviders(),
    };
  });
  ipcMain.handle("hv:set-provider-key", async (_e, provider: string, key: string) => {
    if (!isByokProvider(provider)) throw new Error(`Unknown provider: ${provider}`);
    setProviderKey(provider, key);
    if (key.trim()) track("provider_connected", { provider: modelParams(provider, "").provider, method: "api_key", providerCount: providerCount() });
    // The probe INFORMS, it never blocks: the key is already saved above. A
    // provider that answers 401 to a model listing but works for completions
    // would otherwise lock the user out of a key that is fine.
    const probe = await probeProviderKey(provider, key);
    // Keys ride spawn env: the utility client respawns now; running chat
    // sessions keep their env until their next spawn (never yanked mid-turn).
    await restartUtility();
    providersChanged();
    return probe;
  });
  ipcMain.handle("hv:remove-provider-key", async (_e, provider: string) => {
    if (!isByokProvider(provider)) throw new Error(`Unknown provider: ${provider}`);
    removeProviderKey(provider);
    await restartUtility();
    providersChanged();
  });

  // OAuth over RPC: fire-and-forget /hv-* bridge commands. The prompt promise
  // only resolves when the whole login flow ends, so never await it here —
  // progress/results stream back as hv.auth ui-requests.
  ipcMain.handle("hv:auth-login", async (_e, provider: string) => {
    const c = await ensureUtility();
    void c.send({ type: "prompt", message: `/hv-login ${provider}` }).catch(() => {});
  });
  ipcMain.handle("hv:auth-login-cancel", (_e, provider: string) => {
    void utility?.send({ type: "prompt", message: `/hv-login-cancel ${provider}` }).catch(() => {});
  });
  ipcMain.handle("hv:auth-logout", async (_e, provider: string) => {
    const c = await ensureUtility();
    void c.send({ type: "prompt", message: `/hv-logout ${provider}` }).catch(() => {});
  });
  ipcMain.handle("hv:auth-status", async () => {
    await requestAuthStatus();
  });
  // Round 11: the state main already holds, so a page mounting after a sign-in
  // renders it immediately instead of waiting for a notify that already fired.
  ipcMain.handle("hv:auth-state", () => authState);

  ipcMain.handle("hv:detect-ollama", () => detectOllama());
  // The other two local runners (2026-08-29). Same probe the spawn path uses,
  // so the page and the model picker cannot disagree about what is running.
  ipcMain.handle("hv:detect-local-runners", async () =>
    (await Promise.all(
      LOCAL_RUNNERS.map(async (r) => ({ id: r.id, label: r.label, ...(await detectLocalRunner(r)) })),
    )).filter((r) => r.running && r.models.length > 0));

  // §16 (2026-07-30): user-defined OpenAI-compatible endpoints. Secrets never
  // reach models.json — the file references $HV_CUSTOM_<ID>_KEY and the value
  // rides the spawn env (config.ts providerEnv).
  ipcMain.handle("hv:get-custom-endpoints", () => ({
    endpoints: listCustomEndpoints(),
    keyStatus: customKeyStatus(),
  }));

  // The renderer sends a DRAFT; main owns providerKey and auth so a renderer bug
  // cannot produce a hijacking key or an unusable env reference.
  ipcMain.handle(
    "hv:save-custom-endpoint",
    async (_e, draft: { id: string; label: string; baseUrl: string; preset: CustomEndpoint["preset"]; models: CustomEndpoint["models"] }, key?: string) => {
      const endpoint: CustomEndpoint = {
        id: draft.id,
        providerKey: providerKeyFor(draft.id),
        label: draft.label,
        // Trailing slash would make Pi request …/v1//chat/completions even
        // though the /models probe (which strips it) verified fine.
        baseUrl: draft.baseUrl.trim().replace(/\/+$/, ""),
        preset: draft.preset,
        // No key → a placeholder, NOT an env reference. Pi hides every model of
        // a provider whose apiKey env var is unresolvable, so "leave blank if
        // the server needs none" (vLLM/LM Studio/llama.cpp) would otherwise
        // save successfully and then expose nothing.
        auth: key ? { kind: "env" } : { kind: "placeholder", value: "none" },
        models: draft.models,
      };
      const problem = validateEndpoint(endpoint, listCustomEndpoints().map((x) => x.id));
      if (problem) throw new Error(problem);
      saveCustomEndpoint(endpoint, key);
      track("provider_connected", { provider: "custom", method: "custom_endpoint", providerCount: providerCount() });
      // NOT swallowed, and rolled back: config.json is already written, so a
      // models.json failure (EACCES/ENOSPC) would otherwise leave Settings
      // showing an endpoint — with its key injected on every spawn — that Pi
      // has no provider entry for.
      try {
        await syncModelsJson(agentDir(), listCustomEndpoints());
      } catch (err) {
        removeCustomEndpoint(endpoint.id);
        throw err;
      }
      await restartUtility();
      providersChanged();
    },
  );

  ipcMain.handle("hv:remove-custom-endpoint", async (_e, id: string) => {
    removeCustomEndpoint(id);
    await syncModelsJson(agentDir(), listCustomEndpoints());
    // Sessions pinned to its models are NOT respawned (that would be a lie —
    // hv:session-reloading means grants reset). providersChanged refetches the
    // model list; dropUnknownProvider then shows the tier it fell back to.
    await restartUtility();
    providersChanged();
  });

  ipcMain.handle("hv:fetch-endpoint-models", (_e, baseUrl: string, key?: string) => {
    // Same scheme check as the save path — the asymmetry was free to fix.
    if (!/^https?:\/\//.test(baseUrl)) {
      return { ok: false, models: [], error: "Base URL must start with http:// or https://" };
    }
    return fetchEndpointModels(baseUrl, key);
  });

  // ── B4: permission rules, audit, badge ─────────────────────────────
  const readRules = (): RulesFile => {
    try {
      return parseRulesFile(fs.readFileSync(rulesFile(), "utf8"));
    } catch {
      return EMPTY_RULES; // missing or corrupt → empty (bridge behaves the same)
    }
  };

  // Sanitize through the same parser the bridge uses (malformed rules never hit
  // disk), persist, then broadcast reload to every live Pi (fire-and-forget
  // slash command, B3 pattern).
  const writeRulesAndReload = (rules: RulesFile): RulesFile => {
    const clean = parseRulesFile(JSON.stringify(rules));
    fs.writeFileSync(rulesFile(), JSON.stringify(clean, null, 2));
    for (const id of manager.activeIds()) {
      void (manager.get(id) as PiClient | null)?.send({ type: "prompt", message: "/hv-rules-reload" }).catch(() => {});
    }
    void utility?.send({ type: "prompt", message: "/hv-rules-reload" }).catch(() => {});
    return clean;
  };

  ipcMain.handle("hv:get-rules", () => readRules());

  // Round 29: when each rule last decided a call (ruleUsage.ts), for the Permissions page.
  ipcMain.handle("hv:rules-last-decided", async () =>
    lastDecidedByScope(readRules(), (await log.read({ type: "permission.decision" })) as never, normPath));

  ipcMain.handle("hv:set-rules", (_e, rules: RulesFile) => writeRulesAndReload(rules));

  // Round 3 #13: one-click persistent grant from the permission prompt.
  // "Allow for Workspace" (workspace set) / "Always allow" (workspace null)
  // append a tool-layer allow rule at the matching scope. ponytail: tool-layer
  // granularity for V1; add command-pattern grants later if asked.
  ipcMain.handle("hv:add-permission-rule", (_e, workspace: string | null, tool: string, commands?: string[]) => {
    const rules = readRules();
    const list = workspace ? (rules.workspaces[workspace] ??= []) : rules.global;
    // Round 29: escaped, and command rules on a shell prompt (grantRules, hv-rules.ts).
    for (const add of grantRules(tool, Array.isArray(commands) ? commands.filter((c) => typeof c === "string" && c) : undefined)) {
      if (!list.some((r) => r.layer === add.layer && r.pattern === add.pattern && r.action === add.action)) list.push(add);
    }
    return writeRulesAndReload(rules);
  });

  // Settings "test a call" preview — the SAME pure engine the bridge runs.
  // §4 Windows round: which shell the agent actually got, re-probed per call so
  // installing Git for Windows takes effect on the next session with no restart.
  ipcMain.handle("hv:agent-shell", () => platform.agentShell());
  ipcMain.handle("hv:terminal-shells", () => ({
    default: platform.terminalShell(),
    found: platform.detectedShells(),
  }));

  ipcMain.handle("hv:eval-rules", (_e, workspaceId: string, tool: string, input: Record<string, unknown>) =>
    // caseInsensitivePaths from the platform seam, so the preview answers exactly what
    // the bridge will answer — a preview that disagrees with the gate is worse than none.
    evaluate(readRules(), {
      tool, input, workspace: workspaceId, caseInsensitivePaths: platform.isWindows,
      fileRewind: resolveFileRewind(worktrees.projectOf(workspaceId)),
    }));

  // ── §28 Embedded browser: the renderer's half ──────────────────────────────
  // Bounds and visibility are the whole cost of choosing WebContentsView: the
  // view composites OVER the DOM, so the renderer measures its placeholder and
  // main moves the view. `hv:browser-visible false` is also what makes the
  // permission modal win — BrowserTab hides the view whenever an overlay is up.
  ipcMain.handle("hv:browser-create", (_e, workspaceId: string) => browsers.create(workspaceId));
  ipcMain.handle("hv:browser-bounds", (e, id: string, b: { x: number; y: number; width: number; height: number }) => {
    // Round to whole device pixels: a fractional bound leaves a hairline of the
    // renderer showing through at the seam.
    //
    // §7 round 23: the SENDER's window owns the pane from here on — a moved tab
    // re-parents on its new window's first bounds report, so there is no
    // separate move message that could disagree about where the page belongs.
    browsers.setBounds(id, {
      x: Math.round(b.x), y: Math.round(b.y),
      width: Math.max(0, Math.round(b.width)), height: Math.max(0, Math.round(b.height)),
    }, ownerOf(e));
  });
  ipcMain.handle("hv:browser-visible", (_e, id: string, visible: boolean) => browsers.setVisible(id, visible));
  // origin "user": typing a URL IS consent (§28) — no prompt, still logged.
  //
  // The SCHEME is resolved in the renderer now (browserError.resolveTypedUrl):
  // a bare `localhost:3000` gets http, the public web gets https, and a scheme
  // we do not open is NAMED rather than prefixed into nonsense. Main keeps the
  // hard refusal, which is a guard and not a guess.
  ipcMain.handle("hv:browser-navigate", (_e, id: string, url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    browsers.navigate(id, url, "user");
    void log.append({ type: "browser.nav", data: { browserId: id, url, origin: "user" } });
  });
  ipcMain.handle("hv:browser-allow-blocked", (_e, id: string) => {
    const info = browsers.get(id);
    void log.append({ type: "browser.allow", data: { browserId: id, host: info?.blockedHost } });
    browsers.allowBlocked(id);
  });
  ipcMain.handle("hv:browser-back", (_e, id: string) => browsers.goBack(id));
  ipcMain.handle("hv:browser-forward", (_e, id: string) => browsers.goForward(id));
  ipcMain.handle("hv:browser-reload", (_e, id: string) => browsers.reload(id));
  ipcMain.handle("hv:browser-close", (_e, id: string) => {
    browsers.destroy(id);
    agentBrowsers.forgetBrowser(id);
  });
  // §28 picker: blocking by design — it resolves when the user clicks or cancels.
  ipcMain.handle("hv:browser-pick", (_e, id: string) => browsers.pick(id));
  ipcMain.handle("hv:browser-pick-cancel", (_e, id: string) => browsers.cancelPick(id));
  ipcMain.handle("hv:browser-list", (_e, workspaceId?: string) => browsers.list(workspaceId));
  ipcMain.handle("hv:browser-get", (_e, id: string) => browsers.get(id));
  // §28: what makes the persistent partition reversible (All Tools → Browser).
  ipcMain.handle("hv:browser-clear-data", () => browsers.clearData());

  // Round 3 #14: persistent "bypass all permissions". Resolved bypass is applied
  // live to affected sessions via /hv-dangerous (idempotent) and re-applied on
  // every respawn through HV_BYPASS (spawnOpts). Changing a persistent setting
  // overrides any manual /hv-dangerous toggle on the affected sessions.
  const applyBypassLive = (id: string): void => {
    const ws = index.get(id)?.workspaceId ?? null;
    // §29 worktrees: a session's root may be a worktree, whose bypass is its
    // project's — the same resolution spawnOpts does, so the live toggle and
    // the next respawn cannot disagree.
    const on = resolveBypass(ws ? worktrees.projectOf(ws) : null);
    sessionBypass.set(id, on); // §39: what the session now runs, so its next "Turn off" is measured against it
    void (manager.get(id) as PiClient | null)?.send({ type: "prompt", message: `/hv-dangerous ${on ? "on" : "off"}` }).catch(() => {});
  };
  // Appearance › Density: stored, then pushed to every window — one app, one density.
  ipcMain.handle("hv:set-density", (_e, d: unknown) => {
    if (!isDensity(d)) return;
    setDensity(d);
    send("hv:density-changed", d);
  });
  // Appearance › Theme: stored, handed to Electron (menus, dialogs, scrollbars, and the
  // renderer's prefers-color-scheme follow it), then pushed to every window.
  ipcMain.handle("hv:set-color-scheme", (_e, s: unknown) => {
    if (!isColorScheme(s)) return;
    setColorScheme(s);
    nativeTheme.themeSource = s;
    const bg = WINDOW_BACKGROUND[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
    for (const w of windows.all()) if (!w.isDestroyed()) w.setBackgroundColor(bg);
    send("hv:color-scheme-changed", s);
  });
  // §9 round 28: one global switch. Written to Pi's settings.json for every later spawn, and sent
  // live (Pi persists the same key itself, so the two can't disagree).
  ipcMain.handle("hv:get-auto-compaction", () => getAutoCompaction());
  ipcMain.handle("hv:set-auto-compaction", (_e, on: boolean) => {
    setAutoCompaction(!!on);
    try {
      writePiCompactionSetting();
    } catch (e) {
      console.warn("[hv] compaction setting write failed:", e);
    }
    for (const id of manager.activeIds()) void (manager.get(id) as PiClient | null)?.send({ type: "set_auto_compaction", enabled: !!on }).catch(() => {});
  });
  ipcMain.handle("hv:get-global-bypass", () => getGlobalBypass());
  ipcMain.handle("hv:set-global-bypass", (_e, on: boolean) => {
    setGlobalBypass(on);
    track("bypass_changed", { on: !!on, scope: "global" });
    // Only sessions that inherit the global default (no explicit workspace override).
    for (const id of manager.activeIds()) {
      const ws = index.get(id)?.workspaceId ?? null;
      // A worktree root never carries an override of its own: read its project's.
      if (!ws || getWorkspaceBypass(worktrees.projectOf(ws)) === null) applyBypassLive(id);
    }
  });
  ipcMain.handle("hv:get-workspace-bypass", (_e, workspace: string) => getWorkspaceBypass(workspace));
  ipcMain.handle("hv:set-workspace-bypass", (_e, workspace: string, on: boolean | null) => {
    setWorkspaceBypass(workspace, on);
    if (on !== null) track("bypass_changed", { on: !!on, scope: "workspace" });
    for (const id of manager.activeIds()) {
      // §29: a worktree session's workspaceId is the worktree root; its bypass is its project's.
      if (worktrees.projectOf(index.get(id)?.workspaceId ?? "") === workspace) applyBypassLive(id);
    }
  });

  // §9: Rewind's copy of the files. Captures read it per message; the bridge reads it at
  // spawn (an edit is a safe default only while it can be undone), so affected sessions
  // respawn when idle — the same reload pass as the tool switches.
  // Only the sessions whose resolved value can have changed: a global change skips
  // workspaces with their own override; a worktree session follows its project (§29).
  const reloadForFileRewind = (affects: (project: string) => boolean): void => {
    const seen = new Set<string>();
    for (const id of manager.activeIds()) {
      const ws = index.get(id)?.workspaceId;
      if (!ws || seen.has(ws) || !affects(worktrees.projectOf(ws))) continue;
      seen.add(ws);
      scheduleRuntimeReload("fileRewind", "workspace", ws);
    }
  };
  ipcMain.handle("hv:get-global-file-rewind", () => getGlobalFileRewind());
  ipcMain.handle("hv:set-global-file-rewind", (_e, on: boolean) => {
    setGlobalFileRewind(!!on);
    reloadForFileRewind((project) => getWorkspaceFileRewind(project) === null);
  });
  ipcMain.handle("hv:get-workspace-file-rewind", (_e, workspace: string) => getWorkspaceFileRewind(workspace));
  ipcMain.handle("hv:set-workspace-file-rewind", (_e, workspace: string, on: boolean | null) => {
    setWorkspaceFileRewind(workspace, on === null ? null : !!on);
    reloadForFileRewind((project) => project === workspace);
  });

  // §13 round 6: global on/off for built-in custom tools (plan mode, ask_user).
  // Takes effect at next spawn only — reuse the existing debounced, idle-only,
  // resume-preserving reload path (same mechanism as MCP/skills config changes).
  ipcMain.handle("hv:builtins-get", () => getBuiltinTools());
  ipcMain.handle("hv:builtins-set", async (_e, t: Parameters<typeof setBuiltinTools>[0]) => {
    const prev = getBuiltinTools() as Record<string, unknown>;
    for (const [k, v] of Object.entries(t)) {
      if (typeof v === "boolean" && prev[k] !== v) track("builtin_toggled", { item: k, kind: "builtin_tool", on: v });
    }
    setBuiltinTools(t);
    scheduleRuntimeReload("tools", "global", null);
    // §13 round 26: with no session open, Agent tools asks the utility client, which reads the
    // switches only at its spawn — restart it like a key change, or the page lists stale tools.
    await restartUtility();
  });
  // §32: the web service. Main reads it PER CALL, so a change applies to the
  // next tool call with no respawn — the row says so. Test is the only call
  // main ever makes that no tool asked for, which is why it is a button and
  // not a boot probe (the keychain-at-boot rule, one privacy notch over).
  // §39: UI-only first uses (file editor, git panel, a user terminal, voice,
  // a document). Deduped HERE, per session, so two windows showing one
  // session send one event.
  ipcMain.on("hv:usage-feature", (_e, sessionId: string, feature: string) => {
    if (typeof sessionId === "string" && typeof feature === "string") trackFeature(sessionId, feature, "user");
  });
  ipcMain.handle("hv:web-service-get", () => getWebService());
  ipcMain.handle("hv:web-service-set", (_e, p: { mode: "default" | "custom"; baseUrl?: string; key?: string | null }) => {
    setWebService(p);
  });
  ipcMain.handle("hv:web-service-test", async (_e, p: { baseUrl?: string; key?: string }) => {
    // An unsaved URL is testable: the row lets you check before committing.
    const svc = p?.baseUrl
      ? { baseUrl: p.baseUrl.trim().replace(/\/+$/, ""), ...(p.key ? { key: p.key } : {}) }
      : resolveWebServiceForCall();
    if ("error" in svc) return { ok: false as const, reason: svc.error };
    return webProbe(svc, AbortSignal.timeout(10_000));
  });
  // Extended prompt-cache retention. Deliberately NO live reload: the only gain
  // is a longer cache TTL on later turns, which is not worth respawning live
  // sessions for (a respawn resets their grants + dangerous mode). Next spawn.
  // Privacy round (2026-10-09): one state for every window. Usage statistics, crash
  // reports and the update check keep their own setters (each has a side effect in
  // an Electron-only module); these four are config plus, for remote config, the seam.
  const PRIVACY_SET_HERE: SwitchKey[] = ["feedback", "sessionPulse", "remoteConfig", "modelList"];
  const privacyState = (): PrivacyState => ({
    on: Object.fromEntries(SWITCH_KEYS.map((k) => [k, getSwitch(k)])) as Record<SwitchKey, boolean>,
    locked: lockedKeys(process.env),
  });
  ipcMain.handle("hv:privacy-get", () => privacyState());
  ipcMain.handle("hv:privacy-set", (_e, key: SwitchKey, on: boolean) => {
    if (!PRIVACY_SET_HERE.includes(key) || lockedByEnv(key, process.env)) return privacyState();
    setSwitch(key, !!on);
    if (key === "remoteConfig") applyRemoteConfigSwitch(!!on);
    const s = privacyState();
    windows.broadcast("hv:privacy-changed", s);
    return s;
  });
  ipcMain.handle("hv:get-long-cache", () => getLongCache());
  ipcMain.handle("hv:set-long-cache", (_e, on: boolean) => setLongCache(!!on));
  // Round 11: open-files context. Global and ON by default (§9).
  ipcMain.handle("hv:get-open-files-context", () => getOpenFilesContext());
  ipcMain.handle("hv:set-open-files-context", (_e, on: boolean) => setOpenFilesContext(!!on));


  // Round 8: keyboard-shortcut overrides. Stored whole; the renderer merges
  // them with the defaults (shortcuts.ts), so main stays ignorant of the action list.
  ipcMain.handle("hv:get-shortcuts", () => getShortcuts());
  ipcMain.handle("hv:set-shortcuts", (_e, map: Record<string, string>) => setShortcuts(map ?? {}));

  // ── §26 Terminals ──────────────────────────────────────────────────────────
  // No permission gate anywhere in this block, deliberately: permissions gate
  // the AGENT, not the human (§26). Part 2 is where the gate comes back.
  ipcMain.handle("hv:term-create", (_e, ws: string, cols?: number, rows?: number) => {
    // cwd comes from the REGISTRY, never from the renderer's string — the same
    // posture every other fs entry point in this file takes.
    const known = roots().find((p) => normPath(p) === normPath(String(ws)));
    if (!known) throw new Error("Unknown workspace");
    const settings = getTerminalSettings();
    const info = terminals.create(known, known, settings, cols ?? 80, rows ?? 24);
    // ONE entry, on open. Not per command and not per keystroke: the audit
    // trail should not be silent about the existence of a shell, and should
    // not pretend to be a keylogger either (§26).
    void log.append({
      type: "terminal.open",
      workspaceId: known,
      data: { terminalId: info.id, shell: settings.shellPath ?? platform.terminalShell() },
    });
    return info;
  });
  ipcMain.handle("hv:term-input", (_e, id: string, data: string) => {
    const d = String(data);
    // §26 part 2: main is the only place that sees BOTH writers, which is what
    // makes the interleave hold possible at all — an agent-terminal card and a
    // workspace tab route their keystrokes through this one handler. Still
    // ungated: permissions gate the agent, not the human.
    agentTerminals.noteUserInput(id, d);
    terminals.write(id, d);
  });
  ipcMain.handle("hv:term-resize", (_e, id: string, cols: number, rows: number) =>
    terminals.resize(id, cols, rows),
  );
  ipcMain.handle("hv:term-close", (_e, id: string) => terminals.kill(id));
  // §7 round 12: a user title beats the foreground poll; "" restores it.
  ipcMain.handle("hv:term-rename", (_e, id: string, title: string) => terminals.rename(id, title));
  ipcMain.handle("hv:term-list", (_e, ws?: string) => terminals.list(ws));
  ipcMain.handle("hv:term-snapshot", (_e, id: string) => terminals.snapshot(id));
  // §26 part 2: the RENDERED grid as plain text — the agent-terminal card's
  // collapsed tail. It exists because the first version accumulated raw PTY
  // bytes in the renderer and stripped CSI escapes with a regex, which left
  // control characters behind: zsh's line editor writes `s`, a backspace, then
  // rewrites, so `sleep 600` was displayed as `ssleep 600`. That is precisely
  // the failure §26 built the headless mirror to avoid — one buffer, more
  // readers, never a second parser.
  ipcMain.handle("hv:term-text", (_e, id: string, lines?: number) =>
    terminals.readText(id, Math.min(Math.max(1, Math.floor(lines ?? 3)), 200)),
  );
  ipcMain.handle("hv:term-foreground", (_e, id: string) => terminals.foreground(id));
  ipcMain.handle("hv:get-terminal-settings", () => getTerminalSettings());
  ipcMain.handle("hv:set-terminal-settings", (_e, s: Record<string, unknown>) =>
    setTerminalSettings(s ?? {}),
  );

  // §27: voice input. The model download and the inference child both live in
  // main — the renderer's CSP is `default-src 'self'` with no `connect-src`,
  // so downloading here sidesteps it rather than weakening it.
  ipcMain.handle("hv:voice-status", () => voiceStatus());
  ipcMain.handle("hv:voice-download", () => {
    // Deliberately not awaited: §3.2's download must not block the app — the
    // user keeps typing, and the mic activates when it finishes.
    void startVoiceDownload();
    return voiceStatus();
  });
  ipcMain.handle("hv:voice-cancel-download", () => {
    cancelVoiceDownload();
    return voiceStatus();
  });
  ipcMain.handle("hv:voice-remove-model", () => {
    removeVoiceModel();
    return voiceStatus();
  });
  ipcMain.handle("hv:get-voice-settings", () => getVoiceSettings());
  ipcMain.handle("hv:set-voice-settings", (_e, s: Record<string, unknown>) =>
    setVoiceSettings(s ?? {}),
  );
  /**
   * §8.3. The renderer must NEVER call getUserMedia without asking this first.
   * Chromium on macOS resolves getUserMedia with a live track that produces
   * nothing but zeros when TCC has not granted access — for dictation that is
   * the worst failure available: not an error the user can act on, but a
   * silent empty transcript.
   */
  // §27 + §4 Windows round: Electron answers getMediaAccessStatus on darwin AND
  // win32 — so a Windows user whose privacy toggle is off gets the same guidance as a
  // Mac user, instead of a level meter that reads zero with nothing explaining why.
  // docs-round #11: Linux has no such permission at all. "granted" there claimed a check
  // that never ran; "not-needed" is what is true, and capture treats it like "granted".
  const HAS_MIC_API = platform.name === "darwin" || platform.name === "win32";
  ipcMain.handle("hv:voice-mic-status", () =>
    HAS_MIC_API ? systemPreferences.getMediaAccessStatus("microphone") : "not-needed",
  );
  ipcMain.handle("hv:voice-ask-mic", async () => {
    if (!HAS_MIC_API) return true;
    if (systemPreferences.getMediaAccessStatus("microphone") !== "not-determined") {
      return systemPreferences.getMediaAccessStatus("microphone") === "granted";
    }
    // askForMediaAccess is darwin-only. Windows has no prompt to raise: permission
    // lives in Settings, which is what hv:voice-open-mic-settings opens.
    return platform.name === "darwin" ? systemPreferences.askForMediaAccess("microphone") : false;
  });
  ipcMain.handle("hv:voice-open-mic-settings", () => {
    if (platform.name === "win32") {
      void shell.openExternal("ms-settings:privacy-microphone");
      return;
    }
    if (platform.name !== "darwin") return;
    // The pane identifier changed with System Settings (macOS 13+), and the old
    // one FAILS SOFTLY: `com.apple.preference.security` still launches Settings
    // but the ?Privacy_Microphone anchor is dropped, so you land on the Privacy
    // & Security overview — a page with no app list on it at all. The user reads
    // that as "the app is not in the list" and there is nothing to grant.
    // The ExtensionKit id is the one that actually scrolls to Microphone:
    //   /System/Library/ExtensionKit/Extensions/SecurityPrivacyExtension.appex
    const modern = Number(process.getSystemVersion().split(".")[0]) >= 13;
    void shell.openExternal(
      modern
        ? "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Microphone"
        : "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    );
  });
  ipcMain.handle("hv:voice-transcribe", async (_e, pcm: Int16Array) => {
    // The transcript is returned and nothing else: §11 forbids it reaching the
    // EventLog, the audit log or any analytics surface. A dictated prompt is
    // recorded exactly as a typed one is, and there is no separate voice trail.
    const samples = pcm instanceof Int16Array ? pcm : new Int16Array(pcm ?? []);
    if (samples.length === 0) return "";
    return voiceHost.transcribe(samples);
  });

  // §26/§7 round 23: the tab layout and the per-window chrome, stored opaquely
  // — the renderer validates and prunes on restore (layoutPersist.ts), so main
  // still never learns what a tab is. What changed is the ADDRESSEE: each
  // window writes only its own record, because one shared record meant two
  // windows last-write-wins over each other's tabs. Reading is not a handler at
  // all any more — a window is handed its record at boot (index.ts).
  ipcMain.handle("hv:set-window-tabs", (e, tabsByWs: Record<string, unknown>) => {
    const w = windows.bySender(e.sender);
    if (!w) return;
    const rec = windows.record(w.id) as WindowRecord;
    windows.setRecord(w.id, { ...rec, tabsByWs: tabsByWs ?? {} });
    persistLayout();
  });
  ipcMain.handle("hv:set-window-ui", (e, ui: Record<string, string>) => {
    const w = windows.bySender(e.sender);
    if (!w) return;
    const rec = windows.record(w.id) as WindowRecord;
    windows.setRecord(w.id, { ...rec, ui: ui ?? {} });
    persistLayout();
  });
  /**
   * §7 round 23 — closing a window closes its tabs, exactly as ⌘W on each would.
   *
   * A SESSION keeps running (round 11: tab lifecycle and session lifecycle are
   * separate, and hibernation still owns when a Pi stops). A TERMINAL dies with
   * its tab, as §26 decided — unless the agent has claimed it, because that one
   * is not the human's tab to close and killing it would fail the turn reading
   * from it. A BROWSER pane is destroyed, as §28 decided: nothing is running
   * and nothing is unsaved.
   *
   * And the record must leave the file, or the next launch reopens a phantom
   * window holding tabs the user closed. `records()` already excludes it — this
   * is what makes something write the file at that moment.
   */
  windows.setOnClosed((_id, _record, holds) => {
    for (const t of holds.terminals) if (!agentTerminals.isClaimed(t)) terminals.kill(t);
    for (const b of holds.browsers) browsers.destroy(b);
    persistLayout();
  });

  // Read-only display of a built-in tool's prompt body (§13 round 6) — the UI
  // shows this verbatim and offers only an append, never an override.
  ipcMain.handle("hv:builtin-prompt", (_e, name: string) => {
    if (name === "plan") return { text: buildPlanPrompt("", undefined, undefined, getBuiltinTools().askUser) };
    // §26: the Terminal group's resting cost is the steer line PLUS three tool
    // schemas, so showing only the steer line would understate what turning it
    // off saves. Descriptions come from the bridge's own registrations.
    if (name === "terminal") return { text: buildTerminalPrompt() };
    // §33: the resting cost is the policy PLUS the two index blocks PLUS three tool schemas, so
    // showing the policy alone would understate what turning memory off saves. The indexes are
    // shown as PLACEHOLDERS, not as this machine's actual memories: the panel is a read-only
    // view of the prompt shape, and pasting the user's own memories into a settings page they
    // did not ask to see them on is a different feature (the Memory page is that).
    if (name === "memory") return { text: buildMemoryPrompt(getBuiltinTools().memoryAppend) };
    return { text: "" };
  });

  /**
   * §19 (2026-08-30) — "AI autofill": the three model calls the app makes
   * without a session. Same read-only-prompt-plus-append contract as
   * hv:builtin-prompt right above, deliberately: it is PRD §13 round 6's rule,
   * inherited rather than re-decided.
   *
   * The prompt is served as a TEMPLATE, not as a prompt built from empty input.
   * The two git prompts do not exist until there is a diff, and a prompt
   * rendered from an empty diff would be a DIFFERENT string from the one that
   * actually runs — which is precisely the misreport this page exists to end.
   * So the substitution points are named in the text and explained in `note`.
   */
  ipcMain.handle("hv:assistant-task-prompt", (_e, id: AssistantTaskId) => {
    if (id === "title") {
      return {
        text: buildTitlePrompt("<your first message in the session>"),
        note: "Your first message is inserted where it says so above, trimmed to 500 characters.",
      };
    }
    if (id === "commit-message") {
      return {
        text: buildDraftPrompt(
          { diff: "<your changes, as a diff>", files: [], recentSubjects: ["<your last 20 commit subjects>"] },
          DEFAULT_DIFF_BUDGET,
        ),
        note: "Your diff and your recent commit subjects are inserted where they say so above. A diff over ~24,000 characters degrades to a file list plus the head of each change, so a large commit still drafts something honest.",
      };
    }
    if (id === "pr-draft") {
      return {
        text: buildPrPrompt(
          {
            commits: ["<the commits on this branch>"],
            diff: "<this branch's diff against its base>",
            branch: "<your branch>",
            base: "<the base branch>",
          },
          DEFAULT_DIFF_BUDGET,
        ),
        note: "Your branch's commits and its diff against the base are inserted where they say so above.",
      };
    }
    return { text: "", note: "" };
  });

  ipcMain.handle("hv:assistant-tasks-get", () => getAssistantTasks());
  ipcMain.handle("hv:assistant-task-set", (_e, id: AssistantTaskId, patch: Partial<AssistantTask>) => {
    setAssistantTask(id, patch);
    if (patch.model) track("model_changed", { ...modelParams(patch.model.provider, patch.model.modelId), scope: "autofill" });
    return getAssistantTasks();
  });

  /**
   * Round 15: the audit page reads BOTH kinds of row — permission decisions and
   * the app's own one-shot model calls (§19: titles, the commit message, the
   * PR draft). They belong on the same page because the
   * question the user asked is one question: "what has run, and did I see it?"
   * Sorted by timestamp so the two interleave honestly rather than appearing as
   * two lists that happen to share a screen.
   */
  ipcMain.handle("hv:read-audit", async (_e, filter?: { sessionId?: string; workspaceId?: string }) => {
    /**
     * §29 worktrees: the page's workspace picker has one row per PROJECT, and a
     * session in a worktree is work on that project — so its rows belong under
     * it. Widened here and narrowed once below rather than per read: `log.read`
     * matches one exact workspaceId and there are seven calls.
     */
    const wsKeys = filter?.workspaceId
      ? new Set([filter.workspaceId, ...worktrees.of(filter.workspaceId).map((w) => w.path)].map(normPath))
      : null;
    const scoped = filter ? { ...filter, workspaceId: undefined } : undefined;
    const [decisions, oneShots, excluded, ...memory] = await Promise.all([
      log.read({ type: "permission.decision", ...scoped }),
      log.read({ type: "assistant.oneshot", ...scoped }),
      // §19: a model the app is silently NOT using is the third thing this page
      // answers for — it is neither a decision nor a call, but it IS something
      // the app did on the user's behalf.
      log.read({ type: "model.excluded", ...scoped }),
      // §33: what the agent remembered, recalled, forgot or was refused, plus your own edits
      // and imports. Read per type, because `log.read` filters on an exact type — a prefix
      // match would be a second filter idiom in a file that has exactly one.
      ...MEMORY_EVENT_TYPES.map((t) => log.read({ type: t, ...scoped })),
    ]);
    // §34: a feedback submission is the fourth thing this page answers for — not a
    // decision and not a model call, but something that LEFT the machine on the
    // user's say-so, which is exactly what an audit log is for.
    const feedback = await log.read({ type: "feedback.sent", ...scoped });
    // §37: a crash report is the fifth thing this page answers for, and the
    // only one that left WITHOUT a click — which is precisely why it is here.
    const crashes = await log.read({ type: "crash.sent", ...scoped });
    // §35 (docs-round #7): what each schedule did. Written since §35 shipped and never read
    // until now, so the page's Schedules choice was always empty. Per type, like memory.
    const schedules = await Promise.all(SCHEDULE_EVENT_TYPES.map((t) => log.read({ type: t, ...scoped })));
    // §29 (docs-round #31): the git actions you took. `auditGit` writes them as human actions
    // for exactly this page, which never read them back.
    const git = await log.read({ type: "git.action", ...scoped });
    return [...decisions, ...oneShots, ...excluded, ...memory.flat(), ...feedback, ...crashes, ...schedules.flat(), ...git]
      // A row with no workspace never matched a workspace filter before either.
      .filter((e) => !wsKeys || (e.workspaceId != null && wsKeys.has(normPath(e.workspaceId))))
      .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  });

  // ── B7: local analytics (read + aggregate in main, never leaves the machine) ──
  ipcMain.handle("hv:get-analytics", async (_e, filter?: AnalyticsFilter) => {
    // Round 11: money comes from the ledger, not from `stats.cost`, so Stats and
    // the per-session cost pill are the same arithmetic with the same policy —
    // plan spend excluded, unknown prices flagged. Resolved once per call
    // because planProvidersFor depends on which keys are configured.
    const plans = planProvidersFor(providerKeyStatus());
    // §29 worktrees: a worktree's cost is the project's cost — one row per
    // project in Stats, the same rule the audit page's picker follows. Remapped
    // before aggregation so every breakdown keyed on workspaceId agrees.
    const events = (await log.read()).map((e) => {
      const parent = e.workspaceId ? worktrees.parentOf(e.workspaceId) : null;
      return parent ? { ...e, workspaceId: parent } : e;
    });
    const agents = agentByFileFrom(events);
    const readCalls = (sessionId: string): ApiCall[] | null => {
      const meta = index.get(sessionId);
      if (!meta) return null; // no meta ⇒ we cannot price it ⇒ unknown, not $0
      // The SAME function the session pill uses, so Stats cannot drift from it —
      // that drift is exactly what round 11 fixed, and sub-agent rows would
      // otherwise reintroduce it one surface later.
      return sessionCalls(sessionDir(), meta.piSessionFile, plans, agents, meta.forkedFrom?.at);
    };
    return aggregate(events, filter ?? {}, readCalls);
  });

  // B7 onboarding: "seen the wow-flow" flag lives in config (userData). Shown
  // once, and once only — there is no re-open path (§22 round 17).
  ipcMain.handle("hv:get-onboarding-seen", () => getOnboardingSeen());
  ipcMain.handle("hv:set-onboarding-seen", (_e, seen: boolean) => setOnboardingSeen(!!seen));

  // §36 — the star nudge. Global, not per-workspace: whether this person has
  // been asked for a star is a fact about the person, not about a folder.
  ipcMain.handle("hv:get-star-nudge", () => getStarNudgeUntil());
  ipcMain.handle("hv:snooze-star-nudge", (_e, days: number) => snoozeStarNudge(Number(days)));

  // ── §34 Collect feedback ───────────────────────────────────────────────────
  /**
   * Resolved ONCE per app run: the channel is a build fact plus the environment
   * at launch, and re-reading it per call would let the two surfaces disagree.
   * A null config is the whole "no key ⇒ no surface" rule (§20) — the renderer
   * asks `hv:feedback-info` at boot and mounts neither the icon nor the pulse.
   */
  // `!app.isPackaged` IS `is.dev` from @electron-toolkit/utils, inlined: importing
  // that package here pulls `electron` in as CommonJS and breaks every test that
  // imports ipc.ts under vitest (three of them, measured).
  const feedbackCfg = resolveFeedbackConfig(process.env, !app.isPackaged);
  const feedbackFast = fastPulse(process.env);
  // One SDK client per database, each queueing undelivered submissions on disk
  // (replayed on the next start) under <userData>/inlet-feedback/<database>.
  // Privacy round: under HV_NO_FEEDBACK (or the master, which nulls feedbackCfg) the
  // clients are never built, so a queued submission is not replayed while the lock
  // holds. The queue stays on disk: those were explicit Sends.
  const inlet = feedbackCfg && !lockedByEnv("feedback", process.env) ? createFeedbackClients(feedbackCfg, path.join(app.getPath("userData"), "inlet-feedback")) : null;
  /**
   * The window capture, per window, in MEMORY only — never a file, dropped when
   * the dialog closes or the submission lands. Keyed by window id because the
   * icon can be clicked in either window and each must send its own picture.
   */
  const captures = new Map<number, Capture>();

  const hostFacts = (): HostFacts => ({
    appVersion: app.getVersion(),
    channel: feedbackCfg?.channel ?? "dev",
    os: {
      platform: process.platform,
      // The MARKETING version ("15.5"), not the Darwin kernel — the number a
      // user would recognise in a bug report.
      version: process.getSystemVersion(),
      release: os.release(),
      arch: process.arch,
    },
    electron: process.versions.electron ?? "",
  });

  /**
   * §34: main resolves the model through the SAME chain every spawn uses, so a
   * feedback report names the model the session would actually run. Never a
   * second table, and null when nothing resolves — §16's refusal, not a guess.
   */
  const modelFor = (sessionId: string | null): ModelRef | null => {
    const meta = sessionId ? index.get(sessionId) : undefined;
    const m = meta ? resolveSpawnModel(meta.workspaceId, meta.id) : resolveSpawnModel();
    return m ? { provider: m.provider, id: m.modelId } : null;
  };

  type FormReply =
    | { ok: true; form: FormDefinition; source: "live" | "cache" }
    | { ok: false; reason: "not_published" | "unreachable" | "unavailable" };

  const readFormWithCache = async (database: "general" | "session"): Promise<FormReply> => {
    if (!inlet || !feedbackCfg) return { ok: false, reason: "unavailable" };
    const db = feedbackCfg.databases[database];
    // refreshForm, not getForm: the SDK caches for the client's lifetime, and a
    // question published while the app runs must reach the next open.
    const r = await inlet[database].refreshForm();
    if (r.ok) {
      writeCachedForm(db, r.value);
      return { ok: true, form: r.value, source: "live" };
    }
    // A closed form is a STATE, not a failure: say so rather than falling back
    // to a cached copy of a form nobody can answer any more.
    if (r.error.code === "form_not_published") return { ok: false, reason: "not_published" };
    const cached = readCachedForm(db);
    return cached ? { ok: true, form: cached, source: "cache" } : { ok: false, reason: "unreachable" };
  };

  /** Counts, ids and sizes. Never an answer, never the clientContext. */
  const auditFeedbackSent = (
    database: "general" | "session",
    r: { formVersion: number; submissionId: string | null; status: string; attachments: number; bytes: number },
    sessionId?: string,
  ): void => {
    const meta = sessionId ? index.get(sessionId) : undefined;
    void log.append({
      type: "feedback.sent",
      sessionId,
      workspaceId: meta?.workspaceId,
      data: { database, ...r, channel: feedbackCfg?.channel },
    });
  };

  ipcMain.handle("hv:feedback-info", () => ({ available: !!inlet, fastPulse: feedbackFast }));

  ipcMain.handle("hv:feedback-open", async (e) => {
    if (!inlet || !feedbackCfg) return { ok: false, reason: "unavailable" };
    const win = windows.bySender(e.sender);
    let thumbnail: string | null = null;
    if (win) {
      try {
        // BEFORE the dialog paints — the renderer mounts it on this reply, so the
        // picture is the app as the user left it, with no scrim and no dialog.
        const cap = await captureWindow(win);
        captures.set(win.id, cap);
        thumbnail = cap.thumbnail;
      } catch {
        /* a minimized or occluded window rejects; the dialog simply offers no capture */
      }
    }
    const form = await readFormWithCache("general");
    return form.ok ? { ...form, thumbnail } : form;
  });

  ipcMain.handle("hv:feedback-close", (e) => {
    const win = windows.bySender(e.sender);
    if (win) captures.delete(win.id);
  });

  ipcMain.handle(
    "hv:feedback-send",
    async (
      e,
      args: {
        formVersion: number;
        answers: Answers;
        images: Array<{ questionId: string; name: string; type: string; bytes: Uint8Array }>;
        includeCapture: boolean;
        captureQuestionId: string | null;
        sessionId: string | null;
        view: string;
      },
    ) => {
      if (!feedbackCfg || !inlet) return { ok: false, kind: "unauthorized", message: "Feedback is not available in this build." };
      const win = windows.bySender(e.sender);
      const uploads: Upload[] = args.images.map((i) => ({
        questionId: i.questionId,
        name: i.name,
        type: i.type,
        bytes: new Uint8Array(i.bytes),
      }));
      const cap = win ? captures.get(win.id) : undefined;
      if (args.includeCapture && cap && args.captureQuestionId) {
        uploads.push({ questionId: args.captureQuestionId, name: "window.png", type: "image/png", bytes: new Uint8Array(cap.png) });
      }
      const r = await sendFeedback(inlet.general, {
        formVersion: args.formVersion,
        answers: args.answers,
        uploads,
        clientContext: generalContext(hostFacts(), { view: clampView(args.view), model: modelFor(args.sessionId) }),
      });
      if (!r.ok) return r;
      // A `pending` row is written now: the submission sits in the disk queue and
      // the SDK delivers it later, with no second event for us to hang a row on.
      auditFeedbackSent("general", r, args.sessionId ?? undefined);
      if (win) captures.delete(win.id);
      return { ok: true, submissionId: r.submissionId, status: r.status };
    },
  );

  ipcMain.handle("hv:feedback-pulse-form", () =>
    readFormWithCache("session"),
  );

  ipcMain.handle(
    "hv:feedback-pulse-send",
    async (_e, args: { sessionId: string; formVersion: number; questionId: string; optionId: string; session: SessionFacts }) => {
      if (!feedbackCfg || !inlet) return { ok: false, kind: "unauthorized", message: "Feedback is not available in this build." };
      const r = await sendFeedback(inlet.session, {
        formVersion: args.formVersion,
        answers: { [args.questionId]: { optionId: args.optionId } },
        uploads: [],
        clientContext: pulseContext(hostFacts(), args.session, modelFor(args.sessionId)),
      });
      if (!r.ok) return r;
      auditFeedbackSent("session", r, args.sessionId);
      return { ok: true, submissionId: r.submissionId };
    },
  );

  /**
   * Written the moment the row is SHOWN (§34, asked-at-show). Nothing is logged
   * and nothing is sent on a dismissal — a dismissal is not an event that left
   * the machine.
   */
  ipcMain.handle("hv:session-pulse-asked", (_e, sessionId: string) => {
    index.update(sessionId, { pulseAskedAt: new Date().toISOString() });
  });

  // §30: which version's changelog the user has read — the changelog dot's flag.
  // `null` means never recorded; see config.ts for why the renderer seeds that
  // case rather than treating it as "all of it is new".

  // Live model list from Pi's registry (only models with configured auth).
  ipcMain.handle("hv:list-models", async () => {
    const c = await ensureUtility();
    const res = await c.send({ type: "get_available_models" });
    type RegistryModel = {
      provider: string;
      id: string;
      name?: string;
      contextWindow?: number;
      input?: string[];
      cost?: { input?: number; output?: number; tiers?: { inputTokensAbove?: number }[] };
    };
    const models = (res.data as { models?: RegistryModel[] })?.models ?? [];
    // §16 round 21: price is classified HERE, with the ledger's own resolver.
    // The renderer must never re-derive "is this a subscription" — two answers
    // to one question is how a page comes to disagree with the cost pill.
    const plans = planProvidersFor(providerKeyStatus());
    return models.map((m) => {
      const priceIn = m.cost?.input;
      const priceOut = m.cost?.output;
      // All-zero rates mean UNPRICED, not free: Pi's provider composer defaults
      // an unpriced model to zeros (PRD §19 ruling 3).
      const billing = plans.has(m.provider)
        ? "plan"
        : (priceIn ?? 0) > 0 || (priceOut ?? 0) > 0
          ? "metered"
          : "unknown";
      // Lowest threshold: the first tier the user could actually cross.
      const above = (m.cost?.tiers ?? [])
        .map((t) => t.inputTokensAbove)
        .filter((n): n is number => typeof n === "number" && n > 0)
        .sort((a, b) => a - b)[0];
      return {
        provider: m.provider,
        id: m.id,
        name: m.name ?? m.id,
        // contextWindow feeds B5's estimated-gauge fallback (when Pi didn't measure).
        contextWindow: m.contextWindow,
        // input (W2.1) gates the image-attach button: only vision models accept images.
        input: m.input,
        billing,
        priceIn,
        priceOut,
        ...(above ? { priceTierAbove: above } : {}),
      };
    });
  });
  ipcMain.handle("hv:set-default-model", async (_e, provider: string, modelId: string) => {
    const before = getDefaultModel();
    setDefaultModel({ provider, modelId });
    track("model_changed", { ...modelParams(provider, modelId), scope: "global" });
    // §39: picking a local runner saves nothing by itself — the default model
    // moving onto one is the moment it becomes "connected".
    const runner = (id: string | undefined): boolean => !!id && (id === "ollama" || LOCAL_RUNNERS.some((r) => r.id === id));
    if (runner(provider) && before?.provider !== provider) {
      track("provider_connected", { provider: "custom", method: "local_runner", providerCount: providerCount() });
    }
    // Apply live to the utility client; chat sessions pick the new default up
    // at their next spawn (changing a running conversation's model mid-turn
    // would be surprising).
    await utility?.send({ type: "set_model", provider, modelId }).catch(() => {});
    providersChanged();
  });

  // First-run gate: any BYOK key, any auth.json credential, any usable custom
  // endpoint, or a local runner listening. The last two were missing until the
  // §22 onboarding round — syncModelsJson writes LM Studio / llama.cpp into
  // models.json before every spawn, so those users had a working model and were
  // still told to go and configure one.
  ipcMain.handle("hv:has-any-provider", async () => {
    const [ollama, ...runners] = await Promise.all([
      detectOllama(),
      ...LOCAL_RUNNERS.map((r) => detectLocalRunner(r)),
    ]);
    return anyProviderConfigured({
      keyStatus: providerKeyStatus(),
      authProviders: authJsonProviders(agentDir()),
      customEndpoints: listCustomEndpoints(),
      customKeyStatus: customKeyStatus(),
      // MODELS, not merely a listening port: syncModelsJson only writes an
      // endpoint that has models, so a bare server would pass the gate and then
      // leave Pi with nothing to call.
      localRunning: ollama.models.length > 0 || runners.some((r) => r.models.length > 0),
    });
  });

  // Explicit renderer request only; auth URLs from Pi's OAuth flows.
  ipcMain.handle("hv:open-external", (_e, url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url);
    return Promise.resolve();
  });

  // ── AGENTS.md (B2, additive) — fs confined to <workspace>/AGENTS.md ──
  ipcMain.handle("hv:read-agents-md", (_e, workspaceId: string) =>
    readAgentsMd(roots(), workspaceId));
  ipcMain.handle("hv:write-agents-md", (_e, workspaceId: string, content: string) =>
    writeAgentsMd(roots(), workspaceId, String(content)));
  // WS5: write the agents-md-maker structured draft (root + nested) — the app
  // does the confined write + audit; the sub-agent stays read-only.
  ipcMain.handle("hv:write-agents-md-files", (_e, workspaceId: string, files: Record<string, string>) => {
    const written = writeAgentsMdFiles(roots(), workspaceId, files);
    void log.append({ type: "agents_md.written", workspaceId, data: { files: written } });
    return written;
  });
  // W2.3 missing-file flow: CLAUDE.md → AGENTS.md copy (same confinement).
  ipcMain.handle("hv:has-claude-md", (_e, workspaceId: string) =>
    hasClaudeMd(roots(), workspaceId));
  ipcMain.handle("hv:copy-claude-md", (_e, workspaceId: string) =>
    copyClaudeMdToAgentsMd(roots(), workspaceId));

  // ── B6: agents & tools ─────────────────────────────────────────────────
  // hv.agents / hv.tools ride the fire-and-forget /hv-* command channel (like
  // B5 context); results stream back as notifies parsed by the renderer.
  // Prefer the focused session's live Pi, else the utility client, so the
  // panels work even with no chat session open.
  const anyClient = async (sessionId?: string): Promise<PiClient> => {
    const c = sessionId ? (manager.get(sessionId) as PiClient | null) : null;
    return c ?? ensureUtility();
  };
  // roots(), not workspaces.list(): a worktree session's Pi runs in the worktree, so
  // its agents live under a root the registry alone doesn't list (docs-round #8).
  const agentDirs = (): string[] => allowedAgentDirs(builtinAgentsDir(), roots());

  ipcMain.handle("hv:list-agents", async (_e, sessionId?: string) => {
    void (await anyClient(sessionId)).send({ type: "prompt", message: "/hv-agents" }).catch(() => {});
  });
  ipcMain.handle("hv:list-tools", async (_e, sessionId?: string) => {
    void (await anyClient(sessionId)).send({ type: "prompt", message: "/hv-tools" }).catch(() => {});
  });
  // Interrupt a running async subagent (stop button). Fire-and-forget prompt to
  // that session's client; the bridge drives pi-subagents' RPC and notifies back.
  /**
   * §12: fetch a child's task, a bounded transcript window and its final output.
   *
   * Costs NO model turn — it reads the child's own session file off disk — so the card
   * can call this on every expand, running session or not.
   */
  ipcMain.handle("hv:subagent-inspect", async (_e, sessionId: string, asyncId: string) => {
    // §12 (2026-09-26): a tintinweb child's transcript is its own session file, readable
    // from disk whether or not the session is running — live from the poller's map, or,
    // for a reopened session, from the `subagent.async_complete` row that recorded it.
    const file = childSessionsByRun.get(asyncId)?.[0]?.sessionFile
      ?? childSessionsByRunFrom(await log.read({ sessionId })).get(asyncId)?.[0]?.sessionFile;
    if (!file) return { ok: false as const, error: "no transcript was recorded for this run", code: "unknown_run" };
    const r = twInspect(sessionDir(), file);
    if (r.error) return { ok: false as const, error: r.error.message, code: r.error.code };
    return { ok: true as const, reply: { ...r, asyncId } };
  });

  // §12 (2026-09-26): steering.
  ipcMain.handle("hv:subagent-steer", async (_e, sessionId: string, runId: string, message: string) => {
    const client = manager.get(sessionId) as PiClient | null;
    if (!client) return { ok: false as const, error: "session is not running" };
    if (typeof message !== "string" || !message.trim() || !/^[\w.-]{1,128}$/.test(runId)) return { ok: false as const, error: "nothing to send" };
    void client.send({ type: "prompt", message: `/hv-subagent-steer ${runId} ${Buffer.from(message, "utf8").toString("base64")}` }).catch(() => {});
    return { ok: true as const };
  });

  ipcMain.handle("hv:subagent-interrupt", (_e, sessionId: string, runId: string) => {
    void (manager.get(sessionId) as PiClient | null)?.send({ type: "prompt", message: `/hv-subagent-interrupt ${runId}` }).catch(() => {});
  });

  /**
   * §12 (2026-08-29): the child's own reasoning, on demand.
   *
   * Confined to `sessionDir()` — tintinweb's child sessions live under it
   * (`<sessionsDir>/subagents/`), and so did the pre-switch artifacts.
   * Reads only when the card's toggle is opened; nothing happens otherwise.
   */
  ipcMain.handle("hv:subagent-thinking", (_e, transcriptPath: string) => readChildTrace(sessionDir(), transcriptPath));

  // Agent file edit/duplicate — path-confined to allowed agent dirs (agents.ts).
  /**
   * §12 (2026-08-30): the per-agent switch. No respawn — `enumerateAgents` runs
   * per turn in the bridge and upstream re-reads its settings file on each call,
   * so the change lands on the very next turn of every live session.
   */
  ipcMain.handle("hv:set-agent-enabled", (_e, name: string, enabled: boolean) => {
    setAgentEnabled(name, enabled);
    // §39: only an agent HappyVibe ships is named; one the user made is never sent.
    if (fs.existsSync(path.join(piRuntimeDir(), "agents", `${name}.md`))) {
      track("builtin_toggled", { item: name, kind: "bundled_agent", on: !!enabled });
    }
  });

  ipcMain.handle("hv:read-agent", (_e, filePath: string) => readAgentBody(agentDirs(), filePath));
  ipcMain.handle("hv:write-agent", (_e, filePath: string, edit: { body?: string; model?: string | null }) => {
    writeAgentEdit(agentDirs(), filePath, edit);
    if (typeof edit.model === "string" && edit.model.includes("/")) {
      const [prov, ...rest] = edit.model.split("/");
      track("model_changed", { ...modelParams(prov, rest.join("/")), scope: "agent" });
    }
    // Agents are read at delegation time by the pi-subagents child spawn, so
    // edits apply to the next delegation — no live broadcast needed.
  });
  ipcMain.handle("hv:duplicate-agent", (_e, filePath: string) => duplicateAgent(agentDirs(), filePath));

  // ── W1.4: system prompt + workspace settings ───────────────────────────
  // /hv-sysprompt rides the fire-and-forget command channel (B5 pattern); the
  // hv.sysprompt notify streams back through hv:ui-request. Prefer the focused
  // session's Pi (it has a captured prompt after a turn), else the utility
  // client (never runs a turn → text null → renderer shows the friendly note).
  ipcMain.handle("hv:sysprompt-snapshot", async (_e, sessionId?: string) => {
    void (await anyClient(sessionId)).send({ type: "prompt", message: "/hv-sysprompt" }).catch(() => {});
  });

  // APPEND_SYSTEM.md additions layer — read at session load, so edits apply to
  // new/restarted sessions. Workspace file REPLACES the global one (appendSystem.ts).
  ipcMain.handle("hv:get-global-append", () => readAppend(globalAppendFile(agentDir())));
  ipcMain.handle("hv:set-global-append", (_e, content: string) =>
    writeAppend(globalAppendFile(agentDir()), String(content)));

  // ── W2.1: per-session model override + image attach ─────────────────────
  // Persists on SessionMeta (survives hibernation/resume — spawn resolution
  // picks it up) AND applies live via RPC set_model when the session has a
  // running Pi. Returns { live } so the renderer can show an honest
  // "applies on restart" hint when the live switch didn't happen.
  ipcMain.handle(
    "hv:set-session-model",
    async (_e, sessionId: string, m: { provider: string; modelId: string } | null): Promise<{ live: boolean }> => {
      if (!index.get(sessionId)) throw new Error("Unknown session");
      const model = m && typeof m.provider === "string" && typeof m.modelId === "string"
        ? { provider: m.provider, modelId: m.modelId }
        : undefined;
      index.update(sessionId, { model }); // undefined clears (dropped by JSON.stringify)
      if (model) track("model_changed", { ...modelParams(model.provider, model.modelId), scope: "session" });
      sessionsChanged();
      const client = manager.get(sessionId) as PiClient | null;
      // docs-round #30: clearing the override switches the running session to
      // what its next spawn would pick — workspace, then global — through the
      // one resolver spawnOpts uses. The session tier is already cleared above.
      const target = model ?? resolveSpawnModel(index.get(sessionId)?.workspaceId, sessionId);
      if (!client || !target) return { live: false };
      try {
        const res = await client.send({ type: "set_model", provider: target.provider, modelId: target.modelId });
        // §16 round 16: set_model RE-CLAMPS the thinking level upstream, so the
        // user's choice has to be re-asserted or it changes underneath them
        // with nothing on screen to say so.
        const level = resolveSpawnThinking(sessionId);
        if (level) await client.send({ type: "set_thinking_level", level }).catch(() => {});
        return { live: res.success !== false };
      } catch {
        return { live: false }; // persisted — applies on next spawn
      }
    }
  );

  // §16 round 16 — the session tier. Mirrors hv:set-session-model verb for
  // verb: persist so it survives hibernation and resume, apply live when a Pi
  // is running, and report `live` so the UI can say "applies on restart"
  // honestly instead of lying about a switch that did not happen.
  ipcMain.handle(
    "hv:set-session-thinking",
    async (_e, sessionId: string, level: string | null): Promise<{ live: boolean }> => {
      if (!index.get(sessionId)) throw new Error("Unknown session");
      const valid = resolveThinking(level as never, null);
      index.update(sessionId, { thinking: valid ?? undefined });
      sessionsChanged();
      const client = manager.get(sessionId) as PiClient | null;
      if (!client) return { live: false };
      // CLEARING (`level === null`) still has an effective level — the global
      // default the session now falls back to — so apply THAT rather than
      // reporting "applies on restart" for a change that can land now. Only a
      // clear with no global default set has nothing to send: Pi's own default
      // then governs, and that really is a spawn-time fact.
      const effective = valid ?? resolveSpawnThinking(sessionId);
      if (!effective) return { live: false };
      try {
        const res = await client.send({ type: "set_thinking_level", level: effective });
        return { live: res.success !== false };
      } catch {
        return { live: false }; // persisted — applies on next spawn
      }
    }
  );

  ipcMain.handle("hv:set-default-thinking", (_e, level: string | null) => {
    setDefaultThinking(resolveThinking(level as never, null));
  });

  ipcMain.handle("hv:get-default-thinking", () => getDefaultThinking());

  // Per MODEL, not a fixed list: a model may support none at all, and the
  // control then does not render — the rule the context gauge already follows
  // for a model with no known window. A session with no live Pi cannot be
  // asked, so it gets the full set and the picker stays usable.
  ipcMain.handle("hv:get-thinking-levels", async (_e, sessionId?: string): Promise<string[]> => {
    const client = sessionId ? (manager.get(sessionId) as PiClient | null) : null;
    if (!client) return [...THINKING_LEVELS];
    try {
      const res = await client.send({ type: "get_available_thinking_levels" });
      const levels = (res as { data?: { levels?: string[] } }).data?.levels;
      return Array.isArray(levels) ? levels : [];
    } catch {
      return [...THINKING_LEVELS];
    }
  });

  // Image picker for the "+" attach menu — main-side dialog, images only.
  // Returns base64 + mimeType matching the RPC ImageContent shape (no data: prefix).
  const IMAGE_MIME: Record<string, string> = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp",
  };
  ipcMain.handle("hv:pick-image", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), {
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp"] }],
    });
    const file = r.canceled ? null : r.filePaths[0];
    if (!file) return null;
    const mimeType = IMAGE_MIME[path.extname(file).toLowerCase()];
    if (!mimeType) return null; // filter should prevent this — stay honest if bypassed
    return { data: fs.readFileSync(file).toString("base64"), mimeType, name: path.basename(file) };
  });

  // ── §31 Documents: pick, describe, reveal, probe ───────────────────────────
  // The picker returns PATHS ONLY and converts nothing, so the renderer can put
  // a chip on screen with a spinner in it the instant the dialog closes and then
  // fill in the cost. Converting here instead meant the composer showed nothing
  // at all until the conversion finished — fine for a 90 ms .docx, a silent
  // second on a big workbook, and reported as such (2026-09-04).
  //
  // It also means picking and dropping take the SAME second step, rather than
  // one path that converts in the dialog handler and one that does not.
  ipcMain.handle("hv:pick-document", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Documents", extensions: [...DOCUMENT_EXTENSIONS] }],
    });
    return r.canceled ? [] : r.filePaths;
  });
  // Step two for both paths: convert one document and answer with its chip —
  // sizes on success, the user-facing SENTENCE on failure. sessionId is passed
  // so a scanned-PDF message knows whether THIS session's model could do
  // anything with screenshots.
  ipcMain.handle("hv:describe-document", async (_e, absPath: string, sessionId?: string) => {
    if (typeof absPath !== "string" || !absPath) return null;
    const meta = sessionId ? index.get(sessionId) : undefined;
    const hasVision = await sessionCanSeeImages(meta?.workspaceId, sessionId);
    const name = path.basename(absPath);
    const res = await convertDocument(absPath, { runtimeDir: piRuntimeDir() });
    if (!res.ok) {
      return {
        path: absPath,
        name,
        format: documentExtension(absPath) ?? "",
        lines: 0,
        bytes: 0,
        error: documentErrorUserMessage(res.error, { hasVision, name }),
      };
    }
    return { path: absPath, name, format: res.format, lines: res.totalLines, bytes: res.totalBytes };
  });
  // A document is NOT opened in the editor (a .docx in CodeMirror is garbage) —
  // the card and the chip reveal it in the OS file manager instead. Unconfined
  // like the tool itself, but narrowed to document paths so this cannot become
  // a general "reveal anything" hole.
  ipcMain.handle("hv:reveal-document", (_e, absPath: string) => {
    if (typeof absPath === "string" && path.isAbsolute(absPath) && isDocumentPath(absPath)) {
      shell.showItemInFolder(absPath);
    }
  });
  ipcMain.handle("hv:documents-available", () => probeDocuments(piRuntimeDir()));

  // ── W2.2: workspace file tree + editor (additive; files.ts confinement) ──
  ipcMain.handle("hv:fs-list", (_e, workspaceId: string, relDir: string) =>
    listDir(roots(), workspaceId, relDir));
  // F3: recursive listing for @-mention autocomplete (visible entries, capped).
  ipcMain.handle("hv:fs-list-recursive", (_e, workspaceId: string) =>
    listRecursive(roots(), workspaceId));
  ipcMain.handle("hv:fs-read", (_e, workspaceId: string, relPath: string) =>
    readWorkspaceFile(roots(), workspaceId, relPath));
  ipcMain.handle("hv:fs-write", (_e, workspaceId: string, relPath: string, content: string) =>
    writeWorkspaceFile(roots(), workspaceId, relPath, content));
  ipcMain.handle("hv:fs-mtime", (_e, workspaceId: string, relPath: string) =>
    statMtime(roots(), workspaceId, relPath));
  // Reveal in Finder from clickable card paths — workspace-confined.
  ipcMain.handle("hv:reveal-path", (_e, workspaceId: string, relPath: string) => {
    shell.showItemInFolder(resolveInWorkspace(roots(), workspaceId, relPath));
  });
  // Round 4 #7: file-tree Details popup — kind/size/mtime, workspace-confined.
  ipcMain.handle("hv:fs-stat", (_e, workspaceId: string, relPath: string) =>
    statDetails(roots(), workspaceId, relPath));
  // Round 4 #7: file-tree Delete — move to the OS Trash (recoverable, never a
  // hard delete), workspace-confined like every other fs op.
  ipcMain.handle("hv:fs-trash", (_e, workspaceId: string, relPath: string) =>
    shell.trashItem(resolveInWorkspace(roots(), workspaceId, relPath)));

  // WS8: file-tree mutations (confined; refuse to clobber).
  ipcMain.handle("hv:fs-create-file", (_e, workspaceId: string, relPath: string) =>
    createFile(roots(), workspaceId, relPath));
  ipcMain.handle("hv:fs-create-dir", (_e, workspaceId: string, relPath: string) =>
    createDir(roots(), workspaceId, relPath));
  ipcMain.handle("hv:fs-move", (_e, workspaceId: string, srcRel: string, destDirRel: string) =>
    moveEntry(roots(), workspaceId, srcRel, destDirRel));
  ipcMain.handle("hv:fs-import", (_e, workspaceId: string, destDirRel: string, srcAbsPaths: string[]) =>
    importEntries(roots(), workspaceId, destDirRel, srcAbsPaths));
  // §23: re-parse every plan file in a workspace and push its n/m + status.
  const pushPlanProgress = (workspaceId: string): void => {
    for (const p of listPlanProgress(roots(), workspaceId)) {
      send("hv:plan-changed", { workspaceId, ...p });
    }
  };
  // WS8: native fs watching — auto-refresh the tree (replaces the refresh button).
  ipcMain.handle("hv:watch-workspace", (_e, workspaceId: string) => {
    resolveInWorkspace(roots(), workspaceId, ""); // confinement gate
    // §23: plan progress only moves on a watcher event, so anything ticked while
    // nobody was watching is invisible until the NEXT write. Sync once up front.
    pushPlanProgress(workspaceId);
    watchWorkspace(workspaceId, (relDirs) => {
      send("hv:fs-changed", { workspaceId, relDirs });
      // §29: a file changed on disk means the working tree moved. Suppressed
      // while a session here is busy (pushGitChanged's own gate) — the turn-end
      // refresh below catches the whole turn at once.
      pushGitChanged(workspaceId);
      // §14: a change under .agents/skills may flip an approved workspace skill
      // back to needs-review (hash mismatch) — tell the renderer to re-fetch, and
      // auto-approve skills the agent just authored via skill-creator.
      if (relDirs.some((d) => d.startsWith(".agents/skills") || d === ".agents" || d === "")) {
        skillsChanged();
        autoApproveCreatedSkills(workspaceId);
      }
      // §24: same for the workspace prompt root — an edit flips an approved
      // template back to needs-review, a git pull can add a new one.
      if (relDirs.some((d) => d.startsWith(".agents/prompts") || d === ".agents" || d === "")) {
        promptTemplatesChanged();
      }
      // §23: when a plan dir changed, re-parse plan files and push live progress.
      if (relDirs.some((d) => d === PLAN_DIR || d === ".agents" || d === "")) {
        pushPlanProgress(workspaceId);
      }
    });
  });
  ipcMain.handle("hv:unwatch-workspace", (_e, workspaceId: string) => {
    unwatchWorkspace(workspaceId);
    unwatchGit(workspaceId);
  });

  // ── §29 Git integration ──────────────────────────────────────────────────
  //
  // Three refresh seams feed one push. Two of them (the fs watcher and the
  // narrow .git watch) are SUPPRESSED while any session in the workspace is
  // busy: an agent mid-refactor would otherwise trigger a status run per
  // debounce tick. The third — turn end — catches everything at once.
  const gitBusySessions = (workspaceId: string): string[] =>
    affectedSessionIds("workspace", workspaceId, index.list().map((s) => ({ id: s.id, workspaceId: s.workspaceId })))
      .filter((id) => manager.get(id) !== null && !activity.isIdle(id));

  const pushGitChanged = (workspaceId: string, opts: { force?: boolean } = {}): void => {
    if (!opts.force && gitBusySessions(workspaceId).length > 0) return;
    send("hv:git-changed", { workspaceId });
  };

  /**
   * The idle gate, in ONE place. Every verb that mutates the WORKING TREE is
   * blocked while a session in this workspace is busy — sessions share one tree,
   * so a stash rips the agent's own edits out from under it exactly the way a
   * branch switch does. Commit, push and fetch are deliberately NOT gated: they
   * change history or the remote picture, never the files under the agent.
   */
  const gitGate = (workspaceId: string): { busy: string[] } | null => {
    const busy = gitBusySessions(workspaceId);
    if (!busy.length) return null;
    return { busy: busy.map((id) => index.get(id)?.title ?? id) };
  };

  const auditGit = (workspaceId: string, action: string, detail: Record<string, unknown>): void => {
    // Human-only by construction — there is no git tool the model can call, so
    // `who` is not a variable here (§29, mirroring §23 and §9).
    void log.append({ type: "git.action", workspaceId, data: { action, ...detail, who: "human" } });
  };

  /**
   * The probe is cached per workspace, which is right for a repo — its root does
   * not move — but wrong for a NEGATIVE answer: someone running `git init` in
   * their own terminal would leave the panel saying "isn't tracking versions
   * yet" forever. So a non-repo answer is re-asked each time (one rev-parse),
   * while a known repo stays cached.
   */
  const freshProbe = async (workspaceId: string): Promise<Awaited<ReturnType<typeof probeWorkspace>>> => {
    const cached = await probeWorkspace(workspaceId);
    if (cached.kind === "repo") return cached;
    invalidateProbe(workspaceId);
    return probeWorkspace(workspaceId);
  };

  ipcMain.handle("hv:git-state", async (_e, workspaceId: string) => ({
    ...(await freshProbe(workspaceId)),
    available: await gitAvailable(),
  }));

  ipcMain.handle("hv:git-status", async (_e, workspaceId: string) => {
    await freshProbe(workspaceId);
    const payload = await gitStatus(workspaceId);
    // §29 worktrees: the sidebar's branch load already calls this for every
    // root, so discovery rides along rather than growing a poll of its own.
    // A non-repo answers an empty list, which is the right answer.
    void refreshWorktrees(workspaceId);
    // Start the narrow .git watch lazily, when someone first asks about this
    // workspace's git: the sidebar wants a fresh branch name for every
    // workspace, and the file-tree watcher filters .git so nothing else sees it.
    if (payload.state.kind === "repo") watchGitDir(workspaceId, () => pushGitChanged(workspaceId));
    // §29 worktrees: naming the parent is main's job, not the renderer's — the
    // panel must never have to work out which root it is looking at.
    const parent = worktrees.parentOf(workspaceId);
    const b = payload.status?.branch;
    return {
      ...payload,
      worktreeOf: parent ? { path: parent, name: path.basename(parent) } : null,
      worktreeAdd: worktreeVerbs(payload.state, b?.oid ? { branch: b.branch, sha: b.oid } : null),
    };
  });

  ipcMain.handle("hv:git-diff", (_e, workspaceId: string, baseline: "head" | "base", opts?: { staged?: boolean; path?: string }) =>
    gitDiff(workspaceId, baseline, opts ?? {}));
  ipcMain.handle("hv:git-history", (_e, workspaceId: string, limit: number) => gitHistory(workspaceId, limit));
  ipcMain.handle("hv:git-show", (_e, workspaceId: string, sha: string) => gitShow(workspaceId, sha));
  ipcMain.handle("hv:git-branches", (_e, workspaceId: string) => listBranches(workspaceId));
  // Round 14: this outlived the baseline dropdown it was written for. It now
  // answers "which branch must NOT offer a delete control".
  ipcMain.handle("hv:git-default-branch", (_e, workspaceId: string) => defaultBranch(workspaceId));

  ipcMain.handle("hv:git-commit", async (_e, workspaceId: string, message: string, opts: { stagedOnly: boolean; amend: boolean }) => {
    // Not gated: a commit records what is already on disk.
    const r = await saveVersion(workspaceId, message, opts);
    if (r.ok) {
      auditGit(workspaceId, opts.amend ? "amend" : "commit", { sha: r.sha, message });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-stage", async (_e, workspaceId: string, relPath: string, stage: boolean) => {
    const r = await stageFile(workspaceId, relPath, stage);
    if (r.ok) pushGitChanged(workspaceId, { force: true });
    return r;
  });

  ipcMain.handle("hv:git-switch", async (_e, workspaceId: string, branch: string, opts: { create: boolean; mode: "take" | "stash" }) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await switchBranch(workspaceId, branch, opts);
    if (r.ok) {
      auditGit(workspaceId, "switch", { branch, create: opts.create, mode: opts.mode });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-delete-branch", async (_e, workspaceId: string, branch: string, force?: boolean) => {
    // Not gated: deleting a ref never touches the working tree, so it sits with
    // commit/push/fetch rather than with switch/stash/undo (§29's gate rule).
    const r = await deleteBranch(workspaceId, branch, force === true);
    if (r.ok) {
      auditGit(workspaceId, "delete-branch", { branch, force: force === true });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  /**
   * §29 worktrees — human-only, and the folder is MAIN's decision: the renderer
   * sends a branch name and nothing else, so no path from the renderer can ever
   * place a checkout. Keyed by §33's memory key, so every worktree of one clone
   * files under one folder and the key needs no second derivation.
   */
  ipcMain.handle("hv:worktree-add", async (_e, workspaceId: string, branch: string) => {
    if (!workspaces.list().some((w) => normPath(w) === normPath(workspaceId))) {
      return { ok: false, error: "Unknown workspace" };
    }
    const name = String(branch).trim();
    if (!name) return { ok: false, error: "A branch name is required." };

    const payload = await gitStatus(workspaceId);
    const b = payload.status?.branch;
    const verbs = worktreeVerbs(payload.state, b?.oid ? { branch: b.branch, sha: b.oid } : null);
    if (!verbs.ok) return { ok: false, error: verbs.reason };

    const dir = worktreeDir(
      agentDir(),
      workspaceMemoryKey(workspaceId, gitCommonDir(workspaceId)),
      worktreeSlug(name)
    );
    const r = await addWorktree(workspaceId, dir, name);
    if (!r.ok) return r;
    auditGit(workspaceId, "worktree-add", { branch: name, path: dir, base: verbs.base.sha });
    await refreshWorktrees(workspaceId);
    return { ok: true, path: dir };
  });

  /**
   * §29 worktrees — finishing one. The PARENT is resolved from the index, never
   * sent by the renderer: a merge rewrites a working tree, and which tree that
   * is must not be a parameter the UI can get wrong.
   *
   * The two gates point at different roots on purpose. Merge waits on the
   * PARENT being idle, because that is the tree it rewrites. Remove waits on
   * the WORKTREE's, because that is the one that disappears.
   */
  const worktreeBranch = (parent: string, worktreePath: string): string | null =>
    worktrees.of(parent).find((w) => normPath(w.path) === normPath(worktreePath))?.branch ?? null;

  ipcMain.handle("hv:git-merge-check", async (_e, worktreePath: string) => {
    const parent = worktrees.parentOf(worktreePath);
    if (!parent) return { ok: false, reason: "Not a worktree of a project.", ahead: 0, parentBranch: null };
    const branch = worktreeBranch(parent, worktreePath);
    if (!branch) return { ok: false, reason: "This worktree is on no branch.", ahead: 0, parentBranch: null };
    const check = await mergeCheck(parent, branch);
    const gate = gitGate(parent);
    return gate ? { ...check, ok: false, busy: gate.busy } : check;
  });

  ipcMain.handle("hv:git-merge", async (_e, worktreePath: string) => {
    const parent = worktrees.parentOf(worktreePath);
    if (!parent) return { ok: false, error: "Not a worktree of a project." };
    const gate = gitGate(parent);
    if (gate) return { ok: false, busy: gate.busy };
    const branch = worktreeBranch(parent, worktreePath);
    if (!branch) return { ok: false, error: "This worktree is on no branch." };

    // Re-checked here rather than trusted from the renderer's last poll: the
    // parent can have been dirtied between the button appearing and the click.
    const check = await mergeCheck(parent, branch);
    if (!check.ok) return { ok: false, error: check.reason ?? "Cannot merge." };

    const r = await mergeBranch(parent, branch);
    auditGit(parent, "merge", {
      branch,
      from: worktreePath,
      ok: r.ok,
      ...(r.ok ? { fastForward: r.fastForward } : { aborted: r.aborted ?? false, conflicts: r.conflicts ?? [] }),
    });
    invalidateProbe(parent);
    // force: the session that asked is still marked busy at this instant, and a
    // gated push would drop the one refresh the user is waiting for.
    pushGitChanged(parent, { force: true });
    return r;
  });

  // §17 round 25 — Clear all data. Check is read-only; the act re-checks, removes
  // the app's worktrees through git, marks, and relaunches. will-quit stops every Pi.
  ipcMain.handle("hv:reset-check", () => resetBlockers(agentDir()));
  ipcMain.handle("hv:reset-all", async () => {
    const blockers = await resetBlockers(agentDir());
    if (blockers.length) return { ok: false, blockers };
    // Nothing may hold a worktree's cwd: on Windows a live shell locks the folder.
    for (const s of index.list()) if (manager.get(s.id)) await endSession(s.id, "stop");
    terminals.killAll();
    const refused = await removeAppWorktrees(agentDir());
    // Git refused one: sessions are already stopped and earlier worktrees may be gone — say so.
    if (refused.length) return { ok: false, blockers: refused, removed: true };
    markForReset(app.getPath("userData"));
    app.relaunch();
    app.quit();
    return { ok: true };
  });

  ipcMain.handle("hv:worktree-remove", async (_e, worktreePath: string, force = false) => {
    const parent = worktrees.parentOf(worktreePath);
    if (!parent) return { ok: false, error: "Not a worktree of a project." };
    const gate = gitGate(worktreePath);
    if (gate) return { ok: false, busy: gate.busy };
    // §26: on Windows a shell holding the directory makes the remove fail, and
    // on macOS it leaves that shell in a deleted cwd. Ask first, either way.
    const open = terminals.list(worktreePath).length;
    if (open > 0) {
      return { ok: false, terminals: open, error: "Close the terminal tabs in this worktree first." };
    }

    const branch = worktreeBranch(parent, worktreePath);

    /**
     * Stop the agents BEFORE the folder goes, and archive only after it has.
     *
     * The order is the whole lesson here. Removing first left Pi running with
     * its cwd deleted, and `endSession` then asked that child for its stats —
     * a request it could never answer, which hung the handler and wedged the
     * app (found in the GUI pass). Ending a session is reversible, so doing it
     * ahead of a remove that might still fail costs nothing; archiving is a
     * claim that the folder is gone, so it waits until that is true.
     */
    const here = sessionsOfWorkspace(index.list(), worktreePath);
    for (const s of here) if (manager.get(s.id)) await endSession(s.id);

    const r = await removeWorktree(parent, worktreePath, force);
    if (!r.ok) return r;

    // Archived, unlike a forgotten workspace's sessions: this folder is gone, so
    // reopening a session here must fail honestly rather than resolve to nothing.
    for (const s of here) if (!s.archived) index.update(s.id, { archived: true });
    sessionsChanged();
    auditGit(parent, "worktree-remove", { path: worktreePath, branch, force });
    await refreshWorktrees(parent);
    return { ok: true, branch };
  });

  ipcMain.handle("hv:worktree-prune", async (_e, workspaceId: string) => {
    if (!workspaces.list().some((w) => normPath(w) === normPath(workspaceId))) {
      return { ok: false, error: "Unknown workspace" };
    }
    const r = await pruneWorktrees(workspaceId);
    if (r.ok) {
      auditGit(workspaceId, "worktree-prune", {});
      await refreshWorktrees(workspaceId);
    }
    return r;
  });

  ipcMain.handle("hv:git-fetch", (_e, workspaceId: string) => fetchRemote(workspaceId));

  ipcMain.handle("hv:git-sync", async (_e, workspaceId: string) => {
    // A pull DOES touch the working tree, so sync is gated even though its
    // fetch and push halves are harmless.
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await sync(workspaceId);
    if (r.ok) {
      auditGit(workspaceId, "sync", {});
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-publish", async (_e, workspaceId: string) => {
    const r = await publish(workspaceId);
    if (r.ok) {
      auditGit(workspaceId, "publish", {});
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-stash", async (_e, workspaceId: string, action: "save" | "pop" | "drop", stashIndex?: number) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await stash(workspaceId, action, stashIndex ?? 0);
    if (r.ok) {
      auditGit(workspaceId, `stash-${action}`, { index: stashIndex ?? 0 });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-undo-hunk", async (_e, workspaceId: string, patch: string, meta: { path: string }) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, stale: false, error: "", ...gate };
    const r = await undoHunk(workspaceId, patch);
    if (r.ok) {
      auditGit(workspaceId, "undo-hunk", { path: meta?.path, hunks: 1 });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-undo-file", async (_e, workspaceId: string, relPath: string) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await undoFile(workspaceId, relPath);
    if (r.ok) {
      auditGit(workspaceId, "undo-file", { path: relPath });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-discard-untracked", async (_e, workspaceId: string, relPath: string) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await discardUntracked(workspaceId, relPath);
    if (r.ok) {
      auditGit(workspaceId, "discard-untracked", { path: relPath });
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-init-preview", (_e, workspaceId: string) => initPreview(workspaceId));

  ipcMain.handle("hv:git-init", async (_e, workspaceId: string, gitignore: string) => {
    const gate = gitGate(workspaceId);
    if (gate) return { ok: false, ...gate };
    const r = await initRepo(workspaceId, gitignore);
    if (r.ok) {
      auditGit(workspaceId, "init", {});
      pushGitChanged(workspaceId, { force: true });
    }
    return r;
  });

  ipcMain.handle("hv:git-detect-junk", async (_e, workspaceId: string) => {
    const payload = await gitStatus(workspaceId);
    return detectJunk(payload.status?.files ?? []);
  });

  ipcMain.handle("hv:git-add-gitignore", async (_e, workspaceId: string, lines: string[]) => {
    await appendGitignore(workspaceId, lines);
    pushGitChanged(workspaceId, { force: true });
    return { ok: true };
  });

  // §2b — the drafted commit message. Never the live session: this is a one-shot
  // print-mode call, so nothing reaches a transcript or a context window.
  ipcMain.handle("hv:git-draft-message", async (_e, workspaceId: string, stagedOnly: boolean) => {
    // §19 (2026-08-30): the SWITCH is enforced here, in main. The renderer
    // hiding the wand button is an affordance, never the enforcement.
    const task = getAssistantTasks()["commit-message"];
    if (!task.enabled) return null;
    const model = task.model ?? resolveSpawnModel(workspaceId);
    if (!model) return null;
    const [files, diffs, log20] = await Promise.all([
      gitStatus(workspaceId),
      gitDiff(workspaceId, "head", { staged: stagedOnly }),
      gitHistory(workspaceId, 20),
    ]);
    const diffText = diffs
      .map((f) => `${f.fileHeader}\n${f.hunks.map((h) => h.raw).join("")}`)
      .join("\n");
    if (!diffText.trim()) return null;
    // §39: remembered so `git_action.aiMessage` can tell a commit made from
    // this draft; only equality is ever sent, never the text.
    return draftCommitMessage(
      piRuntimeDir(),
      workspaceId,
      {
        diff: diffText,
        files: (files.status?.files ?? []).filter((f) => (stagedOnly ? f.staged : true)),
        recentSubjects: log20.map((l) => l.subject),
      },
      model,
      { ...providerEnv(), PI_CODING_AGENT_DIR: agentDir() },
      undefined,
      oneShot("commit-message", workspaceId),
      task.append,
    ).then((m) => {
      if (m) lastCommitDraft.set(workspaceId, m);
      return m;
    });
  });

  /**
   * §5a — the ONLY thing we do about a missing git: ask the OS for it. Running
   * `git --version` WITHOUT suppressing its output is what triggers macOS's
   * Command Line Tools installer, because /usr/bin/git is a shim that prompts.
   * We never download or bundle a git: §3 says git is a feature, not a runtime
   * dependency, and installing developer tooling behind the user's back would
   * be the opposite of that promise.
   */
  ipcMain.handle("hv:git-install-prompt", () => {
    if (process.platform === "darwin") {
      spawn("git", ["--version"], { detached: true, stdio: "ignore" }).unref();
      return { ok: true };
    }
    void shell.openExternal("https://git-scm.com/downloads");
    return { ok: true };
  });

  /**
   * §29 §7 — the prefilled pull-request URL, or null.
   *
   * Assembled in MAIN so the renderer only has a link to open. Null means "no
   * button": not a repo, no `origin`, a forge we do not recognise, sitting on
   * the default branch, or nothing pushed yet — all states where a PR link
   * would 404 or propose nothing.
   *
   * HappyVibe creates nothing and stores no credential; the user presses Create
   * on the forge, already signed in there. (Which is why this cannot use the
   * §28 embedded pane: it has its own cookie jar.)
   */
  ipcMain.handle("hv:git-pr-url", async (_e, workspaceId: string, draft = false) => {
    const payload = await gitStatus(workspaceId);
    if (payload.state.kind !== "repo") return null;
    const branch = payload.status?.branch;
    if (!branch?.branch || !branch.upstream) return null;

    const origin = await remoteUrl(workspaceId);
    const remote = origin ? parseRemote(origin) : null;
    if (!remote) return null;

    const baseRef = await defaultBranch(workspaceId);
    // "origin/main" names the same branch as "main" for a compare link.
    const base = (baseRef ?? "main").replace(/^origin\//, "");
    if (base === branch.branch) return null; // a PR from main into main proposes nothing

    const commits = await branchCommits(workspaceId, base);

    // `draft: false` is the ELIGIBILITY call — the renderer asks it on every
    // status change to decide whether the button exists, so it must never run
    // the model or read a diff. `draft: true` is the click.
    let drafted: { title: string; body: string } | null = null;
    // §19 (2026-08-30): this switch gates the DRAFT, not the button. Turning it
    // off must still open the forge — the description simply falls back to the
    // commit list, exactly as it already does when no provider resolves. It is
    // the one of the three whose "off" is not "the button disappears".
    const task = getAssistantTasks()["pr-draft"];
    if (draft && task.enabled) {
      const model = task.model ?? resolveSpawnModel(workspaceId);
      if (model) {
        const diffs = await gitDiff(workspaceId, "base");
        const diffText = diffs.map((f) => `${f.fileHeader}\n${f.hunks.map((h) => h.raw).join("")}`).join("\n");
        drafted = await draftPullRequest(
          piRuntimeDir(),
          workspaceId,
          { commits, diff: diffText, branch: branch.branch, base },
          model,
          { ...providerEnv(), PI_CODING_AGENT_DIR: agentDir() },
          undefined,
          oneShot("pr-draft", workspaceId),
          task.append,
        );
      }
    }
    // The fallback is what the user would have typed anyway, so a missing
    // provider costs nicer prose and nothing else.
    const title = drafted?.title || (commits.length === 1 ? commits[0] : humaniseBranch(branch.branch));
    const body = drafted?.body || commits.map((c) => `- ${c}`).join("\n");

    const url = pullRequestUrl({ host: remote.host, path: remote.path, base, head: branch.branch, title, body });
    // §39: the click (draft: true) is the action; the eligibility probe is not.
    if (url && draft) track("git_action", { action: "pull_request" });
    return url ? { url, drafted: !!drafted } : null;
  });


  // Per-workspace model override (spawn resolution: workspace → global default).
  // Applies to sessions spawned/restarted after the change.
  /**
   * §29 worktrees: routed through `projectOf`, because the COMPOSER reads this
   * for a session's own root — and CLAUDE.md's standing rule is that main's
   * `spawnOpts` and the renderer's `resolveModel` resolve the same tiers or
   * neither. Unrouted, a session in a worktree spawned on the project's
   * override while the composer displayed the global default.
   *
   * The SETTER deliberately does not route: a worktree has no settings page, so
   * `setModel` on one is already a silent no-op (unknown entry), and routing it
   * would let a future worktree UI edit the project's model without saying so.
   */
  ipcMain.handle("hv:get-workspace-model", (_e, workspaceId: string) =>
    workspaces.getModel(worktrees.projectOf(workspaceId)));
  ipcMain.handle("hv:set-workspace-model", (_e, workspaceId: string, m: { provider: string; modelId: string } | null) => {
    workspaces.setModel(workspaceId, m && typeof m.provider === "string" && typeof m.modelId === "string"
      ? { provider: m.provider, modelId: m.modelId }
      : null);
    if (m && typeof m.provider === "string" && typeof m.modelId === "string") track("model_changed", { ...modelParams(m.provider, m.modelId), scope: "workspace" });
    providersChanged(); // open chat bars refetch → the chip's tier updates live
  });

  // ── MCP server config (adapter reads agentDir()/mcp.json + <ws>/.mcp.json;
  //    changes apply to NEW sessions — the adapter loads config at startup) ──
  const globalMcpFile = () => path.join(agentDir(), "mcp.json");
  // Workspace tier: fixed filename at the workspace root. Guard: only paths
  // registered in the WorkspaceRegistry are writable — uses path.resolve
  // matching (the same trust boundary every fs writer here uses).
  const workspaceMcpFile = (workspaceId: string): string => {
    const ws = path.resolve(workspaceId);
    if (!workspaces.list().some((w) => path.resolve(w) === ws)) {
      throw new Error("Unknown workspace");
    }
    return path.join(ws, ".mcp.json");
  };

  ipcMain.handle("hv:mcp-get", (_e, workspaceId?: string) => ({
    global: readMcpFile(globalMcpFile()),
    workspace: workspaceId ? readMcpFile(workspaceMcpFile(workspaceId)) : null,
  }));

  ipcMain.handle(
    "hv:mcp-set-server",
    // async since round 13: revoking a removed server's credential now reaches
    // the OS keychain through the sidecar, which is a round-trip.
    async (_e, scope: "global" | "workspace", workspaceId: string | null, name: string, cfg: McpServerConfig | null) => {
      const file = scope === "global" ? globalMcpFile() : workspaceMcpFile(workspaceId ?? "");
      const prev = readMcpFile(file).mcpServers[name];
      const isNew = cfg !== null && !prev;
      const wasOff = !!prev && isMcpServerOff(prev);
      if (cfg) writeMcpServer(file, name, cfg);
      if (isNew && cfg) track("mcp_server_added", mcpParams("manual", cfg));
      void log.append({ type: "mcp.config", workspaceId: workspaceId ?? undefined,
        data: { scope, name, removed: cfg === null } });
      if (cfg === null) {
        // Removal: drop the now-stale status entry so it can't resurface.
        mcpStatusMap.delete(statusKey(scope, workspaceId, name));
        mcpStatusChanged();
        // Revoke the stored sign-in, but only when no other config still names the server
        // (credentials belong to a name + URL). Pi finds a server by name in mcp.json, so the
        // logout must run BEFORE the entry is removed (removeServerInOrder).
        const others = [
          path.join(agentDir(), "mcp.json"),
          ...workspaces.list().map((w) => path.join(w, ".mcp.json")),
        ].filter((f) => path.resolve(f) !== path.resolve(file));
        const stillUsed = serverNameInFiles(name, others);
        await removeServerInOrder({
          stillUsed: stillUsed || !prev?.url, // a stdio server has no sign-in to revoke
          logout: () => scope === "global" ? piMcpLogout(piCli(), name) : signOutWorkspace(workspaceSpec(workspaceId ?? ""), name),
          write: () => writeMcpServer(file, name, null),
        });
        if (!stillUsed) {
          // §13 round 8: catalog-installed API keys are keyed by server name too — drop them
          // on the same condition, or a re-add would silently reuse a key the user removed.
          removeMcpSecrets(name);
          void log.append({ type: "mcp.auth", workspaceId: workspaceId ?? undefined,
            data: { name, action: "credentials-deleted", reason: "server-removed" } });
        }
      }
      // Saving a server that stays off changes nothing a session can see. (On to off still reloads.)
      if (!(cfg && isMcpServerOff(cfg) && (isNew || wasOff))) scheduleMcpReload(scope, workspaceId); // apply to running sessions
      return readMcpFile(file);
    },
  );

  // §13 round 8: one-click catalog install. The renderer sends a catalog KEY and
  // form values — never a config object — so a renderer bug cannot write an
  // arbitrary server. Secrets are encrypted here and referenced from mcp.json by
  // ${HV_MCP_…} placeholder only.
  ipcMain.handle(
    "hv:mcp-install-catalog",
    (
      _e,
      catalogKey: string,
      scope: "global" | "workspace",
      workspaceId: string | null,
      values: Record<string, string>,
    ) => {
      const entry = catalogEntry(catalogKey);
      if (!entry) return { ok: false as const, error: "Unknown catalog entry" };
      let installedCfg: McpServerConfig | null = null;

      const file = scope === "global" ? globalMcpFile() : workspaceMcpFile(workspaceId ?? "");
      try {
        const { cfg, secrets } = buildCatalogInstall(entry, values);
        installedCfg = cfg;
        // Encrypt first: if the write then fails on a name collision we drop
        // them again, rather than leaving secrets for a server we never wrote.
        for (const s of secrets) setMcpSecret(entry.key, s.inputId, s.value);
        try {
          writeMcpServer(file, entry.key, cfg, { failIfExists: true });
        } catch (err) {
          removeMcpSecrets(entry.key);
          throw err;
        }
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }

      void log.append({
        type: "mcp.config",
        workspaceId: workspaceId ?? undefined,
        data: { scope, name: entry.key, removed: false, source: "catalog" },
      });
      if (installedCfg) track("mcp_server_added", mcpParams("catalog", installedCfg, { id: entry.key, auth: entry.auth }));
      scheduleMcpReload(scope, workspaceId); // apply to running sessions
      return { ok: true as const };
    },
  );

  // §13 round 8: the whole post-install chain in ONE call — ask Pi, sign in only if the
  // server needs it, report the tools. Adding a server should land you at "N tools
  // discovered" without a second manual step.
  ipcMain.handle(
    "hv:mcp-connect-flow",
    async (_e, scope: "global" | "workspace", workspaceId: string | null, name: string) => {
      const file = scope === "global" ? globalMcpFile() : workspaceMcpFile(workspaceId ?? "");
      const cfg = readMcpFile(file).mcpServers[name];
      if (!cfg) return { ok: false as const, error: "server not found" };
      // docs-round #25: Connect is the switch for a server that arrived off (a plugin's).
      // Pi neither lists nor probes an off server, so switch it on first; a failed
      // connect puts it back off and leaves no status.
      const wasOff = isMcpServerOff(cfg);
      if (wasOff) writeMcpServer(file, name, withoutOffFlag(cfg));
      const { status, signedIn, error } = await connectServer(scope, workspaceId, name);
      if (status?.state === "connected") {
        if (wasOff || signedIn) scheduleMcpReload(scope, workspaceId);
        return { ok: true as const, tools: status.tools ?? [] };
      }
      if (wasOff) {
        const now = readMcpFile(file).mcpServers[name];
        if (now) writeMcpServer(file, name, { ...now, enabled: false });
        mcpStatusMap.delete(statusKey(scope, workspaceId, name));
        mcpStatusChanged();
      }
      return { ok: false as const, error: error ?? status?.error ?? "Could not connect" };
    },
  );

  ipcMain.handle("hv:mcp-status", () => Array.from(mcpStatusMap.values()));

  // §13 round 8: the catalog's stdio entries run through `npx`, which needs the
  // user's own Node — the packaged app does not ship one. Surfaced so those
  // cards can say "needs Node" BEFORE the click.
  ipcMain.handle("hv:node-available", () => hasNodeRuntime());

  // Pi's list has no per-server filter, so a single Reconnect re-asks the whole tier.
  // ponytail: probes every server of the tier; ask upstream for `pi mcp list <server>`.
  ipcMain.handle(
    "hv:mcp-check",
    async (_e, scope: "global" | "workspace", workspaceId: string | null, _name?: string) => {
      await refreshTier(scope, workspaceId);
    },
  );

  // ── MCP sign-in (per server) + sign-out ──────────────────────────────────
  // authenticate awaits the whole browser flow (up to 5 min) — a per-invoke promise,
  // no global lock that would block other IPC. The URL reaches the page early via
  // hv:mcp-signin so it can offer "open the sign-in page again".
  ipcMain.handle(
    "hv:mcp-authenticate",
    async (_e, scope: "global" | "workspace", workspaceId: string | null, name: string) => {
      const file = scope === "global" ? globalMcpFile() : workspaceMcpFile(workspaceId ?? "");
      if (!readMcpFile(file).mcpServers[name]) return { ok: false, error: "server not found" };
      const { status, signedIn, error } = await connectServer(scope, workspaceId, name);
      if (status?.state === "connected") {
        if (signedIn) scheduleMcpReload(scope, workspaceId); // decision 12: the respawn stays
        return { ok: true, tools: status.tools ?? [] };
      }
      return { ok: false, error: error ?? status?.error ?? "Could not connect" };
    },
  );

  ipcMain.handle("hv:mcp-logout", async (_e, name: string, scope: "global" | "workspace" = "global", workspaceId: string | null = null) => {
    // Pi deletes the stored credential (credentials belong to a server name + URL, in
    // <agentDir>/mcp-auth.json). A workspace server is only known to a Pi in that workspace.
    const r = scope === "workspace" && workspaceId
      ? await signOutWorkspace(workspaceSpec(workspaceId), name)
      : await piMcpLogout(piCli(), name);
    void log.append({ type: "mcp.auth", workspaceId: workspaceId ?? undefined, data: { name, action: r.ok ? "logged-out" : "logout-failed" } });
    for (const [key, entry] of mcpStatusMap) {
      if (entry.name === name) {
        mcpStatusMap.set(key, { ...entry, state: "needs-auth", toolCount: 0, tools: undefined, error: undefined, lastChecked: Date.now() });
      }
    }
    mcpStatusChanged();
    // A logged-out server must stop working; a global one is in every live session.
    scheduleMcpReload(scope, scope === "workspace" ? workspaceId : null);
    return r;
  });

  // ── §14 Skills ─────────────────────────────────────────────────────────────
  // Trust gate lives in main: discovery + content-hash approval + per-workspace
  // activation, enforced at spawn (--no-skills + --skill). Changes apply live via
  // scheduleSkillReload (the MCP live-reload machinery). Every skill dir the
  // renderer names must sit in a known location — never approve an arbitrary path.
  const knownSkillDirs = (): string[] => {
    const { managedDir, bundledDir, linkedDirs } = globalScanDirs();
    return [managedDir, bundledDir, ...linkedDirs, ...workspaces.list().map((w) => path.join(w, ".agents", "skills"))];
  };
  const isKnownSkillDir = (id: string): boolean => {
    const abs = path.resolve(id);
    return knownSkillDirs().some((root) => {
      const r = path.resolve(root);
      return abs === r || abs.startsWith(r + path.sep);
    });
  };
  /** Read one skill dir as a DiscoveredSkill (source inferred from location). */
  const readKnownSkill = (id: string): DiscoveredSkill => {
    if (!isKnownSkillDir(id)) throw new Error("Unknown skill location");
    const { managedDir, bundledDir, linkedDirs } = globalScanDirs();
    const abs = path.resolve(id);
    const under = (root: string) => abs === path.resolve(root) || abs.startsWith(path.resolve(root) + path.sep);
    const source = under(bundledDir) ? "bundled" : under(managedDir) ? "managed" : linkedDirs.some(under) ? "linked" : "workspace";
    return readSkillDir(id, source);
  };

  // ── §33 Memory — the page's IPC ────────────────────────────────────────────
  // Every handler routes through memoryDirFor, so the Memory page, the workspace section and
  // the agent's own tools can never write to different folders for the same scope.
  //
  // A null dir is a REFUSAL with a reason ("memory is off here"), never a silent fallback to
  // the other scope — a global memory quietly appearing because the workspace was off would be
  // the worst possible failure for a feature whose whole promise is that you can see what it
  // remembers.
  const memoryChanged = (scope: "global" | "workspace", workspaceId?: string | null): void =>
    send("hv:memory-changed", { scope, workspaceId: workspaceId ?? null });

  ipcMain.handle("hv:memory-list", (_e, scope: "global" | "workspace", workspaceId?: string | null) => {
    const dir = memoryDirFor(scope, workspaceId);
    if (!dir) return { items: [], tokens: 0, dir: null, available: false };
    const est = estimateMemoryTokens(dir);
    return { items: listMemories(dir), tokens: est.tokens, dir, available: true, cap: MEMORY_CAPS.perScope };
  });

  /**
   * §33 — does this memory still exist? Asked by a memory tool card when it mounts, so a
   * REOPENED transcript does not offer Forget for something already forgotten.
   *
   * THREE answers, not two, and the third is the point. `hv:memory-read` returns null both for
   * "no such memory" and for "the scope is unavailable" (memory off globally, or off for this
   * workspace), and a card cannot tell those apart — it would print "Forgotten." about a file
   * that is still sitting on disk. "unavailable" makes the card say nothing instead.
   */
  ipcMain.handle(
    "hv:memory-exists",
    (_e, scope: "global" | "workspace", workspaceId: string | null, slug: string): "yes" | "no" | "unavailable" => {
      const dir = memoryDirFor(scope, workspaceId);
      if (!dir) return "unavailable";
      return readMemory(dir, slug) ? "yes" : "no";
    },
  );

  ipcMain.handle("hv:memory-read", (_e, scope: "global" | "workspace", workspaceId: string | null, slug: string) => {
    const dir = memoryDirFor(scope, workspaceId);
    const doc = dir ? readMemory(dir, slug) : null;
    if (!doc) return null;
    // Provenance from the FILE (originSessionId), resolved to a title here because only main
    // has the session index. "edited by you" is the absence of that field, which is what makes
    // clearing it on a human edit honest rather than cosmetic.
    const sessionTitle = doc.originSessionId ? index.get(doc.originSessionId)?.title : undefined;
    return { ...doc, sessionTitle: sessionTitle ?? null };
  });

  ipcMain.handle(
    "hv:memory-edit",
    async (_e, scope: "global" | "workspace", workspaceId: string | null, slug: string, patch: { description?: string; content?: string }) => {
      const dir = memoryDirFor(scope, workspaceId);
      if (!dir) return { ok: false, reason: "Memory is turned off here." };
      const doc = readMemory(dir, slug);
      if (!doc) return { ok: false, reason: "That memory no longer exists." };
      const res = await saveMemory(dir, {
        name: slug,
        description: patch.description ?? doc.description,
        type: doc.type,
        content: patch.content ?? doc.body,
        // originSessionId deliberately OMITTED: a human edit makes the agent's authorship no
        // longer true, and the inspector then says "edited by you".
      });
      if (res.ok) {
        void log.append({ type: "memory.edited", workspaceId: workspaceId ?? undefined, data: { scope, type: doc.type, name: slug } });
        memoryChanged(scope, workspaceId);
      }
      return res;
    },
  );

  ipcMain.handle("hv:memory-forget", async (_e, scope: "global" | "workspace", workspaceId: string | null, slug: string) => {
    const dir = memoryDirFor(scope, workspaceId);
    if (!dir) return false;
    const doc = readMemory(dir, slug);
    const gone = await forgetMemory(dir, slug);
    if (gone) {
      void log.append({ type: "memory.forgotten", workspaceId: workspaceId ?? undefined, data: { scope, type: doc?.type, name: slug, who: "human" } });
      memoryChanged(scope, workspaceId);
    }
    return gone;
  });

  ipcMain.handle("hv:memory-forget-all", async (_e, scope: "global" | "workspace", workspaceId: string | null) => {
    const dir = memoryDirFor(scope, workspaceId);
    if (!dir) return 0;
    const n = await forgetAll(dir);
    if (n > 0) {
      void log.append({ type: "memory.forgotten", workspaceId: workspaceId ?? undefined, data: { scope, name: `<all ${n}>`, who: "human" } });
      memoryChanged(scope, workspaceId);
    }
    return n;
  });

  ipcMain.handle("hv:memory-get-active", (_e, workspaceId: string) => workspaces.getMemoryActive(workspaceId));

  ipcMain.handle("hv:memory-set-active", (_e, workspaceId: string, on: boolean) => {
    workspaces.setMemoryActive(workspaceId, on);
    // Spawn-resolved, so live sessions must respawn to pick it up — the same idle-only,
    // resume-preserving reload the MCP and skills settings use, and the same disclosure.
    scheduleMcpReload("workspace", workspaceId);
    memoryChanged("workspace", workspaceId);
    return true;
  });

  /**
   * Folders under memory/workspaces/ that no OPEN workspace keys to.
   *
   * Derived by KEY, never by name-matching: the key is a hash, so the only honest way to ask
   * "is this folder still someone's" is to recompute every open workspace's key and diff. A
   * folder appears here after its workspace is removed, and also after a folder moves into or
   * out of git (which changes its key) — both are cases where the memories are still on disk
   * and the user should be told rather than have them silently orphaned.
   */
  ipcMain.handle("hv:memory-housekeeping", () => {
    const root = path.join(memoryRoot(agentDir()), "workspaces");
    let names: string[];
    try {
      names = fs.readdirSync(root);
    } catch {
      return { folders: [] };
    }
    const live = new Set(workspaces.list().map((wsPath) => workspaceMemoryKey(wsPath, gitCommonDir(wsPath))));
    const folders = names
      .filter((k) => /^[0-9a-f]{16}$/.test(k) && !live.has(k))
      .map((k) => ({ key: k, count: listMemories(path.join(root, k)).length }))
      .filter((f) => f.count > 0);
    return { folders };
  });

  ipcMain.handle("hv:memory-forget-folder", (_e, key: string) => {
    // Containment: the key SHAPE is the check. A hash is 16 hex characters and nothing else,
    // so no traversal string can reach this, and the join can only land under our own root.
    if (!/^[0-9a-f]{16}$/.test(key)) return false;
    const dir = path.join(memoryRoot(agentDir()), "workspaces", key);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      return false;
    }
    void log.append({ type: "memory.forgotten", data: { scope: "workspace", name: `<folder ${key}>`, who: "human" } });
    memoryChanged("workspace", null);
    return true;
  });

  ipcMain.handle("hv:memory-import-scan", () => scanClaudeCodeMemory(app.getPath("home")));

  ipcMain.handle("hv:memory-import", async (_e, files: string[], scope: "global" | "workspace", workspaceId: string | null) => {
    const dir = memoryDirFor(scope, workspaceId);
    if (!dir) return { imported: [], skipped: files.map((f) => ({ file: f, reason: "memory is turned off here" })) };
    const res = await importMemories(files, dir);
    if (res.imported.length > 0) {
      void log.append({
        type: "memory.imported",
        workspaceId: workspaceId ?? undefined,
        // The SOURCE folder and a count — never the memories themselves (§19).
        data: { scope, count: res.imported.length, skipped: res.skipped.length, source: path.dirname(files[0] ?? "") },
      });
      memoryChanged(scope, workspaceId);
    }
    return res;
  });

  ipcMain.handle("hv:skills-list", (_e, workspaceId?: string) => {
    const global = discoverGlobalSkills().map((s) => toSkillView(s, skillRegistry));
    if (!workspaceId) return { global, workspace: null };
    const activation = workspaces.getSkillsActive(workspaceId);
    const wsSkills = discoverWorkspace(workspaceId).map((s) => toSkillView(s, skillRegistry, activation));
    // Activation checklist over every APPROVED skill (global + this workspace),
    // showing its active state for this workspace (bundled default off, else on).
    const checklist = [...discoverGlobalSkills(), ...discoverWorkspace(workspaceId)]
      .filter((s) => s.loadable && skillRegistry.approvalStatus(s) === "approved" && skillRegistry.record(s.id)?.enabled)
      .map((s) => {
        const v = toSkillView(s, skillRegistry, activation);
        return { id: s.id, name: s.name, source: s.source, scope: s.source === "workspace" ? "workspace" : "global", active: v.status === "active" };
      });
    return { global, workspace: { skills: wsSkills, checklist } };
  });

  ipcMain.handle("hv:skills-read", (_e, id: string) => {
    const skill = readKnownSkill(id);
    let current = "";
    try { current = fs.readFileSync(skill.skillMdPath, "utf8"); } catch { /* unreadable */ }
    const rec = skillRegistry.record(id);
    // Unlinking drops the whole configured root, not just this subfolder — tell
    // the inspector which root and how many other skills go with it, so the
    // confirm can be honest about the blast radius.
    const linkedRoot = skill.source === "linked" ? findLinkedRoot(skill.id, getLinkedSkillDirs()) : undefined;
    const linkedSiblings = linkedRoot
      ? scanSkillsDir(linkedRoot, "linked").filter((s) => path.resolve(s.id) !== path.resolve(skill.id)).length
      : 0;
    return {
      name: skill.name,
      description: skill.description,
      source: skill.source,
      linkedRoot,
      linkedSiblings,
      files: skill.files,
      scriptCount: skill.scriptCount,
      hasCommandInjection: skill.hasCommandInjection,
      estTokens: skill.estTokens,
      status: toSkillView(skill, skillRegistry).status,
      provenance: rec?.provenance ?? null,
      current,
      // Re-review diff: the approved snapshot ("before") vs current ("after").
      approved: rec?.snapshot ? rec.snapshot.skillMd : null,
    };
  });

  ipcMain.handle("hv:skills-approve", (_e, id: string) => {
    const skill = readKnownSkill(id);
    skillRegistry.approve(skill, new Date().toISOString());
    void log.append({ type: "skill.approved", data: { id, name: skill.name, source: skill.source } });
    skillsChanged();
    scheduleSkillReload("global", null); // approved skill can now load everywhere it's active
  });

  // "Disable" in the inspector — global off without losing trust (approve re-enables).
  ipcMain.handle("hv:skills-set-enabled", (_e, id: string, enabled: boolean) => {
    if (!isKnownSkillDir(id)) throw new Error("Unknown skill location");
    skillRegistry.setEnabled(id, !!enabled, new Date().toISOString());
    // §39: the bundled skill's NAME — its id is an absolute folder path.
    try {
      const sk = readKnownSkill(id);
      if (sk.source === "bundled") track("builtin_toggled", { item: sk.name, kind: "bundled_skill", on: !!enabled });
    } catch { /* unreadable skill: nothing to report */ }
    void log.append({ type: enabled ? "skill.enabled" : "skill.disabled", data: { id } });
    skillsChanged();
    scheduleSkillReload("global", null);
  });

  // Per-workspace activation checklist toggle (on|false|null=default).
  ipcMain.handle("hv:skills-set-active", (_e, workspaceId: string, id: string, on: boolean | null) => {
    if (!workspaces.list().some((w) => path.resolve(w) === path.resolve(workspaceId))) throw new Error("Unknown workspace");
    workspaces.setSkillActive(workspaceId, id, on);
    void log.append({ type: "skill.activation", workspaceId, data: { id, active: on } });
    skillsChanged();
    scheduleSkillReload("workspace", workspaceId);
  });

  ipcMain.handle("hv:skills-get-linked", () => getLinkedSkillDirs());
  ipcMain.handle("hv:skills-set-linked", (_e, dirs: string[]) => {
    setLinkedSkillDirs(Array.isArray(dirs) ? dirs : []);
    skillsChanged();
    scheduleSkillReload("global", null);
  });
  ipcMain.handle("hv:skills-add-linked", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), { properties: ["openDirectory"], title: "Link a skills directory" });
    if (r.canceled || !r.filePaths[0]) return getLinkedSkillDirs();
    setLinkedSkillDirs([...getLinkedSkillDirs(), r.filePaths[0]]);
    skillsChanged();
    scheduleSkillReload("global", null);
    return getLinkedSkillDirs();
  });

  // ── §14 Import (Phase 2): local folder + git-URL tarball, both two-phase
  //    (scan → pick → copy). A scan registers a session token; select copies the
  //    chosen skill dirs into the managed dir (global) or <ws>/.agents/skills,
  //    approved at import (the user already saw them). ──────────────────────────
  interface ImportSession {
    skills: Array<{ id: string; name: string; description: string; scriptCount: number }>;
    dirById: Map<string, string>;
    provenance: SkillProvenance;
    cleanup?: () => void;
  }
  const importSessions = new Map<string, ImportSession>();
  let importSeq = 0;
  const registerImport = (skills: DiscoveredSkill[], provenance: SkillProvenance, cleanup?: () => void): { token: string; skills: ImportSession["skills"] } => {
    const token = `imp-${++importSeq}-${Date.now()}`;
    const dirById = new Map(skills.map((s) => [s.id, s.id] as const));
    const view = skills.filter((s) => s.loadable).map((s) => ({ id: s.id, name: s.name, description: s.description, scriptCount: s.scriptCount }));
    importSessions.set(token, { skills: view, dirById, provenance, cleanup });
    return { token, skills: view };
  };
  app.on("will-quit", () => { for (const s of importSessions.values()) s.cleanup?.(); });

  ipcMain.handle("hv:skills-import-local", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), { properties: ["openDirectory"], title: "Import a skill folder (or a folder of skills)" });
    if (r.canceled || !r.filePaths[0]) return null;
    const picked = r.filePaths[0];
    const found = scanSkillsDir(picked, "managed");
    if (found.length === 0) return { token: null, skills: [], error: "No SKILL.md found in that folder." };
    return registerImport(found, { source: "local", importedAt: new Date().toISOString() });
  });

  ipcMain.handle("hv:skills-import-git", async (_e, url: string) => {
    const archive = parseForgeUrl(String(url));
    if (!archive) return { token: null, skills: [], error: "Unsupported URL. Use a GitHub/GitLab/Bitbucket/Codeberg repo URL." };
    const workDir = path.join(userData, "skills-import", `dl-${++importSeq}-${Date.now()}`);
    try {
      const { root, archiveHash } = await downloadAndExtract(archive, workDir);
      const found = scanSkillsDir(root, "managed");
      if (found.length === 0) { fs.rmSync(workDir, { recursive: true, force: true }); return { token: null, skills: [], error: "No skills (SKILL.md) found in that repository." }; }
      return registerImport(
        found,
        { source: "git", sourceUrl: archive.archiveUrl, ref: archive.ref, commitSha: archiveHash, importedAt: new Date().toISOString() },
        () => fs.rmSync(workDir, { recursive: true, force: true }),
      );
    } catch (e) {
      fs.rmSync(workDir, { recursive: true, force: true });
      return { token: null, skills: [], error: e instanceof Error ? e.message : String(e) };
    }
  });

  // Copy chosen skill dirs into the destination parent, confined; approve each.
  ipcMain.handle(
    "hv:skills-import-select",
    (_e, token: string, ids: string[], scope: "global" | "workspace", workspaceId: string | null) => {
      const session = importSessions.get(token);
      if (!session) throw new Error("Import session expired — scan again.");
      const destParent =
        scope === "workspace"
          ? resolveInWorkspace(roots(), workspaceId ?? "", path.join(".agents", "skills"))
          : managedSkillsDir(agentDir());
      fs.mkdirSync(destParent, { recursive: true });
      const now = new Date().toISOString();
      const importedNames: string[] = [];
      for (const id of ids) {
        const srcDir = session.dirById.get(id);
        if (!srcDir) continue;
        const dest = path.join(destParent, path.basename(srcDir));
        if (path.resolve(dest) !== destParent && !path.resolve(dest).startsWith(path.resolve(destParent) + path.sep)) continue; // confinement
        fs.rmSync(dest, { recursive: true, force: true });
        fs.cpSync(srcDir, dest, { recursive: true });
        rewriteSkillRoots(dest); // Claude Code path variables Pi never sets — before the hash, so approval covers it
        const skill = readSkillDir(dest, scope === "workspace" ? "workspace" : "managed");
        skillRegistry.approve(skill, now, { enabled: true, provenance: session.provenance });
        importedNames.push(skill.name);
        void log.append({ type: "skill.imported", workspaceId: scope === "workspace" ? workspaceId ?? undefined : undefined, data: { name: skill.name, source: session.provenance.source, scope } });
      }
      session.cleanup?.();
      importSessions.delete(token);
      skillsChanged();
      scheduleSkillReload(scope, scope === "workspace" ? workspaceId : null);
      return importedNames;
    },
  );

  // ── §14 Creation (Phase 3) ──────────────────────────────────────────────
  const SKILL_CREATOR = "skill-creator";
  const findGlobalSkillByName = (name: string): DiscoveredSkill | undefined =>
    discoverGlobalSkills().find((s) => s.name === name);
  /** The skills Pi ACTUALLY loaded for this session (main resolved them at spawn). */
  const sessionSkills = (sessionId: string): Array<{ name: string; scope: "global" | "workspace" }> => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(skillsManifestDir, `${sessionId}.json`), "utf8")) as {
        skills?: Array<{ name: string; scope: "global" | "workspace" }>;
      };
      return (m.skills ?? []).map((s) => ({ name: s.name, scope: s.scope }));
    } catch {
      return []; // no manifest yet (session not spawned) — nothing loaded
    }
  };
  const sessionHasSkill = (sessionId: string, name: string): boolean =>
    sessionSkills(sessionId).some((s) => s.name === name);

  // §14 round 6: the chat top bar shows which skills this session loaded.
  ipcMain.handle("hv:skills-session", (_e, sessionId: string) => {
    if (!index.get(sessionId)) return []; // unknown id — never interpolate it into a path
    return sessionSkills(sessionId);
  });

  // §14 round 6: `/skill:<name>` autocomplete. Pi registers a slash command per
  // loaded skill (enableSkillCommands) and get_commands is a PURE query — no
  // model turn, no cost. The renderer filters to source:"skill" for V1.
  ipcMain.handle("hv:list-commands", async (_e, sessionId: string) => {
    // Deliberately NOT anyClient(): its utility fallback is spawned with
    // skills:[], so it can never list skill commands — and the renderer would
    // cache that empty list for the session's whole life. No live client ⇒ throw,
    // so the renderer retries later instead of caching a lie.
    const client = manager.get(sessionId) as PiClient | null;
    if (!client) throw new Error("Session is not live");
    try {
      const res = await client.send({ type: "get_commands" });
      const cmds = (res.data as { commands?: Array<{ name?: string; source?: string }> })?.commands ?? [];
      // §24: Pi's get_commands carries name/source/description only — never an
      // argumentHint (rpc-types.d.ts:135-144) — so join its list against our own
      // scan BY NAME (a prompt template's command name IS its filename stem).
      const meta = index.get(sessionId);
      const scanned = new Map(
        [...globalPromptTemplates(), ...(meta ? discoverWorkspacePromptTemplates(meta.workspaceId) : [])].map((c) => [c.name, c] as const),
      );
      return cmds
        .filter((c): c is { name: string; source?: string } => typeof c.name === "string")
        .map((c) => {
          const own = scanned.get(c.name);
          return { name: c.name, source: c.source ?? "", description: own?.description, argumentHint: own?.argumentHint };
        });
    } catch {
      return []; // no live client (hibernated/closed) — the composer just shows nothing
    }
  });

  // "New skill" button: ensure the bundled skill-creator is enabled + active for
  // this session's workspace (respawn-resume if it wasn't loaded), so a following
  // `/skill:skill-creator` prompt from the renderer expands. Returns readiness.
  ipcMain.handle("hv:skills-new-skill", async (_e, sessionId: string): Promise<{ ok: boolean; error?: string }> => {
    const meta = index.get(sessionId);
    if (!meta) return { ok: false, error: "No active session." };
    const creator = findGlobalSkillByName(SKILL_CREATOR);
    if (!creator) return { ok: false, error: "The skill-creator skill isn't installed." };
    skillRegistry.approve(creator, new Date().toISOString(), { enabled: true, provenance: skillRegistry.record(creator.id)?.provenance });
    workspaces.setSkillActive(meta.workspaceId, creator.id, true);
    skillsChanged();
    if (!sessionHasSkill(sessionId, SKILL_CREATOR)) {
      reloadReasons.set(sessionId, "skills");
      await reloadSession(sessionId); // respawn-resume so /skill:skill-creator is loaded
    }
    return { ok: true };
  });

  // Remove a skill (§14 round 6): managed/workspace → real delete, bundled →
  // refused (installBundledSkills reinstalls it), linked → unlink the dir
  // reference only (files belong to another tool). Confined delete via
  // removeSkillDir; only known skill roots ever get touched.
  ipcMain.handle("hv:skills-delete", (_e, skillId: string, workspaceId: string | null) => {
    if (!isKnownSkillDir(skillId)) return { ok: false as const, error: "That skill no longer exists." };
    const skill = readKnownSkill(skillId);
    const plan = planSkillRemoval({ id: skill.id, source: skill.source, dir: skill.id });
    if (plan.kind === "refused") return { ok: false as const, error: plan.reason ?? "This skill cannot be deleted." };
    try {
      if (plan.kind === "unlink") {
        // A linked root (e.g. ~/.claude/skills) can contain several skill
        // subfolders; skill.id is the subfolder, not the root, so find the
        // configured root this skill lives under and drop that reference.
        const linkedDirs = getLinkedSkillDirs();
        const root = findLinkedRoot(plan.dir, linkedDirs);
        if (!root) return { ok: false as const, error: "That linked directory is no longer configured." };
        setLinkedSkillDirs(linkedDirs.filter((d) => d !== root));
      } else {
        const allowedRoots = [
          managedSkillsDir(agentDir()),
          ...workspaces.list().map((w) => path.join(w, ".agents", "skills")),
        ];
        removeSkillDir(plan.dir, allowedRoots);
      }
      skillRegistry.forget(skillId, new Date().toISOString());
      void log.append({ type: "skill.deleted", data: { id: skillId, name: skill.name, source: skill.source, kind: plan.kind } });
      skillsChanged();
      // Derive the workspace from the skill's own path — trusting the caller's
      // workspaceId meant a null/mismatched id produced affectedSessionIds([]) :
      // no respawn, no error, and the deleted skill stayed loaded in live sessions.
      const ownerWs =
        skill.source === "workspace"
          ? (workspaces.list().find((w) => {
              const root = path.resolve(path.join(w, ".agents", "skills"));
              const abs = path.resolve(skill.id);
              return abs === root || abs.startsWith(root + path.sep);
            }) ?? workspaceId)
          : null;
      scheduleSkillReload(skill.source === "workspace" ? "workspace" : "global", ownerWs);
      return { ok: true as const, kind: plan.kind };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Promote a workspace skill to global: copy it into the managed dir, approved
  // (same content → carries over). Confined; only from a workspace .agents/skills.
  ipcMain.handle("hv:skills-promote", (_e, id: string) => {
    const abs = path.resolve(id);
    const fromWorkspace = workspaces.list().some((w) => abs.startsWith(path.resolve(path.join(w, ".agents", "skills")) + path.sep));
    if (!fromWorkspace) throw new Error("Only workspace skills can be promoted.");
    const skill = readSkillDir(id, "workspace");
    const destParent = managedSkillsDir(agentDir());
    fs.mkdirSync(destParent, { recursive: true });
    const dest = path.join(destParent, path.basename(id));
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(id, dest, { recursive: true });
    const promoted = readSkillDir(dest, "managed");
    skillRegistry.approve(promoted, new Date().toISOString(), { enabled: true, provenance: { source: "promoted", importedAt: new Date().toISOString() } });
    void log.append({ type: "skill.promoted", data: { name: skill.name, from: id, to: dest } });
    skillsChanged();
    scheduleSkillReload("global", null);
    return dest;
  });

  // Auto-approve a NEW workspace skill the agent authored while skill-creator is
  // active in a live session for that workspace (the user drove the creation, so
  // no separate review). Content changes to an already-approved skill still flip
  // to needs-review (unchanged). Called from the workspace watcher and at every turn end.
  const autoApproveCreatedSkills = (workspaceId: string): void => {
    const liveInWs = manager.activeIds().some((id) => index.get(id)?.workspaceId === workspaceId && sessionHasSkill(id, SKILL_CREATOR));
    if (!liveInWs) return;
    let approvedAny = false;
    for (const skill of discoverWorkspace(workspaceId)) {
      if (!skill.loadable || skillRegistry.record(skill.id)) continue; // only brand-new skills
      skillRegistry.approve(skill, new Date().toISOString(), { enabled: true, provenance: { source: "created", importedAt: new Date().toISOString() } });
      void log.append({ type: "skill.created", workspaceId, data: { name: skill.name } });
      approvedAny = true;
    }
    if (approvedAny) { skillsChanged(); scheduleSkillReload("workspace", workspaceId); }
  };

  // Live on-disk change detection for the managed global dir (workspace skill
  // dirs ride the existing workspace watcher below). A change may flip an
  // approved skill back to needs-review (hash mismatch) — recompute + notify.
  // §33: an edit made OUTSIDE the app (a text editor, a sync tool) must reach the page too —
  // main's own writes already push hv:memory-changed. Recursive so the per-workspace scopes are
  // covered by the one watcher; unsupported on Linux, where the page re-fetches on navigation.
  try {
    const memDir = memoryRoot(agentDir());
    fs.mkdirSync(memDir, { recursive: true });
    let memWatchTimer: ReturnType<typeof setTimeout> | undefined;
    const mw = fs.watch(memDir, { recursive: true }, () => {
      clearTimeout(memWatchTimer);
      // Debounced: one save writes the memory AND regenerates the index, which is two events.
      memWatchTimer = setTimeout(() => send("hv:memory-changed", { scope: "global", workspaceId: null }), 200);
    });
    app.on("will-quit", () => { try { mw.close(); } catch { /* already closed */ } });
  } catch {
    /* recursive watch unsupported (Linux) — the page re-fetches on navigation */
  }

  const managedDir = managedSkillsDir(agentDir());
  fs.mkdirSync(managedDir, { recursive: true });
  try {
    let skillWatchTimer: ReturnType<typeof setTimeout> | undefined;
    const w = fs.watch(managedDir, { recursive: true }, () => {
      clearTimeout(skillWatchTimer);
      skillWatchTimer = setTimeout(() => skillsChanged(), 200);
    });
    app.on("will-quit", () => { try { w.close(); } catch { /* already closed */ } });
  } catch {
    /* recursive watch unsupported (Linux) — renderer re-fetches on navigation */
  }

  // ── §24 Commands (prompt templates) — IPC ──────────────────────────────────
  // The §14 surface, channel for channel. Two differences worth knowing before
  // reading on: a command is a FILE (so the id is a file path and every scan is
  // flat — the parent dir IS the scan root), and there is no manifest, because
  // Pi expands templates itself and the bridge never sees them.
  const knownPromptTemplateRoots = (): string[] => {
    const { managedDir, bundledDir, linkedDirs } = globalPromptTemplateDirs();
    return [
      managedDir, bundledDir, ...linkedDirs,
      ...workspaces.list().map((w) => workspacePromptTemplatesDir(w)),
    ];
  };
  /** The known scan root this file sits directly in, or null — never trust a renderer path. */
  const promptTemplateRoot = (id: string): string | null => {
    if (!id.endsWith(".md")) return null;
    const parent = path.resolve(path.dirname(id));
    return knownPromptTemplateRoots().find((r) => path.resolve(r) === parent) ?? null;
  };
  /** Read one command file, source inferred from which root it lives in. */
  const readKnownPromptTemplate = (id: string): DiscoveredPromptTemplate => {
    const root = promptTemplateRoot(id);
    if (!root) throw new Error("Unknown prompt location");
    const { managedDir, bundledDir, linkedDirs } = globalPromptTemplateDirs();
    const same = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b);
    const source: PromptTemplateSource = same(root, bundledDir)
      ? "bundled"
      : same(root, managedDir)
        ? "managed"
        : linkedDirs.some((d) => same(root, d))
          ? "linked"
          : "workspace";
    return readPromptTemplateFile(id, source);
  };

  ipcMain.handle("hv:prompt-templates-list", (_e, workspaceId?: string) => {
    const global = globalPromptTemplates().map((c) => toPromptTemplateView(c, promptTemplateRegistry));
    if (!workspaceId) return { global, workspace: null };
    const activation = workspaces.getPromptTemplatesActive(workspaceId);
    const ws = discoverWorkspacePromptTemplates(workspaceId);
    // Activation checklist = every APPROVED + enabled command (global + this
    // workspace), its status computed against this workspace's overrides.
    const checklist = [...globalPromptTemplates(), ...ws]
      .filter((c) => promptTemplateRegistry.approvalStatus(c) === "approved" && promptTemplateRegistry.record(c.id)?.enabled)
      .map((c) => toPromptTemplateView(c, promptTemplateRegistry, activation));
    return { global, workspace: { templates: ws.map((c) => toPromptTemplateView(c, promptTemplateRegistry, activation)), checklist } };
  });

  ipcMain.handle("hv:prompt-templates-read", (_e, id: string) => {
    const cmd = readKnownPromptTemplate(id);
    const rec = promptTemplateRegistry.record(id);
    // Unlinking drops the whole configured root, not just this file — say how
    // many other commands come with it so the confirm can be honest.
    const linkedRoot = cmd.source === "linked" ? promptTemplateRoot(id) ?? undefined : undefined;
    const linkedSiblings = linkedRoot ? Math.max(0, scanPromptTemplatesDir(linkedRoot, "linked").length - 1) : 0;
    return {
      name: cmd.name,
      description: cmd.description,
      argumentHint: cmd.argumentHint,
      source: cmd.source,
      linkedRoot,
      linkedSiblings,
      hasBashInjection: cmd.hasBashInjection,
      estTokens: cmd.estTokens,
      status: toPromptTemplateView(cmd, promptTemplateRegistry).status,
      provenance: rec?.provenance ?? null,
      // Both sides of the re-review diff are the TEMPLATE BODY (frontmatter
      // stripped) — that is what the registry snapshots and what Pi expands.
      current: cmd.body,
      approved: rec?.snapshot ? rec.snapshot.body : null,
    };
  });

  ipcMain.handle("hv:prompt-templates-approve", (_e, id: string) => {
    const cmd = readKnownPromptTemplate(id);
    promptTemplateRegistry.approve(cmd, new Date().toISOString());
    void log.append({ type: "prompt-template.approved", data: { id, name: cmd.name, source: cmd.source } });
    promptTemplatesChanged();
    schedulePromptTemplateReload("global", null);
  });

  ipcMain.handle("hv:prompt-templates-set-enabled", (_e, id: string, enabled: boolean) => {
    if (!promptTemplateRoot(id)) throw new Error("Unknown prompt location");
    promptTemplateRegistry.setEnabled(id, !!enabled, new Date().toISOString());
    try {
      const pt = readKnownPromptTemplate(id);
      if (pt.source === "bundled") track("builtin_toggled", { item: path.basename(id, ".md"), kind: "bundled_prompt", on: !!enabled });
    } catch { /* unreadable template: nothing to report */ }
    void log.append({ type: enabled ? "prompt-template.enabled" : "prompt-template.disabled", data: { id } });
    promptTemplatesChanged();
    schedulePromptTemplateReload("global", null);
  });

  ipcMain.handle("hv:prompt-templates-set-active", (_e, workspaceId: string, id: string, on: boolean | null) => {
    if (!workspaces.list().some((w) => path.resolve(w) === path.resolve(workspaceId))) throw new Error("Unknown workspace");
    workspaces.setPromptTemplateActive(workspaceId, id, on);
    void log.append({ type: "prompt-template.activation", workspaceId, data: { id, active: on } });
    promptTemplatesChanged();
    schedulePromptTemplateReload("workspace", workspaceId);
  });

  ipcMain.handle("hv:prompt-templates-get-linked", () => getLinkedPromptTemplateDirs());
  ipcMain.handle("hv:prompt-templates-set-linked", (_e, dirs: string[]) => {
    setLinkedPromptTemplateDirs(Array.isArray(dirs) ? dirs : []);
    promptTemplatesChanged();
    schedulePromptTemplateReload("global", null);
  });
  ipcMain.handle("hv:prompt-templates-add-linked", async (e, dir?: string) => {
    // An explicit dir comes from a caller that already knows the path; no arg
    // opens the picker. Linked dirs are referenced in place, never copied.
    let picked = typeof dir === "string" && dir.trim() ? dir : null;
    if (!picked) {
      const r = await dialog.showOpenDialog(ownerOf(e), { properties: ["openDirectory"], title: "Link a prompts directory" });
      if (r.canceled || !r.filePaths[0]) return getLinkedPromptTemplateDirs();
      picked = r.filePaths[0];
    }
    setLinkedPromptTemplateDirs([...getLinkedPromptTemplateDirs(), picked]);
    promptTemplatesChanged();
    schedulePromptTemplateReload("global", null);
    return getLinkedPromptTemplateDirs();
  });

  // ── §24 Import: local folder + git-URL tarball, both two-phase (scan → pick →
  //    copy), reusing §14's gitImport as-is (it is source-agnostic). ───────────
  interface PromptTemplateImportSession {
    templates: Array<{ id: string; name: string; description: string; argumentHint?: string; hasBashInjection: boolean }>;
    provenance: PromptTemplateProvenance;
    cleanup?: () => void;
  }
  const promptTemplateImports = new Map<string, PromptTemplateImportSession>();
  let promptTemplateImportSeq = 0;
  /**
   * Where commands live in an arbitrary folder or repo: the root itself, each
   * immediate subdirectory (`commands/`, `prompts/`), and `.claude/commands`
   * (dotdirs are skipped by the scanner, and that path is the whole point).
   * Deliberately shallow — Pi's own template loading is not recursive either.
   */
  const scanImportRoot = (root: string): DiscoveredPromptTemplate[] => {
    let subs: string[] = [];
    try {
      subs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => path.join(root, d.name));
    } catch {
      /* unreadable root — the flat scan below returns [] too */
    }
    return [root, ...subs, path.join(root, ".claude", "commands")].flatMap((d) => scanPromptTemplatesDir(d, "managed"));
  };
  const registerPromptTemplateImport = (
    found: DiscoveredPromptTemplate[],
    provenance: PromptTemplateProvenance,
    cleanup?: () => void,
  ): { token: string; templates: PromptTemplateImportSession["templates"] } => {
    const token = `pt-${++promptTemplateImportSeq}-${Date.now()}`;
    const templates = found.map((c) => ({ id: c.id, name: c.name, description: c.description, argumentHint: c.argumentHint, hasBashInjection: c.hasBashInjection }));
    promptTemplateImports.set(token, { templates, provenance, cleanup });
    return { token, templates };
  };
  app.on("will-quit", () => { for (const s of promptTemplateImports.values()) s.cleanup?.(); });

  ipcMain.handle("hv:prompt-templates-import-local", async (e) => {
    const r = await dialog.showOpenDialog(ownerOf(e), { properties: ["openDirectory"], title: "Import prompts from a folder" });
    if (r.canceled || !r.filePaths[0]) return null;
    const found = scanImportRoot(r.filePaths[0]);
    if (found.length === 0) return { token: null, templates: [], error: "No .md prompts found in that folder." };
    return registerPromptTemplateImport(found, { source: "local", importedAt: new Date().toISOString() });
  });

  ipcMain.handle("hv:prompt-templates-import-git", async (_e, url: string) => {
    const archive = parseForgeUrl(String(url));
    if (!archive) return { token: null, templates: [], error: "Unsupported URL. Use a GitHub/GitLab/Bitbucket/Codeberg repo URL." };
    const workDir = path.join(userData, "prompt-templates-import", `dl-${++promptTemplateImportSeq}-${Date.now()}`);
    try {
      const { root, archiveHash } = await downloadAndExtract(archive, workDir);
      const found = scanImportRoot(root);
      if (found.length === 0) { fs.rmSync(workDir, { recursive: true, force: true }); return { token: null, templates: [], error: "No .md prompts found in that repository." }; }
      return registerPromptTemplateImport(
        found,
        { source: "git", sourceUrl: archive.archiveUrl, ref: archive.ref, commitSha: archiveHash, importedAt: new Date().toISOString() },
        () => fs.rmSync(workDir, { recursive: true, force: true }),
      );
    } catch (e) {
      fs.rmSync(workDir, { recursive: true, force: true });
      return { token: null, templates: [], error: e instanceof Error ? e.message : String(e) };
    }
  });

  // Copy the chosen files into the destination dir, confined; approve each.
  ipcMain.handle(
    "hv:prompt-templates-import-select",
    (_e, token: string, ids: string[], scope: "global" | "workspace", workspaceId: string | null) => {
      const session = promptTemplateImports.get(token);
      if (!session) throw new Error("Import session expired — scan again.");
      const chosen = session.templates.filter((c) => ids.includes(c.id));
      // PRD §24: Pi matches an extension command BEFORE expanding a template, so
      // importing a name the bridge owns writes a file that can never run.
      // Refuse the batch and name the clash — the session stays open so the user
      // can deselect it and import the rest.
      const reserved = refuseReservedNames(chosen);
      if (reserved) {
        return { imported: [], reserved, error: `"/${reserved}" is a built-in HappyVibe command — a prompt with that name could never run. Rename it and import again.` };
      }
      const destParent =
        scope === "workspace"
          ? resolveInWorkspace(roots(), workspaceId ?? "", path.join(".agents", "prompts"))
          : managedPromptTemplatesDir(agentDir());
      fs.mkdirSync(destParent, { recursive: true });
      const now = new Date().toISOString();
      const imported: string[] = [];
      for (const c of chosen) {
        const dest = path.join(destParent, path.basename(c.id));
        if (!path.resolve(dest).startsWith(path.resolve(destParent) + path.sep)) continue; // confinement
        fs.copyFileSync(c.id, dest);
        const cmd = readPromptTemplateFile(dest, scope === "workspace" ? "workspace" : "managed");
        promptTemplateRegistry.approve(cmd, now, { enabled: true, provenance: session.provenance });
        imported.push(cmd.name);
        void log.append({ type: "prompt-template.imported", workspaceId: scope === "workspace" ? workspaceId ?? undefined : undefined, data: { name: cmd.name, source: session.provenance.source, scope } });
      }
      session.cleanup?.();
      promptTemplateImports.delete(token);
      promptTemplatesChanged();
      schedulePromptTemplateReload(scope, scope === "workspace" ? workspaceId : null);
      return { imported };
    },
  );

  // ── §25 Plugin marketplaces ───────────────────────────────────────────────
  // Browse a Claude Code marketplace, filter it to the components whose
  // execution funnels through tool_call, and install/remove a plugin as a unit.
  // Nothing here invents a trust mechanism: skills land in skillRegistry,
  // commands in promptTemplateRegistry, servers in mcp.json.
  interface PluginInstallSession {
    marketplaceId: string;
    entry: MarketplaceEntry;
    scan: PluginScan;
    cleanup?: () => void;
  }
  const pluginSessions = new Map<string, PluginInstallSession>();
  let pluginSeq = 0;
  /**
   * The marketplace's own repo, extracted ONCE per run — every bare "./path"
   * entry lives inside it, so without this, opening N first-party plugins
   * downloaded the same ~3 MB N times.
   *
   * Because it is SHARED, a scan session that uses it must not clean it up (see
   * hv:plugins-scan) or dismissing one dialog would delete the tree every other
   * first-party card depends on. It is removed on quit instead.
   */
  const localCheckouts = new Map<string, { dir: string; workDir: string }>();
  const localCheckout = async (url: string): Promise<{ dir: string; workDir: string }> => {
    const hit = localCheckouts.get(url);
    if (hit) return hit;
    const repo = marketplaceRepoArchive(url);
    if (!repo) throw new Error("Could not work out which repo hosts that marketplace.");
    const workDir = path.join(userData, "plugin-import", `mp-${++pluginSeq}-${Date.now()}`);
    const { root } = await downloadAndExtract(
      { archiveUrl: repo.archiveUrl, host: "", owner: "", repo: "", ref: repo.ref },
      workDir,
    );
    const tops = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
    const entry = { dir: tops.length === 1 ? path.join(root, tops[0].name) : root, workDir };
    localCheckouts.set(url, entry);
    return entry;
  };
  app.on("will-quit", () => {
    for (const { workDir } of localCheckouts.values()) {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });

  ipcMain.handle("hv:plugins-marketplaces", () => listMarketplaces());

  ipcMain.handle("hv:plugins-add-marketplace", async (_e, url: string) => {
    const clean = String(url ?? "").trim();
    if (!clean.startsWith("https://")) return { ok: false as const, error: "Use an https URL to a marketplace.json." };
    try {
      // Validates that the URL really is a marketplace before recording it.
      // Its plugins are NOT listed yet: phase 2 indexes a user-added marketplace
      // (see the Notion "Let user add markeplace" page) rather than listing
      // unverified entries the user could click and be refused.
      const parsed = await fetchMarketplace(clean);
      const id = parsed.name || clean;
      addMarketplace({ id, url: clean });
      void log.append({ type: "plugin.marketplace-added", data: { id, url: clean, entries: parsed.entries.length } });
      return { ok: true as const, id, entries: parsed.entries.length };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("hv:plugins-remove-marketplace", (_e, id: string) => removeMarketplace(String(id)));

  /**
   * The browse list. Classified from the ENTRY alone — no per-plugin download,
   * which is what makes 278 rows viable. A rejected row is still returned, with
   * its reason: hiding it makes the store look broken to someone who came
   * looking for a plugin they read about.
   */
  ipcMain.handle("hv:plugins-list", () => ({
    ok: true as const,
    name: OFFICIAL_MARKETPLACE.id,
    generatedAt: CATALOG_GENERATED_AT,
    plugins: PLUGIN_CATALOG,
  }));

  /**
   * Download a plugin at its pinned sha, scan it, and return everything the
   * confirm dialog must show BEFORE anything is written.
   */
  ipcMain.handle("hv:plugins-scan", async (_e, marketplaceId: string, name: string) => {
    let workDir: string | undefined;
    try {
      const cat = PLUGIN_CATALOG.find((p) => p.name === name);
      if (!cat) return { ok: false as const, error: `"${name}" is not in the catalog.` };
      // The catalog carries everything a scan needs, so nothing is fetched to
      // find it — only the plugin itself is downloaded, at the sha it was
      // verified at.
      const entry: MarketplaceEntry = {
        name: cat.name,
        description: cat.description,
        category: cat.category,
        homepage: cat.homepage,
        source: cat.source,
        entryComponents: [],
      };
      let localRoot: string | undefined;
      let cleanup: (() => void) | undefined;
      if (entry.source.repoUrl) {
        // Its own repo — its own working dir, cleaned up with the session.
        workDir = path.join(userData, "plugin-import", `pl-${++pluginSeq}-${Date.now()}`);
        const wd = workDir;
        cleanup = () => fs.rmSync(wd, { recursive: true, force: true });
      } else {
        // A "./path" entry lives in the SHARED marketplace checkout. Deliberately
        // no cleanup: removing it here would delete the tree every other
        // first-party card resolves against.
        const url = listMarketplaces().find((m) => m.id === marketplaceId)?.url ?? OFFICIAL_MARKETPLACE.url;
        localRoot = (await localCheckout(url)).dir;
      }
      const { dir } = await fetchPluginDir(entry.source, workDir ?? localRoot ?? "", localRoot);
      const scan = scanPluginDir(dir, entry.entryComponents);
      const token = `pl-${++pluginSeq}-${Date.now()}`;
      pluginSessions.set(token, {
        marketplaceId: String(marketplaceId),
        entry,
        scan,
        cleanup,
      });
      return {
        ok: true as const,
        token,
        name: scan.name,
        description: scan.description,
        accepted: scan.verdict.accepted,
        reason: scan.verdict.reason,
        sha: entry.source.sha,
        ref: entry.source.ref,
        // A rejected skill is reported but not installable — the UI shows it
        // struck through with the reason rather than pretending it isn't there.
        skills: scan.skills.map((s) => ({
          dir: s.dir, name: s.name, description: s.description, scriptCount: s.scriptCount,
          screen: s.screen.verdict, screenReason: s.screen.reason, pluginRootRefs: s.pluginRootRefs,
        })),
        commands: scan.commands.map((c) => ({ file: c.file, name: c.name, description: c.description })),
        mcpServers: Object.keys(scan.mcpServers),
        dropped: scan.dropped,
      };
    } catch (e) {
      if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle(
    "hv:plugins-install",
    (_e, token: string, sel: { skillDirs: string[]; commandFiles: string[]; mcpKeys: string[] }) => {
      const session = pluginSessions.get(token);
      if (!session) return { ok: false as const, error: "That plugin scan expired — open it again." };
      const { scan, entry, marketplaceId } = session;
      if (!scan.verdict.accepted) {
        return { ok: false as const, error: scan.verdict.reason ?? "That plugin is not supported in HappyVibe." };
      }
      const now = new Date().toISOString();
      const provenance = {
        source: "plugin",
        sourceUrl: entry.source.repoUrl ?? undefined,
        ref: entry.source.ref,
        commitSha: entry.source.sha ?? undefined,
        importedAt: now,
        plugin: scan.name,
        marketplace: marketplaceId,
      };
      try {
        // Commands first: they are the only step that can REFUSE on a name
        // collision, and refusing after copying skills would leave a half
        // install with no plugin record to remove.
        const commands = installPluginCommands(scan, {
          destDir: managedPromptTemplatesDir(agentDir()),
          files: sel.commandFiles ?? [],
        });
        for (const name of commands) {
          const file = path.join(managedPromptTemplatesDir(agentDir()), `${name}.md`);
          // enabled:false, exactly like the skills below — a plugin install must
          // not change what the agent can do until the user switches something
          // on, and the install message says so.
          promptTemplateRegistry.approve(readPromptTemplateFile(file, "managed"), now, { enabled: false, provenance });
        }

        const installed = installPluginSkills(scan, {
          destParent: managedSkillsDir(agentDir()),
          skillDirs: sel.skillDirs ?? [],
        });
        for (const s of installed) {
          // §25: enabled:false. Import approves with enabled:true, and
          // per-workspace activation is opt-OUT, so a 62-skill plugin would
          // otherwise pay every card on every turn the moment it landed.
          skillRegistry.approve(s.skill, now, { enabled: false, provenance });
        }

        const servers: string[] = [];
        for (const key of sel.mcpKeys ?? []) {
          const cfg = scan.mcpServers[key];
          if (!cfg) continue;
          // normalize first: a plugin's non-auth header (Miro's X-AI-Source)
          // otherwise suppresses the adapter's OAuth auto-detection, so the
          // server connects unauthenticated in a session even though signing in
          // on the MCP page worked. See plugins/mcpImport.ts.
          // origin is what lets removal take these with it — it must be on the
          // FIRST write or the install is unattributable forever.
          // docs-round #25: written OFF. The adapter neither lists nor connects it until
          // Connect (hv:mcp-connect-flow) removes the flag.
          writeMcpServer(globalMcpFile(), key, pluginServerEntry(cfg, scan.name, marketplaceId), { failIfExists: true });
          track("mcp_server_added", mcpParams("plugin", cfg));
          servers.push(key);
        }

        session.cleanup?.();
        pluginSessions.delete(token);
        void log.append({
          type: "plugin.installed",
          data: { plugin: scan.name, marketplace: marketplaceId, sha: entry.source.sha,
                  skills: installed.length, commands: commands.length, servers: servers.length,
                  dropped: scan.dropped },
        });
        if (installed.length > 0) { skillsChanged(); scheduleSkillReload("global", null); }
        if (commands.length > 0) { promptTemplatesChanged(); schedulePromptTemplateReload("global", null); }
        return {
          ok: true as const,
          skills: installed.map((s) => s.skill.name),
          substituted: installed.reduce((n, s) => n + s.substituted, 0),
          commands,
          servers,
        };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    },
  );

  /**
   * What is installed, grouped by plugin — derived from the same provenance and
   * origin links removal uses, so the list cannot disagree with what Remove
   * would actually take away.
   */
  ipcMain.handle("hv:plugins-installed", () => {
    const byPlugin = new Map<string, { plugin: string; marketplace?: string; skills: string[]; commands: string[]; servers: string[] }>();
    const bucket = (name: string, marketplace?: string): { plugin: string; marketplace?: string; skills: string[]; commands: string[]; servers: string[] } => {
      const cur = byPlugin.get(name) ?? { plugin: name, marketplace, skills: [], commands: [], servers: [] };
      byPlugin.set(name, cur);
      return cur;
    };
    for (const s of scanSkillsDir(managedSkillsDir(agentDir()), "managed")) {
      const p = skillRegistry.record(s.id)?.provenance;
      if (p?.plugin) bucket(p.plugin, p.marketplace).skills.push(s.name);
    }
    for (const c of scanPromptTemplatesDir(managedPromptTemplatesDir(agentDir()), "managed")) {
      const p = promptTemplateRegistry.record(c.id)?.provenance;
      if (p?.plugin) bucket(p.plugin, p.marketplace).commands.push(c.name);
    }
    for (const [name, cfg] of Object.entries(readMcpFile(globalMcpFile()).mcpServers)) {
      const origin = (cfg as { origin?: { plugin?: string; marketplace?: string } }).origin;
      if (origin?.plugin) bucket(origin.plugin, origin.marketplace).servers.push(name);
    }
    return [...byPlugin.values()].sort((a, b) => a.plugin.localeCompare(b.plugin));
  });

  /**
   * Remove everything a plugin installed, found by its provenance/origin link
   * rather than from a plugin registry we would have to keep in sync with disk.
   */
  /**
   * §25 round 12 — enable everything this plugin installed, in place.
   *
   * The install banner used to be a checklist naming three other pages. It now
   * acts, and this is what it calls.
   *
   * Why a handler rather than ids in the banner: hv:plugins-install returns
   * skill NAMES, while skillsSetEnabled takes a skill's ID (its directory).
   * Rather than plumb a second identifier over the wire, this reuses the exact
   * provenance link hv:plugins-remove scans — so what gets enabled cannot
   * disagree with what got installed.
   *
   * It does NOT reverse the 2026-08-04 rule that an install activates nothing:
   * the click is still the user's gesture, it has just stopped being a hunt.
   */
  ipcMain.handle("hv:plugins-enable-installed", (_e, plugin: string) => {
    const id = String(plugin);
    const now = new Date().toISOString();
    let skills = 0;
    let commands = 0;
    try {
      for (const sk of scanSkillsDir(managedSkillsDir(agentDir()), "managed")) {
        if (skillRegistry.record(sk.id)?.provenance?.plugin !== id) continue;
        skillRegistry.setEnabled(sk.id, true, now);
        skills++;
      }
      for (const c of scanPromptTemplatesDir(managedPromptTemplatesDir(agentDir()), "managed")) {
        if (promptTemplateRegistry.record(c.id)?.provenance?.plugin !== id) continue;
        promptTemplateRegistry.setEnabled(c.id, true, now);
        commands++;
      }
      // Same follow-through as the install path, or the session keeps the old set.
      if (skills > 0) { skillsChanged(); scheduleSkillReload("global", null); }
      if (commands > 0) { promptTemplatesChanged(); schedulePromptTemplateReload("global", null); }
      void log.append({ type: "plugin.enabled", data: { plugin: id, skills, commands } });
      return { ok: true as const, skills, commands };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("hv:plugins-remove", (_e, plugin: string) => {
    const id = String(plugin);
    const now = new Date().toISOString();
    const removedSkills: string[] = [];
    const removedCommands: string[] = [];
    try {
      for (const s of scanSkillsDir(managedSkillsDir(agentDir()), "managed")) {
        if (skillRegistry.record(s.id)?.provenance?.plugin !== id) continue;
        removeSkillDir(s.id, [managedSkillsDir(agentDir())]);
        skillRegistry.forget(s.id, now);
        removedSkills.push(s.name);
      }
      for (const c of scanPromptTemplatesDir(managedPromptTemplatesDir(agentDir()), "managed")) {
        if (promptTemplateRegistry.record(c.id)?.provenance?.plugin !== id) continue;
        removePromptTemplateFile(c.id, [managedPromptTemplatesDir(agentDir())]);
        promptTemplateRegistry.forget(c.id, now);
        removedCommands.push(c.name);
      }
      const servers = findPluginServers(globalMcpFile(), id);
      for (const name of servers) {
        const cfg = readMcpFile(globalMcpFile()).mcpServers[name];
        // Pi finds a server by name, so its sign-in is revoked BEFORE the entry goes
        // (removeServerInOrder). Not awaited: a slow logout must not hold the uninstall.
        void removeServerInOrder({ stillUsed: !cfg?.url, logout: () => piMcpLogout(piCli(), name), write: () => writeMcpServer(globalMcpFile(), name, null) });
      }
      void log.append({ type: "plugin.removed", data: { plugin: id, skills: removedSkills.length, commands: removedCommands.length, servers: servers.length } });
      if (removedSkills.length > 0) { skillsChanged(); scheduleSkillReload("global", null); }
      if (removedCommands.length > 0) { promptTemplatesChanged(); schedulePromptTemplateReload("global", null); }
      if (servers.length > 0) scheduleMcpReload("global", null);
      return { ok: true as const, skills: removedSkills, commands: removedCommands, servers };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // Remove a command: managed/workspace/claude → delete the file, bundled →
  // refused (it is reinstalled at startup), linked → drop the DIRECTORY
  // reference only (those files belong to another tool).
  ipcMain.handle("hv:prompt-templates-delete", (_e, id: string, _workspaceId: string | null) => {
    if (!promptTemplateRoot(id)) return { ok: false as const, error: "That prompt no longer exists." };
    const cmd = readKnownPromptTemplate(id);
    const plan = planPromptTemplateRemoval({ id: cmd.id, source: cmd.source });
    if (plan.action === "refused") return { ok: false as const, error: plan.reason ?? "This prompt cannot be deleted." };
    try {
      if (plan.action === "unlink") {
        const linked = getLinkedPromptTemplateDirs();
        const root = linked.find((d) => path.resolve(d) === path.resolve(plan.path));
        if (!root) return { ok: false as const, error: "That linked directory is no longer configured." };
        setLinkedPromptTemplateDirs(linked.filter((d) => d !== root));
      } else {
        removePromptTemplateFile(plan.path, [
          managedPromptTemplatesDir(agentDir()),
          ...workspaces.list().map((w) => workspacePromptTemplatesDir(w)),
        ]);
      }
      promptTemplateRegistry.forget(id, new Date().toISOString());
      void log.append({ type: "prompt-template.deleted", data: { id, name: cmd.name, source: cmd.source, action: plan.action } });
      promptTemplatesChanged();
      // Derive the workspace from the command's own path (a caller-supplied id
      // that didn't match meant no respawn and a still-loaded deleted command —
      // the §14 bug this mirrors).
      const owner = cmd.source === "workspace"
        ? workspaces.list().find((w) => path.resolve(workspacePromptTemplatesDir(w)) === path.resolve(path.dirname(id))) ?? null
        : null;
      schedulePromptTemplateReload(owner ? "workspace" : "global", owner);
      return { ok: true as const, action: plan.action };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Promote a workspace prompt to global: copy into the managed
  // dir, approved — same content, so the trust carries over.
  ipcMain.handle("hv:prompt-templates-promote", (_e, id: string) => {
    const root = promptTemplateRoot(id);
    const fromWorkspace = !!root && workspaces.list().some((w) => path.resolve(workspacePromptTemplatesDir(w)) === path.resolve(root));
    if (!fromWorkspace) throw new Error("Only workspace prompts can be promoted.");
    const destParent = managedPromptTemplatesDir(agentDir());
    fs.mkdirSync(destParent, { recursive: true });
    const dest = path.join(destParent, path.basename(id));
    fs.copyFileSync(id, dest);
    const promoted = readPromptTemplateFile(dest, "managed");
    promptTemplateRegistry.approve(promoted, new Date().toISOString(), { enabled: true, provenance: { source: "promoted", importedAt: new Date().toISOString() } });
    void log.append({ type: "prompt-template.promoted", data: { name: promoted.name, from: id, to: dest } });
    promptTemplatesChanged();
    schedulePromptTemplateReload("global", null);
    return dest;
  });

  // Live on-disk change detection for the managed prompts dir (workspace command
  // dirs ride the workspace watcher above). An edit flips an approved command
  // back to needs-review, so the renderer must re-fetch.
  const managedPromptsDir = managedPromptTemplatesDir(agentDir());
  fs.mkdirSync(managedPromptsDir, { recursive: true });
  try {
    let promptTemplateWatchTimer: ReturnType<typeof setTimeout> | undefined;
    const cw = fs.watch(managedPromptsDir, () => {
      clearTimeout(promptTemplateWatchTimer);
      promptTemplateWatchTimer = setTimeout(() => promptTemplatesChanged(), 200);
    });
    app.on("will-quit", () => { try { cw.close(); } catch { /* already closed */ } });
  } catch {
    /* watch unsupported — renderer re-fetches on navigation */
  }

  /**
   * §22 round 19: a provider configured through the ENVIRONMENT never passes
   * through providersChanged(), so a fresh profile with a key in `.env` starts
   * up already configured and already default-less. One fire-and-forget pass at
   * boot closes that, and costs nothing on every later launch because a default
   * is then set.
   */
  void (async () => {
    if (getDefaultModel()) return;
    if (!Object.values(providerKeyStatus()).some(Boolean) && authJsonProviders(agentDir()).length === 0) return;
    await ensureDefaultModel();
  })().catch(() => { /* the spawn refusal still explains a missing model */ });

  // §38: the live facts the updater's restart gate needs. Returned rather than
  // exported because they are closure state — and handed to index.ts, never
  // imported by update/, so ipc.ts keeps not importing anything Electron-only.
  return {
    liveSessions: () => manager.activeIds().map((id) => ({ id, title: index.get(id)?.title ?? "" })),
    isIdle: (id) => activity.isIdle(id),
    pendingSessionIds: () => pendingUi.list().map((p) => p.sessionId),
    terminalsOpen: () => terminals.list().length,
    audit: (data) => void log.append({ type: "app.update", data }),
    send,
  };
}
