import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DUR, flyGhost } from "./motion";
import { usePresence } from "./usePresence";
import { ChangesPanel } from "./components/ChangesPanel";
import { RightRail, type DrawerPanel } from "./components/RightRail";
import { badgeTint, clampDrawer, summarise } from "./gitui";
import { Sidebar, groupFor, type View } from "./components/Sidebar";
import { ChatView, ChatWelcome } from "./components/ChatView";
import { ModelsView } from "./components/ModelsView";
import { PermissionsView } from "./components/PermissionsView";
import { SystemPromptView } from "./components/SystemPromptView";
import { OnBehalfView } from "./components/OnBehalfView";
import { DashboardView } from "./components/DashboardView";
import { AuditView } from "./components/AuditView";
import { ChangelogView } from "./components/ChangelogView";
import { PrivacyView } from "./components/PrivacyView";
import { type ForkOrigin, type TranscriptItem } from "./components/Transcript";
import { PLAN_DISMISS_KEY, type PlanCardData } from "./components/PlanCard";
import { PermissionModal } from "./components/PermissionModal";
import { describeProviderError, resumedText, retryNoticeText } from "../../main/providerError";
import { adoptDraft, carryDraft, dropDraft } from "./composerDrafts";
import { rewindActions, tailToolCallIds, type RewindScope } from "./rewind";
import { forkMarkerIndex, stampPiTs } from "./fork";
import { reloadNotice, reloadNoticeTitle } from "./reloadNotice";
import { WorkspaceSettingsView } from "./components/WorkspaceSettingsView";
import { OnboardingDialog } from "./components/OnboardingDialog";
import { FeedbackDialog } from "./components/FeedbackDialog";
import { drawOffset, pulseDecision, PULSE_TIMING } from "./sessionPulse";
import { STAR_DELAY_MS, STAR_SNOOZE_DAYS, STAR_URL, starDue } from "./starNudge";
import { StarNudge } from "./components/StarNudge";
import { ShortcutsView } from "./components/ShortcutsView";
import { AppearanceView } from "./components/AppearanceView";
import { eventToBinding, formatBinding, resolveBindings, type ShortcutId } from "./shortcuts";
import {
  dropSession,
  headFor,
  parseDangerous,
  parsePermission,
  parsePlan,
  parseReadonlyRun,
  parsePlanBlocked,
  type PermissionChoice,
  type QueuedPrompt,
} from "./permission";
import { answersSummary, parseAskUser, type AskAnswer } from "./askUser";
import { AskUserModal } from "./components/AskUserModal";
import { applyQueueUpdate, emptyQueue, takeCleared, type QueueState } from "./queue";
import { parseContextAck, parseContextFiles, parseContextSnapshot, type ContextSnapshot } from "./context";
import { AgentsView } from "./components/AgentsView";
import { MemoryView } from "./components/MemoryView";
import { SchedulesView } from "./components/SchedulesView";
import { MissedRunsDialog } from "./components/MissedRunsDialog";
import { scheduleSubtitle } from "./schedulesCopy";
import type { Schedule as HvSchedule } from "../../main/schedules";
import type { HvScheduleDrawerRequest } from "./hv";
import { SkillsView } from "./components/SkillsView";
import { PromptTemplatesView } from "./components/PromptTemplatesView";
import { PluginsView } from "./components/PluginsView";
import { applyPromptTemplatePair } from "./promptTemplatePair";
import { toTranscriptItems } from "./restoreMap";
import { dialogHost } from "./paneDialog";
import { McpView } from "./components/McpView";
import { AllToolsView } from "./components/AllToolsView";
import { BuiltinToolsView } from "./components/BuiltinToolsView";
import { applySubagentStarted, asyncResultInfo, delegationLabel, findByRunId, isSubagentQuery, isSubagentTool, mergeTrace, parseAgents, parseBrowserEvent, parseSubagentEvent, parseTerminalEvent, parseTools, agentTokenCost, runLabel, traceFromEnd, traceFromUpdate, type AgentInfo, type DelegationChild, type DelegationRun, type SubagentEvent, type ToolInfo } from "./agents";
import { applyDelta, updateToolCard, mergeIntoLastAssistant, indexTools, stampApproval } from "./streaming";
import { sendOutcome } from "./sendOutcome";
import { parseDocumentChips, stripInjectedBlocks } from "./mentions";
import type { Activity, ToolDraft } from "./busyStatus";
import { attachmentUrl, buildImages, type ImageAttachment, type DocumentAttachment } from "./composer";
import {
  activateTab, allChats, chatTabCount, visibleChats, allFiles, allTerminals, bufferKey, chatTab, closePane, closeSessionTabs, closeTab, emptyTabs, focusPane, activeTabOf,
  isChatTab, isTermTab, liveSlots, moveTab, openChat, openFile, openTerminal, paneOf, sessionOf, setSize, splitAt, splitOptions, termTab, terminalOf,
  allBrowsers, browserOf, browserTab, isBrowserTab, openBrowserTab,
  crossDividerSpans,
  type TabId, type WorkspaceTabs,
} from "./tabs";
import { TabStrip } from "./components/TabStrip";
import { TerminalTab } from "./components/TerminalTab";
import { BrowserTab } from "./components/BrowserTab";
import { TerminalView } from "./components/TerminalView";
import { VoiceView } from "./components/VoiceView";
import { restoreLayout } from "./layoutPersist";
import { uiGet, uiSet } from "./uiStore";
import { buildGridStyle, paneEdges, paneNeighbours, topRightSlot } from "./paneGrid";
import { watchTargets } from "./watchTargets";
import { FileTree } from "./components/FileTree";
import { FileTab } from "./components/FileTab";
import { AgentsMdPanel } from "./components/AgentsMdPanel";
import type { SessionStats } from "./context";
import { basename as tabBasename } from "./tabs";
// Shared tool-name knowledge with the bridge (precedent: toolLabel.ts ← hv-mcp).
import { delegationAgent, isWaitTool } from "../../../pi-runtime/extensions/hv-rules";
import { Banner } from "./components/Banner";
import { NavContext, type NavTarget } from "./components/GoTo";
import { DocsLink, OpenDocsContext } from "./components/DocsLink";
import { usePrivacy } from "./privacy";
import { GuideView } from "./components/GuideView";
import { docUrl, docsIndexUrl } from "./docsLinks";
import { basicsPatch, chipsFor, DEFAULT_SWITCHES, folderHasCode, ONBOARDING_COPY, shouldShowOnboarding, type KitDraft, type KitItems, type KitSwitches } from "./onboarding";
import { coreToolNames } from "../../../pi-runtime/extensions/hv-builtins";
import { ipcMessage } from "./ipcError";
import { screenView, trackUi } from "./usage";
import type { UsageParams } from "../../main/usage/events";

type KeyState = "loading" | "missing" | "present";
export type SessionStatus = "running" | "crashed" | "waking";

// §23: plan-mode transition tools — never rendered as raw tool cards.
const PLAN_TOOL_NAMES = new Set(["plan_complete", "plan_start", "plan_status_update"]);

export default function App(): React.JSX.Element {
  const [keyState, setKeyState] = useState<KeyState>("loading");
  const [view, setView] = useState<View>("chat");
  const [workspaces, setWorkspaces] = useState<string[]>([]);
  /**
   * §29: each project's linked worktrees, keyed by the project's path. Pushed
   * by main whenever git's answer changes — including a worktree somebody made
   * in their own terminal, which reaches us through the `.git` watch.
   */
  const [worktrees, setWorktrees] = useState<Record<string, HvWorktreeInfo[]>>({});
  // §4 Windows round: which shell tool the agent actually got. Probed ONCE at boot —
  // it only changes when the user installs Git, and that takes effect on the next
  // session anyway (spawn re-probes), so a live subscription would buy nothing.
  const [agentShell, setAgentShell] = useState<"bash" | "powershell" | null>(null);
  useEffect(() => {
    void window.hv.agentShell().then((r) => setAgentShell(r.shell)).catch(() => setAgentShell(null));
  }, []);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<Record<string, TranscriptItem[]>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [statuses, setStatuses] = useState<Record<string, SessionStatus>>({});
  const [turns, setTurns] = useState<Record<string, number>>({});
  const [crashCodes, setCrashCodes] = useState<Record<string, number>>({});
  // B2: pending steering/follow-up queue per session (mirrors Pi queue_update).
  const [queues, setQueues] = useState<Record<string, QueueState>>({});
  const queueRef = useRef<Record<string, QueueState>>({});
  // Fresh sessions snapshot for the (stale-closure) ui-request handler — the
  // listener effect runs once, so it can't read the `sessions` state directly.
  const sessionsRef = useRef<SessionMeta[]>([]);
  /**
   * §35: the one-shot subscription effect is registered before `navigate` and
   * `openSession` exist, and it must not re-run — resubscribing on every render
   * would re-request the schedules list on each keystroke. Refs, not deps.
   */
  const navigateRef = useRef<((t: NavTarget) => void) | null>(null);
  const openSessionRef = useRef<((id: string) => void | Promise<void>) | null>(null);
  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  // Per-session permission prompt queues (B4): the modal shows the focused
  // session's oldest pending prompt; the rest badge the sidebar + dock.
  const [uiQueue, setUiQueue] = useState<QueuedPrompt[]>([]);
  /** §7 round 23: prompts per session ACROSS windows — main computes it. */
  const [pendingBySession, setPendingBySession] = useState<Record<string, number>>({});
  /** §7 round 23: the OTHER windows, for the drag-free "Move to Window 2". */
  const [allWindows, setAllWindows] = useState<Array<{ id: number; label: string }>>([]);
  // Sessions currently in /hv-dangerous mode (bridge-notified, never persisted).
  const [dangerous, setDangerous] = useState<Record<string, boolean>>({});
  // §23: per-session plan mode + current plan-file path (bridge-notified; SURVIVES
  // respawn — the bridge re-emits hv.plan on session_start).
  const [planMode, setPlanMode] = useState<Record<string, { enabled: boolean; planPath?: string }>>({});
  // §35: sessions that are scheduled read-only runs, by id — the pill, and the
  // reason the plan toggle is hidden for them.
  const [readonlyRuns, setReadonlyRuns] = useState<Record<string, boolean>>({});
  const [schedules, setSchedules] = useState<HvSchedule[]>([]);
  const [schedulePrefill, setSchedulePrefill] = useState<Partial<HvSchedule> | null>(null);
  const [scheduleDrawerReq, setScheduleDrawerReq] = useState<HvScheduleDrawerRequest | null>(null);
  const [missedOpen, setMissedOpen] = useState(false);
  /** The model list for the drawer's optional per-schedule override. */
  const [scheduleModels, setScheduleModels] = useState<Array<{ provider: string; id: string; name: string }>>([]);
  // §23 round 9: the session's active plan, so a plan whose card was compacted
  // out of the transcript stays reachable. Seeded by openSession (survives a
  // renderer reload) and by the session_start hv.plan replay (survives a
  // respawn); kept live by hv:plan-changed.
  const [activePlan, setActivePlan] = useState<Record<string, PlanCardData>>({});
  // §13 round 6: global Plan-mode built-in toggle (Settings → All Tools). Drives
  // whether the composer chip/top-bar affordance render at all — main also
  // bails hv:plan-set/-implement/-discard when this is off (belt + suspenders,
  // main is the enforcement; this is so the chip isn't a dead click).
  const [planBuiltinOn, setPlanBuiltinOn] = useState(true);
  // §14 round 6: per-session skills — what the session LOADED (manifest, from
  // main) and which of them the agent actually reached for (hv.skill notifies).
  const [skillsLoaded, setSkillsLoaded] = useState<Record<string, Array<{ name: string; scope: string }>>>({});
  const [skillsUsed, setSkillsUsed] = useState<Record<string, string[]>>({});
  useEffect(() => { void window.hv.builtinsGet().then((b) => setPlanBuiltinOn(b.plan)); }, []);
  // §23: tool-call ids blocked by plan mode → their cards render "skipped".
  const planBlocked = useRef<Record<string, Set<string>>>({});
  // B5: latest context breakdown snapshot per session (from hv.context notify).
  const [contextSnapshots, setContextSnapshots] = useState<Record<string, ContextSnapshot>>({});
  // B5: the default model's context window — fallback for the estimated gauge.
  const [fallbackWindow, setFallbackWindow] = useState<number | null>(null);
  // B6: agent + tool inventories (from hv.agents / hv.tools notifies).
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [tools, setTools] = useState<ToolInfo[] | null>(null);
  // W1.2/V2.C1: active subagent delegations per session, keyed by toolCallId
  // (multiple concurrent runs stack). During delegation the main chat goes
  // silent (main agent is blocked), so these drive the sticky run section at
  // the top of the chat scroll area — the run lives OUTSIDE the chat flow (PRD
  // "Subagents"). Completed runs linger ~2.5s (outcome + slide-away) before removal.
  const [delegations, setDelegations] = useState<Record<string, Record<string, DelegationRun>>>({});
  const delegationsRef = useRef<Record<string, Record<string, DelegationRun>>>({});
  useEffect(() => { delegationsRef.current = delegations; }, [delegations]);
  const [error, setError] = useState<string | null>(null);
  // §22 round 19: the first-run wizard. Shown on an untouched install only
  // (shouldShowOnboarding — the flag alone is not a migration), and dismissing
  // it is permanent: §7 round 8 deleted the Help entry and §22 round 17
  // confirmed no re-open path.
  const [onboarding, setOnboarding] = useState(false);
  // B5: default model's context window feeds the estimated-gauge fallback.
  const loadFallbackWindow = async (): Promise<void> => {
    try {
      // ensureDefaultModel, not getProviders: step 1's doors (and a local runner found at
      // boot) announce the provider BEFORE main has picked the default, and a null here
      // used to settle the kit as "full" on a 4k model.
      const defaultModel = await window.hv.ensureDefaultModel();
      if (!defaultModel) return;
      const models = await window.hv.listModels();
      const m = models.find((x) => x.provider === defaultModel.provider && x.id === defaultModel.modelId);
      if (m?.contextWindow) setFallbackWindow(m.contextWindow);
    } catch { /* no provider configured yet — gauge just shows nothing */ }
  };
  // §22 kit: what the preset is decided from. Both change when step 1 connects a
  // model (images = an OpenRouter key), so both are re-read then, and the dialog is
  // handed `undefined` as its window until they have SETTLED — never a stale null.
  const [imagesAvailable, setImagesAvailable] = useState(false);
  const [kitInputsReady, setKitInputsReady] = useState(false);
  const [kitItems, setKitItems] = useState<KitItems | null>(null);
  const [kitSwitches, setKitSwitches] = useState<KitSwitches | null>(null);
  // §22 kit: the window has to be known AFTER step 1 connects the model, not just at boot.
  // Also keeps the gauge's estimated fallback right for the first session.
  useEffect(() => {
    if (keyState !== "present") { setKitInputsReady(false); return; }
    void Promise.all([
      loadFallbackWindow(),
      onboarding ? window.hv.imageSettings().then((i) => setImagesAvailable(i.available)).catch(() => {}) : null,
    ]).then(() => { if (onboarding) setKitInputsReady(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadFallbackWindow only calls a setter
  }, [keyState, onboarding]);
  /**
   * §36: the star nudge. Armed by a timer below, not by a render-driven
   * decision — unlike §34's pulse it depends on nothing but wall time.
   */
  const [starNudge, setStarNudge] = useState(false);
  /**
   * §34: whether this build can collect feedback at all. `available` is false
   * when the channel has no publishable key, and then NEITHER surface mounts —
   * "don't show what cannot work" (§20). Read once at boot; the channel cannot
   * change while the app runs.
   */
  const [feedbackInfo, setFeedbackInfo] = useState<{ available: boolean; fastPulse: boolean }>({ available: false, fastPulse: false });
  // Privacy round: the megaphone and the pulse also need their switch. Null until main
  // answers, which hides both, so a surface the user turned off never flashes at boot.
  const [privacy] = usePrivacy();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  /**
   * §34: when each session was opened IN THIS APP RUN, plus its one random
   * offset. "How is this session going" is about this sitting, not about a
   * session created last week, so the clock starts when the session appears
   * here rather than at createdAt.
   */
  const pulseClock = useRef<Record<string, { openedAt: number; offsetMs: number }>>({});
  const [pulseShow, setPulseShow] = useState<Record<string, boolean>>({});
  /**
   * §34: answered or dismissed, for this app run. It lives HERE rather than in
   * SessionPulse because that component is remounted by any change that
   * recreates it, and the first cut lost the fact on every turn — the row came
   * back to someone who had just rated it.
   */
  const [pulseDone, setPulseDone] = useState<Record<string, boolean>>({});
  /** §34: compactions this sitting — a number the pulse reports, nothing else reads. */
  const [compactions, setCompactions] = useState<Record<string, number>>({});
  // First-prompt suggestion chips. They INSERT and never send (§27's refused
  // auto-send), live only until the first send, and are branched on what the
  // folder actually holds — an empty one gets prompts that CREATE a codebase,
  // which is why no sample project is bundled.
  const [chips, setChips] = useState<readonly string[] | null>(null);
  // W1.4: workspace whose settings modal is open (gear on a sidebar workspace row).
  const [wsSettings, setWsSettings] = useState<string | null>(null);
  // W2.2: center tabs (chat + open files), PER-WORKSPACE — switching sessions
  // within a workspace keeps them; another workspace has its own set. The
  // docked file-tree pane is a global toggle (closed by default).
  const [tabsByWs, setTabsByWs] = useState<Record<string, WorkspaceTabs>>({});
  // §26. Terminals live in MAIN; this is only what the view needs to label a
  // tab and decide whether closing it needs a confirm.
  const [terminals, setTerminals] = useState<Record<string, HvTerminalInfo>>({});
  /**
   * §26 part 2: the terminals each SESSION's agent started, and the only thing
   * about them the `terminals` map above does not already carry — the model's
   * intent and when it began. Title and running-state are read from that map,
   * which the push channel keeps live, so an exited terminal drops out of the
   * card stack with no extra bookkeeping.
   */
  const [agentTerms, setAgentTerms] = useState<
    Record<string, Record<string, { intent: string; startedAt: number; toolCallId?: string; title?: string; leaving?: true }>>
  >({});
  /**
   * §28: every live browser pane, keyed by id. Main owns the panes and pushes
   * state (url/title/loading/blocked/crashed) — the renderer never derives it,
   * for the same reason the terminal map is main-fed: the pane outlives us.
   */
  const [browsers, setBrowsers] = useState<Record<string, HvBrowserInfo>>({});
  /**
   * §28: page-element comments waiting in a composer, per session. They STACK
   * (the user picks several, then decides when to send) — the composer's
   * existing attachment pattern, applied to a different kind of attachment.
   */
  const [pageRefs, setPageRefs] = useState<Record<string, Array<{ selector: string; label: string; outerHTML: string; comment: string; thumbnail?: string }>>>({});
  /**
   * §28: which SESSION owns each browser pane, learned from the `opened` notify
   * (which main sends for an adopted pane too, not just a created one).
   *
   * It decides where a page comment goes. Without it the comment went to
   * whichever chat was last clicked, which is usually — but not reliably — the
   * agent driving the page. A ⌘B pane has no owner and falls back to that chat.
   */
  const [browserOwners, setBrowserOwners] = useState<Record<string, string>>({});
  /**
   * §26 part 2: ending a session that started terminals asks, with two NAMED
   * outcomes. Silently killing a dev server because a chat closed is hostile;
   * silently leaking one is worse. Held as a promise resolver so the delete
   * flow can simply await the answer.
   */
  const [termConfirm, setTermConfirm] = useState<{
    terms: Array<{ id: string; title: string }>;
    resolve: (d: "stop" | "keep" | null) => void;
  } | null>(null);
  const [termSettings, setTermSettings] = useState<HvTerminalSettings | null>(null);
  /**
   * §27 round 2: voice settings live HERE, not inside useDictation.
   *
   * Same ownership as termSettings and for the same reason: several ChatViews
   * are mounted at once, and a hook-local fetch happens once at mount — so a
   * toggle on the Voice page would never reach a composer that was already
   * open. App owning it makes both toggles apply instantly, with no new
   * broadcast channel to keep in sync.
   */
  const [voiceSettings, setVoiceSettings] = useState<HvVoiceSettings | null>(null);
  // Gate the layout WRITER until the stored layout has been read back, or the
  // first render's empty {} would overwrite it before it ever loaded.
  const [layoutLoaded, setLayoutLoaded] = useState(false);
  /**
   * Which workspace's tabs the center area shows. Its own state rather than a
   * projection of the selected session — see the note on `wsId` below for the
   * blank-center bug that caused.
   */
  /**
   * §26: seeded from localStorage, like the sidebar rail and the settings group
   * above — the active workspace is a pure UI cursor of exactly that class.
   *
   * This is load-bearing for the persisted layout rather than a nicety. Without
   * it a reload restored tabsByWs correctly and then rendered the WELCOME
   * screen, because `wsId` resolves through activeWs and there was nothing to
   * resolve: the tabs were all there, addressed to a workspace nobody was
   * looking at. Found in the GUI, not by a test — no unit could have seen it.
   */
  const [activeWs, setActiveWs] = useState<string | null>(() => uiGet("hv:active-ws"));
  // Read by the mount-once RPC listener below, which would otherwise keep seeing the
  // workspace that was active when the app started.
  const activeWsRef = useRef(activeWs);
  useEffect(() => { activeWsRef.current = activeWs; }, [activeWs]);
  useEffect(() => {
    if (activeWs) uiSet("hv:active-ws", activeWs);
  }, [activeWs]);
  /**
   * §7 round 13: ONE drawer, two panels, one at a time — the rail icon selects
   * which, and pressing the lit one closes it. Which panel is open is
   * remembered PER WORKSPACE: a branch bar and a file list are a place you were
   * working, and losing it on every workspace switch is a tax.
   */
  const [drawerByWs, setDrawerByWs] = useState<Record<string, DrawerPanel>>(() => {
    try {
      return JSON.parse(uiGet("hv:drawer-panel") ?? "{}") as Record<string, DrawerPanel>;
    } catch {
      return {};
    }
  });
  const drawerPanel: DrawerPanel | null = (activeWs && drawerByWs[activeWs]) || null;
  const setDrawerPanel = (panel: DrawerPanel | null): void => {
    if (!activeWs) return;
    setDrawerByWs((m) => {
      const next = { ...m };
      if (panel) next[activeWs] = panel;
      else delete next[activeWs];
      uiSet("hv:drawer-panel", JSON.stringify(next));
      return next;
    });
  };
  /** The rail's contract: press a panel to show it, press the lit one to close. */
  const toggleDrawer = (panel: DrawerPanel): void => {
    // §39: opening the changes or files panel. Features are keyed by
    // workspace here — the drawer belongs to the workspace, not a session.
    if (drawerPanel !== panel && (panel === "changes" || panel === "files")) {
      trackUi("panel_opened", { panel: panel === "changes" ? "git" : "files" });
      if (panel === "changes" && activeWs) window.hv.usageFeature(activeWs, "git_panel");
    }
    setDrawerPanel(drawerPanel === panel ? null : panel);
  };
  /**
   * Width is per PANEL, not per workspace and not shared: a tree of filenames
   * is comfortable at 256 while the Changes panel has a branch bar, a message
   * box, a file list, stashes and history to fit. Sharing one number is what
   * made Changes feel cramped when it was a tab in the file drawer.
   */
  const [drawerWidths, setDrawerWidths] = useState<Record<DrawerPanel, number>>(() => ({
    files: clampDrawer(Number(uiGet("hv:drawer-width:files")) || 256),
    changes: clampDrawer(Number(uiGet("hv:drawer-width:changes")) || 340),
  }));
  const drawerWidth = drawerWidths[drawerPanel ?? "files"];
  const setDrawerWidth = (px: number): void => {
    const panel = drawerPanel ?? "files";
    const w = clampDrawer(px);
    setDrawerWidths((prev) => ({ ...prev, [panel]: w }));
    uiSet(`hv:drawer-width:${panel}`, String(w));
  };
  // §29: the working tree's state for the ACTIVE workspace — a property of the
  // tree, deliberately not of any session, because several sessions can be
  // acting on the same files.
  const [gitStatus, setGitStatus] = useState<HvGitStatusPayload | null>(null);
  const [gitAvailable, setGitAvailable] = useState(true);
  const gitSummary = useMemo(() => summarise(gitStatus?.status?.files ?? []), [gitStatus]);
  // F6: collapsible sidebar (slim icon rail); persisted across launches.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => uiGet("hv:sidebar-collapsed") === "1");
  useEffect(() => { uiSet("hv:sidebar-collapsed", sidebarCollapsed ? "1" : "0"); }, [sidebarCollapsed]);
  // §7 round 18: ⌘K opens the sidebar's session filter. A COUNTER, not a
  // boolean — pressing it twice must re-focus the field, and a boolean already
  // true fires no effect in the sidebar.
  const [searchNonce, setSearchNonce] = useState(0);
  // Round 8: the sidebar's Settings group, open or not — persisted like the rail.
  const [settingsOpen, setSettingsOpen] = useState(() => uiGet("hv:settings-open") === "1");
  useEffect(() => { uiSet("hv:settings-open", settingsOpen ? "1" : "0"); }, [settingsOpen]);
  /**
   * §16 round 18: which of the four settings groups are open. INDEPENDENT, not
   * an accordion — one-open-at-a-time would shut a group whenever `navigate()`
   * opened another, which is auto-collapse-on-navigation by another name.
   *
   * Lives here rather than in the sidebar for the same reason `settingsOpen`
   * does: `navigate()` has to open the group holding its destination, so a
   * sidebar-local copy would need a second mechanism to reach it.
   */
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(uiGet("hv:settings-groups") ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    uiSet("hv:settings-groups", JSON.stringify([...openGroups]));
  }, [openGroups]);
  /** Open the group holding a destination, never close one. */
  const revealGroup = useCallback((v: View) => {
    const g = groupFor(v);
    if (g) setOpenGroups((p) => (p.has(g) ? p : new Set([...p, g])));
  }, []);
  // Round 8: shortcut bindings — defaults until config answers, then whatever
  // the user remapped on the shortcuts page.
  const [bindings, setBindings] = useState<Record<ShortcutId, string>>(() => resolveBindings(null));
  useEffect(() => { void window.hv.getShortcuts().then((m) => setBindings(resolveBindings(m))); }, []);

  // ── §26 Terminals ────────────────────────────────────────────────────────
  // Settings are global, so they load once and every mounted emulator reads
  // the same object.
  useEffect(() => { void window.hv.getTerminalSettings().then(setTermSettings); }, []);
  useEffect(() => { void window.hv.getVoiceSettings().then(setVoiceSettings); }, []);
  // Lifecycle pushes. A terminal that exits stays in the map with running:false
  // — §26 refuses to close a tab out from under someone, so the tab must be
  // able to keep rendering an inert one.
  useEffect(() => {
    const offTitle = window.hv.onTermTitle(({ id, title }) =>
      setTerminals((p) => (p[id] ? { ...p, [id]: { ...p[id]!, title } } : p)),
    );
    const offExit = window.hv.onTermExit(({ id, code }) =>
      setTerminals((p) => (p[id] ? { ...p, [id]: { ...p[id]!, running: false, exitCode: code } } : p)),
    );
    // §28: main pushes a whole BrowserInfo on every change (url, title, load
    // state, blocked host). Whole-state rather than deltas, like the voice
    // status broadcast — the pane is main's, so main's snapshot is the truth.
    const offBrowser = window.hv.onBrowserState((info) =>
      setBrowsers((p) => ({ ...p, [info.id]: info })),
    );
    const offBrowserClosed = window.hv.onBrowserClosed(({ id }) =>
      setBrowsers((p) => {
        if (!p[id]) return p;
        const next = { ...p };
        delete next[id];
        return next;
      }),
    );
    /**
     * §7 round 23 — a tab handed to THIS window by another one.
     *
     * `setActiveWs` too: the tab belongs to a workspace, and arriving on a
     * workspace nobody is looking at is round 11's blank-centre bug again —
     * every tab present and invisible.
     */
    const offTabArrive = window.hv.onTabArrive(({ tab, ws, draft }) => {
      // A chat tab's draft is the composer's unsent message (composerDrafts.ts),
      // adopted before its ChatView mounts here; a file tab's is its buffer.
      if (draft !== undefined && isChatTab(tab)) adoptDraft(sessionOf(tab), draft);
      else if (draft !== undefined) arrivedDrafts.current[bufferKey(ws, tab)] = draft;
      /**
       * The SUBJECT's state was pushed before this window held the tab — a
       * terminal or pane created after this window booted is simply not in its
       * registry — so fetch it now. Without this the tab renders from a missing
       * entry: a terminal titled "Terminal" instead of its running command, and
       * a browser with an empty URL bar over a live page. Both were seen.
       */
      if (isTermTab(tab)) {
        void window.hv
          .termList()
          .then((l) => setTerminals(Object.fromEntries(l.map((t) => [t.id, t]))))
          .catch(() => {});
      }
      if (isBrowserTab(tab)) {
        void window.hv
          .browserList()
          .then((l) => setBrowsers(Object.fromEntries(l.map((b) => [b.id, b]))))
          .catch(() => {});
      }
      setTabsByWs((p) => ({ ...p, [ws]: openInto(p[ws] ?? emptyTabs, tab) }));
      setActiveWs(ws);
      const sid = sessionOf(tab);
      if (sid) { setSelectedId(sid); setView("chat"); }
    });
    // §7 round 23: answered elsewhere — drop it from this window's queue. Only
    // one window was shown it, but the badge and the sidebar count it here too.
    const offUiResolved = window.hv.onUiResolved(({ id }) =>
      setUiQueue((q) => (q.some((p) => p.req.id === id) ? q.filter((p) => p.req.id !== id) : q)),
    );
    // Pending-per-session comes from MAIN, which is the only place that knows
    // every window's prompts. Counting our own queue would report only the ones
    // we were chosen to show, so the other window's sidebar would look idle.
    const offPending = window.hv.onPendingChanged((next) => {
      // §7 round 25: an answered prompt restarts the wait counter — the minutes the
      // agent spent waiting on the user are not the model stalling (GUI pass).
      const now = Date.now();
      for (const [sid, n] of Object.entries(pendingPrevRef.current)) {
        if (n > 0 && !((next[sid] ?? 0) > 0)) activityRef.current[sid] = { eventAt: now, streamAt: 0 };
      }
      pendingPrevRef.current = next;
      setActivity({ ...activityRef.current });
      setPendingBySession(next);
    });
    // Fetched once (this window may have opened after the last broadcast) and
    // then kept current as windows open and close.
    /**
     * NOT swallowed, and that is the point.
     *
     * This is a CAPABILITY lookup whose failure silently removes UI: with an
     * empty list the tab menu offers only "To new window", so moving a tab
     * to a window you already have simply is not on offer and nothing says why.
     * That is exactly what a STALE MAIN PROCESS looks like — `hv:list-windows`
     * lives in main, and main-side changes need a dev-server restart, where a
     * ⌘R reload re-runs only the renderer. Reported as "I can't move a terminal
     * between windows"; the answer was in an error nobody was shown.
     *
     * A write that fails (setWindowUi, setWindowTabs) is still swallowed on
     * purpose — losing the last chrome tweak costs a collapsed sidebar.
     */
    void window.hv.listWindows().then(setAllWindows).catch(surface);
    const offWindows = window.hv.onWindowsChanged(setAllWindows);
    return () => {
      offTitle(); offExit(); offBrowser(); offBrowserClosed();
      offTabArrive(); offUiResolved(); offPending(); offWindows();
    };
  }, []);
  // F6: global shortcuts. The handler closure is refreshed each render (reads
  // live wsId/tabs/newSession); a single listener reads it through the ref so we
  // don't re-subscribe every render. ⌘F/⌘S stay owned by chat/editor.
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const on = (e: KeyboardEvent): void => shortcutRef.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  // WS7: chat controls lifted from the removed ChatView header into the tab strip.
  const [searchOpen, setSearchOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [selStats, setSelStats] = useState<SessionStats | null>(null);
  // Cost ledger for the selected session — fetched on the same agent_end beat as
  // stats (see the effect below). Total comes from main, never re-summed here.
  const [costOpen, setCostOpen] = useState(false);
  const [selCalls, setSelCalls] = useState<{ calls: HvApiCall[]; total: HvLedgerTotal } | null>(null);
  // AGENTS.md editor — opened from the file tree (any path), or the "no
  // AGENTS.md here" banner (root). Round 21 removed the "+" menu route.
  const [agentsMd, setAgentsMd] = useState<string | null>(null); // relPath, or null = closed
  /**
   * §7 round 21: each chat pane's element, so a session's own dialogs can
   * portal into the pane that raised them rather than lying across every pane
   * — which is what blanked a browser beside a session.
   *
   * A ref rather than state: the panes mount long before any prompt arrives,
   * and re-rendering App just to store a DOM node would be churn for nothing.
   */
  const paneHosts = useRef(new Map<string, HTMLDivElement>());
  const paneHost = useCallback(
    (sessionId: string | undefined): HTMLElement | null =>
      dialogHost(sessionId ? paneHosts.current.get(sessionId) : null),
    [],
  );
  // bufferKey(ws, rel) → unsaved edits (feeds the tab-strip dirty dot; the
  // buffers themselves live in the always-mounted FileTab components).
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  /**
   * §7 round 23: the unsaved text of every open file, so a cross-window move
   * can carry it. A REF, not state — FileTab reports on every keystroke and
   * re-rendering App for each one would undo §7's streaming perf rules.
   */
  const draftsRef = useRef<Record<string, string>>({});
  /** Drafts that arrived WITH a moved tab, waiting for their FileTab to mount. */
  const arrivedDrafts = useRef<Record<string, string>>({});
  const seenOnboarding = useRef(true); // assume seen until config says otherwise
  /**
   * The session the wizard opened, if any. The two wow notices fire once, for
   * THIS session only — a second session on day one must not repeat them, and
   * neither must a reopened one.
   */
  const firstRunSession = useRef<string | null>(null);
  const wowShown = useRef<{ tools: boolean; context: boolean; extend: boolean }>({ tools: false, context: false, extend: false });
  const firstRunTurns = useRef(0);
  const streaming = useRef<Record<string, boolean>>({});
  // Round 11: sessions whose turn the user aborted. Stop closes the bubble
  // immediately, but deltas still in flight land after that — while this is set
  // they merge into the committed bubble rather than starting a new one. Cleared
  // at agent_end.
  const aborted = useRef<Record<string, boolean>>({});
  /**
   * Round 15: when the in-flight turn started, per session — set on the user's
   * own send, read once at agent_end to stamp the duration onto the turn's last
   * assistant bubble. A ref rather than state: nothing renders from it until
   * the turn ends, so a re-render per turn would be pure waste. Restored
   * sessions get the same number computed main-side (restore.ts), from the
   * session file's own timestamps.
   */
  const turnStart = useRef<Record<string, number>>({});
  /**
   * Round 11: text pushed into a composer from outside it (the editor's "Send to
   * chat"). The nonce is what makes a repeat send of the SAME text still fire —
   * ChatView appends on nonce change. Same shape as the rewind-to-composer path;
   * no store and no event bus, matching how every other prop reaches ChatView.
   */
  const [composerInsert, setComposerInsert] = useState<{ sid: string; text: string; nonce: number; docs?: string[]; block?: boolean } | null>(null);
  // Set when the user grants a permission; the next matching
  // tool_execution_start in that session adopts it so the outcome shows on the card.
  const pendingApproval = useRef<Record<string, { tool: string; choice: "Allow" | "Allow for session" } | null>>({});

  // #11 rewind: set when the user rewinds to a message; consumed by the next
  // context snapshot to drop the truncated tail from Pi's context.
  const pendingRewind = useRef<Record<string, { msgCount: number; toolIds: Set<string> }>>({});

  // Perf: in-progress assistant text lives HERE, keyed by sid, outside
  // `transcripts` — so a delta doesn't copy the whole transcript array and
  // Transcript doesn't re-parse committed markdown. `streamText` is the render
  // mirror (one update per frame via rAF); `streamRef` holds the latest buffer.
  const [streamText, setStreamText] = useState<Record<string, string>>({});
  /** §7 round 16: the live reasoning's render mirror, flushed by the same rAF
   *  as streamText — thinking streams token by token like the answer does. */
  const [thinkingText, setThinkingText] = useState<Record<string, string>>({});
  /** §7 round 25: the busy status line's inputs — refs written per event, mirrored by the same rAF. */
  const toolDraftRef = useRef<Record<string, ToolDraft | null>>({});
  const activityRef = useRef<Record<string, Activity>>({});
  /** The last pending counts, to spot a prompt being answered (see onPendingChanged). */
  const pendingPrevRef = useRef<Record<string, number>>({});
  const [toolDrafts, setToolDrafts] = useState<Record<string, ToolDraft | null>>({});
  const [activity, setActivity] = useState<Record<string, Activity>>({});
  const streamRef = useRef<Record<string, string>>({});
  // §7 round 16: the thinking buffer, separate from the text one so a thinking
  // block and an answer never merge into one bubble. Committed at
  // thinking_end — the block is collapsed, so nothing repaints per delta.
  const thinkRef = useRef<Record<string, string>>({});
  /** §7 round 24: when the current think started, so the committed block can
      say how long it took. Live path only — a RESTORED block has no stamp
      anywhere in the session file, and says a bare "Thought" instead. */
  const thinkStart = useRef<Record<string, number>>({});
  const rafRef = useRef<number | null>(null);
  // Stable, monotonic id per committed item (see appendItem) so Transcript can
  // key on identity instead of the array index and skip re-parsing.
  const idCounter = useRef(0);
  // Perf: toolCallId → position in transcripts[sid], so tool_execution_update/
  // _end update the card in O(1) instead of mapping the whole array.
  const toolIndex = useRef<Record<string, Map<string, number>>>({});
  /**
   * §12 (2026-08-30): asyncId → toolCallId, per session.
   *
   * Both ids are in hand at tool_execution_end and used to be discarded there.
   * The completion notify arrives minutes later carrying only the runId, so this
   * is the only way back to the transcript card — nothing else ever holds both
   * ids again. Never persisted: a reopened session's card is rebuilt by
   * restore.ts, which has the cost instead.
   */
  const asyncCards = useRef<Record<string, Map<string, string>>>({});
  /** Sessions with an openSession in flight — see hydrateSession. */
  const hydrating = useRef<Set<string>>(new Set());
  // Id of the in-progress "Compacting context…" notice per session, so
  // compaction_end resolves it in place ("Compaction complete") instead of
  // leaving a stale ongoing line + appending a second item.
  const compactionNotice = useRef<Record<string, number>>({});
  // Auto-retry (§ upstream errors): Pi emits message_end(error) on EVERY failed
  // attempt, then auto_retry_start/end around the backoff. We DEFER the hard
  // error card (pendingError) so a retried-and-recovered error shows only a
  // transient "Retrying…" notice; a real error card lands only on the final,
  // non-retried failure. retryNotice tracks the in-place notice id per session.
  // Global auto-compaction switch, for the overflow card's wording. A ref: it is only read when
  // a turn ends. The Models row announces changes with a window event.
  const autoCompaction = useRef(true);
  useEffect(() => {
    void window.hv.getAutoCompaction().then((on) => { autoCompaction.current = on; });
    const onChange = (e: Event): void => { autoCompaction.current = (e as CustomEvent<boolean>).detail; };
    window.addEventListener("hv:auto-compaction", onChange);
    return () => window.removeEventListener("hv:auto-compaction", onChange);
  }, []);
  const pendingError = useRef<Record<string, { raw: string; provider?: string; model?: string; partial?: string }>>({});
  /**
   * Sessions whose turn just ended on an error, waiting for Pi's verdict. Pi emits
   * agent_end FIRST and only then auto_retry_start, so agent_end cannot know
   * whether the failure is final: the card used to land there and the retry came
   * after it — one red card per attempt. The NEXT event decides: auto_retry_start
   * drops the error, anything else (agent_settled, a compaction, a queued turn)
   * shows it, exactly where it showed before.
   */
  const errorVerdict = useRef<Set<string>>(new Set());
  const retryNotice = useRef<Record<string, number>>({});
  /** When each session's current pause began — the first retry of the run — for "Resumed after …". */
  const retryStarted = useRef<Record<string, number>>({});

  const sendSeq = useRef(0);
  /** Round 27: per-session Take back state — see takeBackQueue. */
  const clearing = useRef<Record<string, { inFlight: boolean; held: string[]; owed: string[] }>>({});
  /** Round 27: take back the bubble a send drew, and re-index — removal shifts every tool card. */
  const removeSent = (sid: string, sendId: number): void =>
    setTranscripts((p) => {
      const next = (p[sid] ?? []).filter((it) => !(it.kind === "user" && it.sendId === sendId));
      toolIndex.current[sid] = indexTools(next);
      return { ...p, [sid]: next };
    });
  const appendItem = (sid: string, item: TranscriptItem): void =>
    setTranscripts((p) => {
      const items = p[sid] ?? [];
      // A7 (2026-09-10): `live` is what makes an item rise in, and this is the
      // ONE function that means "arrived now". It is deliberately not an id
      // floor: `idCounter` is one counter for the whole app and `loadEarlier`
      // mints fresh, HIGHER ids for the messages it prepends, so a floor would
      // animate the hundred-node path it exists to exclude.
      const withId = { ...item, id: idCounter.current++, live: true as const };
      if (withId.kind === "tool") {
        (toolIndex.current[sid] ??= new Map()).set(withId.card.toolCallId, items.length);
      }
      return { ...p, [sid]: [...items, withId] };
    });

  /**
   * Round 15 — stamp the finished turn's duration on its LAST assistant bubble.
   *
   * Called at agent_end, after commitStream has flushed the live bubble, so the
   * item it patches already exists. It walks back only to the turn's own user
   * message: a turn that ended on a tool card (the agent edits and says nothing)
   * has no bubble to carry the number, and gets none rather than having it put
   * somewhere it does not belong. Mirrors main's stampTurnDurations, which does
   * the same job for a restored session from the file's timestamps.
   */
  const stampTurnEnd = (sid: string): void => {
    const started = turnStart.current[sid];
    delete turnStart.current[sid];
    if (!started) return;
    const took = Date.now() - started;
    setTranscripts((p) => {
      const items = p[sid];
      if (!items) return p;
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.kind === "user") return p; // reached this turn's start: no bubble
        if (it.kind !== "assistant") continue;
        const next = items.slice();
        next[i] = { ...it, turnMs: took };
        return { ...p, [sid]: next };
      }
      return p;
    });
  };

  // Upsert the per-session "Retrying…" notice in place (one notice spans all
  // attempts; text updates each attempt). Mirrors the compaction-notice pattern.
  const upsertRetryNotice = (sid: string, text: string, title?: string): void => {
    const existing = retryNotice.current[sid];
    if (existing === undefined) {
      // The id is reserved HERE, not predicted: appendItem takes its id inside a
      // state updater, so with another append still queued (the card of the
      // attempt that just failed, before errorVerdict) a predicted id named that
      // card — and every later update of the notice found nothing to change.
      const id = idCounter.current++;
      retryNotice.current[sid] = id;
      setTranscripts((p) => ({ ...p, [sid]: [...(p[sid] ?? []), { kind: "notice", text, pending: true, title, id, live: true }] }));
      return;
    }
    setTranscripts((p) => {
      const items = p[sid];
      if (!items) return p;
      const i = items.findIndex((it) => it.id === existing && it.kind === "notice");
      if (i < 0) return p;
      const next = items.slice();
      next[i] = { ...items[i], kind: "notice", text, pending: true, title };
      return { ...p, [sid]: next };
    });
  };
  // Resolve the retry notice: text=null removes it; a string leaves a settled
  // (non-pending) notice. Clears the tracked id either way.
  const resolveRetryNotice = (sid: string, text: string | null): void => {
    const id = retryNotice.current[sid];
    delete retryNotice.current[sid];
    if (id === undefined) return;
    setTranscripts((p) => {
      const items = p[sid];
      if (!items) return p;
      if (text === null) return { ...p, [sid]: items.filter((it) => it.id !== id) };
      const i = items.findIndex((it) => it.id === id && it.kind === "notice");
      if (i < 0) return p;
      const next = items.slice();
      next[i] = { ...items[i], kind: "notice", text, pending: false };
      return { ...p, [sid]: next };
    });
  };

  // §23: append a PlanCard for a plan path once (progress fills in via
  // onPlanChanged). docs-round #6: a revision rewrites the SAME file, so a
  // `freshDraft` (a live plan_complete) for a path that already has a card clears
  // that plan's "Keep planning" dismissal and gives the card a new id. The new id
  // remounts it, so the buttons come back and it re-reads the revised text.
  const ensurePlanCard = (sid: string, wsId: string, planPath: string, freshDraft: boolean): void => {
    if (freshDraft) localStorage.removeItem(`${PLAN_DISMISS_KEY}${planPath}`);
    setTranscripts((p) => {
      const items = p[sid] ?? [];
      const at = items.findIndex((i) => i.kind === "plan" && i.card.path === planPath);
      if (at >= 0) {
        if (!freshDraft) return p;
        const next = [...items];
        next[at] = { ...items[at], id: idCounter.current++ };
        return { ...p, [sid]: next };
      }
      const withId = { kind: "plan" as const, card: { sessionId: sid, workspaceId: wsId, path: planPath, status: "draft", done: 0, total: 0 }, id: idCounter.current++ };
      return { ...p, [sid]: [...items, withId] };
    });
  };

  // §9 round 9: pull the pre-compaction history in for DISPLAY. It never
  // re-enters Pi's context — main reads the session file, sends nothing to the
  // client, and the items render dimmed under the out-of-context divider.
  const loadEarlier = async (sid: string): Promise<void> => {
    const earlier = await window.hv.loadEarlier(sid);
    setTranscripts((p) => {
      const items = p[sid] ?? [];
      if (items[0]?.kind !== "boundary" || items[0].loaded) return p;
      const restored: TranscriptItem[] = earlier.map((m) =>
        m.kind === "tool"
          ? {
              kind: "tool" as const,
              id: idCounter.current++,
              outOfContext: true,
              card: {
                toolCallId: m.toolCallId,
                toolName: m.toolName,
                args: m.args,
                status: m.error ? ("error" as const) : ("done" as const),
                result: m.result,
              },
            }
          // earlierItems never returns a plan card (the pill is that route), so
          // everything else here is a user/assistant text item.
          : { kind: m.kind as "user" | "assistant", text: (m as { text: string }).text, id: idCounter.current++, outOfContext: true },
      );
      const next = [...restored, { ...items[0], loaded: true }, ...items.slice(1)];
      // Prepending shifts EVERY position, so the whole index is rebuilt — a
      // stale one would make a late tool_execution_end patch the wrong card.
      toolIndex.current[sid] = indexTools(next);
      return { ...p, [sid]: next };
    });
  };

  // §23: patch a PlanCard (status/progress) by path across sessions.
  const updatePlanCardByPath = (planPath: string, patch: Partial<{ status: string; done: number; total: number }>): void =>
    setTranscripts((p) => {
      let changed = false;
      const next: Record<string, TranscriptItem[]> = {};
      for (const [sid, items] of Object.entries(p)) {
        next[sid] = items.map((i) => {
          if (i.kind === "plan" && i.card.path === planPath) { changed = true; return { ...i, card: { ...i.card, ...patch } }; }
          return i;
        });
      }
      return changed ? next : p;
    });

  // Perf: coalesce text deltas to one React update per frame. Deltas accumulate
  // in streamRef; a single rAF mirrors the whole map into streamText.
  const scheduleFlush = (): void => {
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setStreamText({ ...streamRef.current });
      setThinkingText({ ...thinkRef.current });
      setToolDrafts({ ...toolDraftRef.current });
      setActivity({ ...activityRef.current });
    });
  };

  /**
   * §7 round 16 — settle the live reasoning into the transcript, collapsed.
   *
   * Called at the NEXT ACTION rather than at thinking_end: the model often
   * finishes thinking a beat before it starts answering, and collapsing in that
   * gap makes the block vanish while the user is still reading it. So the live
   * block stays up until the turn actually moves on — first answer token, first
   * tool call, or the end of the turn.
   */
  const commitThinking = (sid: string): void => {
    const thought = thinkRef.current[sid];
    const started = thinkStart.current[sid];
    delete thinkRef.current[sid];
    delete thinkStart.current[sid];
    setThinkingText((p) => {
      if (!(sid in p)) return p;
      const next = { ...p };
      delete next[sid];
      return next;
    });
    if (thought?.trim()) {
      // §7 round 24: `ms` is what turns the collapsed label into "Thought for
      // 12s". Absent when the start was never seen (a resumed mid-turn stream),
      // which reads as a bare "Thought" rather than a fabricated zero.
      appendItem(sid, { kind: "thinking", text: thought, ts: Date.now(), ms: started ? Date.now() - started : undefined });
    }
  };

  // Commit the in-progress streaming bubble as ONE assistant transcript item,
  // then clear the buffer. Called on agent_end and on every interrupt that
  // ends the current bubble (tool start, queue delivery, message_end error) —
  // preserving today's ordering: the committed assistant text lands before the
  // item that interrupted it.
  const commitStream = (sid: string): void => {
    const text = streamRef.current[sid];
    streaming.current[sid] = false;
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (!text) return;
    delete streamRef.current[sid];
    setStreamText((p) => {
      if (!(sid in p)) return p;
      const next = { ...p };
      delete next[sid];
      return next;
    });
    appendItem(sid, { kind: "assistant", text });
  };

  /**
   * The live bubble taken off the screen without landing in the transcript: the
   * partial answer of an attempt that failed mid-stream. If Pi retries, the retry
   * writes the whole answer again (and the model never sees the partial), so it
   * would only show twice; if not, it lands just before the error card.
   */
  const discardStream = (sid: string): string | undefined => {
    const text = streamRef.current[sid];
    streaming.current[sid] = false;
    delete streamRef.current[sid];
    setStreamText((p) => {
      if (!(sid in p)) return p;
      const next = { ...p };
      delete next[sid];
      return next;
    });
    return text || undefined;
  };

  /** The held error of a turn that is over for good: its partial answer, then its card. */
  const flushPendingError = (sid: string): void => {
    const err = pendingError.current[sid];
    if (!err) return;
    delete pendingError.current[sid];
    if (err.partial) appendItem(sid, { kind: "assistant", text: err.partial });
    // Raw provider text ("529 status code (no body)") tells the user nothing
    // about whether to wait, fix a key, or fix a setting. Map it, and offer a
    // plain resend for the transient classes — once Pi's own retries are spent,
    // this button is the way out.
    const info = describeProviderError(err.raw, { provider: err.provider, model: err.model, autoCompaction: autoCompaction.current });
    appendItem(sid, {
      kind: "error",
      text: info.headline,
      hint: info.hint,
      retriable: info.retriable,
      retryLabel: info.retriable ? "Retry" : undefined,
      doc: info.doc,
      action: info.action,
    });
  };

  /**
   * B3: any configured provider (a BYOK key, an OAuth login, a usable custom
   * endpoint, a local runner listening) passes the gate — main decides, in
   * anyProviderConfigured().
   *
   * §22 round 19: this is a PUSH, not a one-shot read. `hv:providers-changed`
   * already existed and only ChatView consumed it, so signing in anywhere but
   * the Models page left this state stale until a reload — and the onboarding
   * wizard's step-1 checkmark derives from exactly this state, inside a dialog
   * the user never leaves.
   */
  const refreshKeyState = useCallback((): void => {
    void window.hv.hasAnyProvider().then((ok) => setKeyState(ok ? "present" : "missing"));
  }, []);

  useEffect(() => {
    refreshKeyState();
    return window.hv.onProvidersChanged(refreshKeyState);
  }, [refreshKeyState]);

  useEffect(() => {
    window.hv.listWorkspaces().then(setWorkspaces);
    window.hv.listSessions().then(setSessions);
    /**
     * §26: restore the tab layout.
     *
     * This is what makes a terminal survive ⌘R, and it is deliberately NOT a
     * terminal-specific path: the layout was React state only, so a reload
     * dropped chats and files too. Restoring only terminals would have made
     * the newest tab type the one that survives, which reads as a bug in the
     * other two.
     *
     * Sessions and live terminals are fetched FIRST because a tab that
     * outlives its subject renders nothing and cannot be closed — pruning
     * needs to know what is still real (layoutPersist.ts).
     */
    void (async () => {
      try {
        // §7 round 23: the tabs come from THIS window's record, read
        // synchronously at preload — no round trip, and no frame where the
        // layout is empty.
        const raw = window.hv.boot.record.tabsByWs;
        // §7 round 23: a tab moved into a BRAND-NEW window brings its unsaved
        // text on the boot payload — `openWindow` returns before this renderer
        // exists, so an hv:tab-arrive push at that moment reaches nobody.
        const bootDraft = window.hv.boot.draft;
        if (bootDraft && isChatTab(bootDraft.tab)) adoptDraft(sessionOf(bootDraft.tab), bootDraft.draft);
        else if (bootDraft) arrivedDrafts.current[bufferKey(bootDraft.ws, bootDraft.tab)] = bootDraft.draft;
        const [sessionList, termList, browserList, wsList, wtMap] = await Promise.all([
          window.hv.listSessions(),
          window.hv.termList(),
          // §28: normally empty at boot — panes do not survive the app, so their
          // restored tabs must be pruned rather than shown as ghosts.
          window.hv.browserList(),
          // A workspace the user removed keeps its layout entry otherwise, and
          // its file tabs remount against a workspace main no longer knows.
          window.hv.listWorkspaces(),
          // §29: a worktree is a root too, so its path must be in the alive set
          // below — otherwise every tab open in a worktree vanishes on restart.
          window.hv.worktreeList(),
        ]);
        setWorktrees(wtMap);
        setTerminals(Object.fromEntries(termList.map((t) => [t.id, t])));
        // §7 round 23: seed the PANES too, not just their alive-set. A window
        // that opens holding a browser tab (⌘⇧N + move, or a restore) has never
        // received `hv:browser-state` for it, so its URL bar and title rendered
        // EMPTY over a page that was loaded and visible.
        setBrowsers(Object.fromEntries(browserList.map((b) => [b.id, b])));
        const layout = restoreLayout(raw, {
          sessions: new Set(sessionList.map((x) => x.id)),
          terminals: new Set(termList.map((t) => t.id)),
          browsers: new Set(browserList.map((b) => b.id)),
          workspaces: new Set([...wsList, ...Object.values(wtMap).flat().map((w) => w.path)]),
        });
        setTabsByWs(layout);
        // Land on a workspace that actually has restored tabs. The remembered
        // one may have been removed, or emptied by pruning, while the app was
        // closed — in which case any restored workspace beats the welcome
        // screen, which is what the user would otherwise get with their tabs
        // sitting in state, invisible.
        const remembered = uiGet("hv:active-ws");
        const target = remembered && layout[remembered] ? remembered : Object.keys(layout)[0];
        if (target) {
          setActiveWs(target);
          // Re-select the focused pane's chat, so the sidebar highlight, the
          // context bubble and the cost pill point at something real.
          const active = layout[target]!.panes[layout[target]!.focused]?.active;
          const sid = active ? sessionOf(active) : null;
          if (sid) setSelectedId(sid);
        }
      } catch {
        /* a corrupt layout costs the tab arrangement, never the app */
      } finally {
        setLayoutLoaded(true);
      }
    })();
    // B7: has the user seen the wow-flow? (drives auto-show on first session)
    void (async () => {
      const [seen, ws, sess] = await Promise.all([
        window.hv.getOnboardingSeen(),
        window.hv.listWorkspaces(),
        window.hv.listSessions(),
      ]);
      seenOnboarding.current = seen;
      // Derived, not migrated. onboardingSeen was only ever written when the
      // OLD bottom-right overlay was dismissed, and that overlay only appeared
      // at the instant of first-session creation — so every install already
      // past that moment still reads false and would meet a brand-new wizard.
      setOnboarding(shouldShowOnboarding({ seen, workspaces: ws.length, sessions: sess.length }));
    })();

    // §34: does this build have a feedback channel? Decides the sidebar icon
    // and the session pulse, both of which are absent without a key.
    void window.hv.feedbackInfo().then(setFeedbackInfo);

    const offSessions = window.hv.onSessionsChanged(setSessions);

    // Async subagent lifecycle → sticky run cards. Cards are keyed by runId
    // (async) and coexist with foreground cards (keyed by toolCallId).
    const handleSubagentEvent = (sid: string, sub: SubagentEvent): void => {
      if (sub.stage === "started" && sub.runId) {
        // A1 (2026-09-10): ATTACH the run id to the foreground run that is
        // waiting for it, rather than adding a second run beside it — one
        // delegation was two circles in the rail until tool_execution_end
        // cleaned up. `applySubagentStarted` still adds when there is nothing
        // to attach to, which is the post-respawn resync's only route in.
        //
        // runLabel, not sub.task: from pi-subagents 0.50 the event's own task is
        // redacted, and this caption must never show that. The bridge substitutes
        // the task it remembered from the tool call (hv-subagent-tasks.ts).
        setDelegations((p) => ({
          ...p,
          [sid]: applySubagentStarted(p[sid] ?? {}, { runId: sub.runId!, agent: sub.agent, label: runLabel(sub.task) }, Date.now()),
        }));
      } else if (sub.stage === "control" && sub.runId) {
        setDelegations((p) => {
          // findByRunId, not a direct key: between `started` and the re-key at
          // tool_execution_end the run is still filed under its TOOL CALL id.
          // That window is short and it is exactly where `needs_attention`
          // lives, which is the one state the rail must never drop.
          const run = findByRunId(p[sid] ?? {}, sub.runId!);
          return run ? { ...p, [sid]: { ...p[sid], [run.id]: { ...run, live: { ...run.live, activityState: sub.activityState } } } } : p;
        });
      } else if (sub.stage === "complete" && sub.runId) {
        const status = sub.status === "success" ? ("done" as const) : sub.status === "interrupted" ? ("interrupted" as const) : ("error" as const);
        setDelegations((p) => {
          const run = findByRunId(p[sid] ?? {}, sub.runId!);
          return run ? { ...p, [sid]: { ...p[sid], [run.id]: { ...run, status } } } : p;
        });
        // §12 (2026-08-30): the TRANSCRIPT card too, not only the sticky one. The
        // sticky card slides away in 2.5s; this one is the permanent record, and
        // it used to freeze at "running in the background" for the life of the
        // session — reported from a real session twenty minutes after the run
        // had finished.
        const cardId = asyncCards.current[sid]?.get(sub.runId!);
        if (cardId) {
          asyncCards.current[sid]?.delete(sub.runId!);
          const outcome = status === "done" ? ("done" as const) : status === "interrupted" ? ("stopped" as const) : ("failed" as const);
          // The run's last polled spend, which the sticky card already holds —
          // read BEFORE that card is torn down below.
          const finalCost = findByRunId(delegationsRef.current[sid] ?? {}, sub.runId!)?.live?.cost;
          const idx = (toolIndex.current[sid] ??= new Map());
          setTranscripts((p) => ({
            ...p,
            [sid]: updateToolCard(p[sid] ?? [], idx, cardId, (card) => ({
              ...card,
              // A dispatched card is already "done" (the CALL succeeded). Only a
              // failed run changes it — the outcome word lives on `delegation`.
              status: outcome === "done" ? card.status : ("error" as const),
              delegation: { outcome, summary: sub.summary },
              cost: card.cost ?? finalCost,
            })),
          }));
        }
        // Hand-off notice: the actual result streams in on the triggered turn.
        // `sub.agent` is absent for a 0.50 workflow run (the bridge drops upstream's
        // generic "workflow"), so this reads "Subagent finished" rather than naming
        // a pipeline the user never asked for. The CARD still shows the real agent.
        appendItem(sid, { kind: "notice", text: `${sub.agent ?? "Subagent"} finished — delivering results…`, pending: false });
        setTimeout(() => {
          setDelegations((p) => {
            const run = findByRunId(p[sid] ?? {}, sub.runId!);
            return run ? { ...p, [sid]: { ...p[sid], [run.id]: { ...run, leaving: true } } } : p;
          });
        }, 2_500 - DUR.base);
        setTimeout(() => {
          setDelegations((p) => {
            const run = findByRunId(p[sid] ?? {}, sub.runId!);
            if (!run) return p;
            const next = { ...p[sid] };
            delete next[run.id];
            return { ...p, [sid]: next };
          });
        }, 2_500);
      } else if (sub.stage === "active") {
        // Respawn resync: replace this session's async cards with the live set.
        const runs = sub.runs ?? [];
        setDelegations((p) => {
          const cur = p[sid] ?? {};
          // A1: a foreground run that has already been given its run id is the
          // SAME run as the one in this resync list — keeping both would put
          // the duplicate circle back through the other door.
          const listed = new Set(runs.map((x) => x.runId));
          const fg = Object.fromEntries(
            Object.entries(cur).filter(([, r]) => r.kind === "fg" && !(r.runId && listed.has(r.runId))),
          );
          const async: Record<string, DelegationRun> = {};
          for (const x of runs) {
            const existing = findByRunId(cur, x.runId) ?? undefined;
            async[x.runId] = existing ?? {
              id: x.runId, kind: "async", agent: x.agent ?? "subagent", label: runLabel(x.task), startedAt: Date.now(), status: "running",
            };
          }
          return { ...p, [sid]: { ...fg, ...async } };
        });
      } else if (sub.stage === "steer-error" && sub.runId) {
        // §12 (2026-09-26): the composer already said "Sent" when main accepted it; if the
        // run could not take it (it had just finished), say so where the user is reading.
        const run = findByRunId(delegationsRef.current[sid] ?? {}, sub.runId);
        appendItem(sid, { kind: "notice", text: `${run?.agent ?? "The sub-agent"} could not take your message${sub.error ? ` (${sub.error})` : ""}.`, pending: false });
      } else if (sub.stage === "interrupt-sent" && sub.runId) {
        setDelegations((p) => {
          const run = findByRunId(p[sid] ?? {}, sub.runId!);
          return run ? { ...p, [sid]: { ...p[sid], [run.id]: { ...run, status: "interrupted" } } } : p;
        });
      }
    };

    // Only hv.permission select prompts open the modal. Other ui-requests
    // (setStatus etc.) are fire-and-forget — routing them here was a CRITICAL bug.
    /**
     * §35: extracted from the subscription so a REPLAY can travel the same path.
     * A prompt raised while no window was open (a scheduled run at 3 a.m.) is
     * handed to the next window that opens, and it must land in the queue by
     * exactly the route a live one takes — a second, parallel path is how the
     * two would drift.
     */
    const handleUiRequest = (r: {
      id: string;
      sessionId?: string;
      method?: string;
      title?: string;
      message?: string;
      options?: string[];
      promptWindowId?: number;
    }): void => {
      /**
       * §7 round 23: a blocking prompt is shown in ONE window, and main names
       * it — the window holding this session's chat tab (promptRouting.ts).
       * Everything BELOW this gate stays unconditional on purpose: dangerous
       * mode, plan state and the tool inventories are state every window needs,
       * and a notify draws a transcript card every window keeps.
       *
       * An absent id means main could not choose, and then every window shows
       * it: a permission prompt never times out, so a lost one hangs the agent
       * forever — better two dialogs than none.
       */
      const mine = r.promptWindowId === undefined || r.promptWindowId === window.hv.boot.windowId;
      const info = parsePermission(r);
      // The dedupe is for the boot race only: the replay and a live push can
      // both carry the same id in the instant a window opens.
      if (info && mine) setUiQueue((q) => (q.some((x) => x.req.id === r.id) ? q : [...q, { kind: "permission", req: r, info }]));
      // V2.B: ask_user questions queue through the same machinery (badges,
      // headFor routing). Kind-based parse — hv.auth inputs stay untouched.
      const ask = parseAskUser(r);
      if (ask && mine) setUiQueue((q) => (q.some((x) => x.req.id === r.id) ? q : [...q, { kind: "askUser", req: r, ask }]));
      if (r.sessionId && parseReadonlyRun(r)) {
        const sid = r.sessionId;
        setReadonlyRuns((p) => ({ ...p, [sid]: true }));
      }
      const dng = parseDangerous(r);
      if (dng !== null && r.sessionId) setDangerous((p) => ({ ...p, [r.sessionId!]: dng }));
      // §23: plan-mode toggle + plan-ready card + skipped-tool marking.
      const pl = parsePlan(r);
      if (pl !== null && r.sessionId) {
        const sid = r.sessionId;
        setPlanMode((p) => ({ ...p, [sid]: pl }));
        const wsId = sessionsRef.current.find((s) => s.id === sid)?.workspaceId;
        // Only a LIVE plan_complete appends a card — the bottom is the right
        // place for it then. The session_start replay (`restored`) must not:
        // that card belongs at its position in rebuilt history, and if
        // compaction dropped the plan_complete from context it should not
        // reappear at all. Appending it anyway produced a misplaced card frozen
        // at "draft" that claimed an implemented plan was still pending.
        // `pl.enabled`: plan_complete emits enabled:true. /hv-plan off (Implement,
        // Discard, the toggle) re-sends the same path with enabled:false and must not
        // bring a dismissed card's buttons back.
        if (pl.planPath && wsId && !pl.restored) ensurePlanCard(sid, wsId, pl.planPath, pl.enabled);
        // A LIVE plan_complete is genuinely a fresh draft, so seeding "draft"
        // here is a fact, not a guess. A RESTORED plan's status is unknown from
        // the notify alone — main pushes it via hv:plan-changed (with sessionId)
        // rather than letting the pill invent one.
        if (pl.planPath && wsId && !pl.restored) {
          const path = pl.planPath;
          setActivePlan((p) =>
            p[sid]?.path === path ? p : { ...p, [sid]: { sessionId: sid, workspaceId: wsId, path, status: "draft", done: 0, total: 0 } },
          );
        }
      }
      const pb = parsePlanBlocked(r);
      if (pb && r.sessionId) {
        const sid = r.sessionId;
        (planBlocked.current[sid] ??= new Set()).add(pb.toolCallId);
        const idx = toolIndex.current[sid] ??= new Map();
        setTranscripts((p) => ({ ...p, [sid]: updateToolCard(p[sid] ?? [], idx, pb.toolCallId, (card) => ({ ...card, status: "skipped" as const })) }));
      }
      // B6: agent/tool inventories are fire-and-forget (never open the modal).
      const ags = parseAgents(r);
      if (ags) setAgents(ags);
      const tls = parseTools(r);
      if (tls) setTools(tls);
      // B5: hv.context is fire-and-forget (never opens the modal).
      const sid = r.sessionId;
      if (sid) {
        const snap = parseContextSnapshot(r);
        if (snap) {
          setContextSnapshots((p) => ({ ...p, [sid]: snap }));
          // #11 rewind: a fresh snapshot was requested to drop the truncated tail
          // from Pi's context (chat-only; files are NOT rolled back). Match the
          // trailing removable conversation items by count and tools by exact id.
          const pr = pendingRewind.current[sid];
          if (pr) {
            delete pendingRewind.current[sid];
            const convo = snap.items.filter((i) => i.group === "conversation" && i.removable && i.markKey);
            const msgKeys = convo.slice(-pr.msgCount).map((i) => i.markKey as string);
            const keys = [...msgKeys];
            for (const i of snap.items) {
              if (i.group === "tool" && i.removable && i.markKey && i.toolCallId && pr.toolIds.has(i.toolCallId)) {
                keys.push(i.markKey);
              }
            }
            if (keys.length > 0) void window.hv.contextRemove(sid, keys);
            // SAY SO when the context could not follow the transcript. The gate
            // refuses anything mid-turn, and this branch used to be a bare
            // `if (keys.length > 0)` — so a refusal truncated the chat and left
            // the model remembering every word of it, with nothing on screen
            // admitting the difference. Partial counts the same way: fewer keys
            // than messages means part of the tail is still in the window.
            if (msgKeys.length < pr.msgCount) {
              appendItem(sid, {
                kind: "notice",
                text:
                  msgKeys.length === 0
                    ? "Chat rewound, but the agent still remembers that turn — it is mid-turn, so nothing could be removed from its context."
                    : `Chat rewound, but ${pr.msgCount - msgKeys.length} of ${pr.msgCount} messages stayed in the agent's context (still mid-turn).`,
              });
            }
          }
        }
        const ack = parseContextAck(r);
        // Update the mark set live (remove/restore) without re-fetching the snapshot.
        if (ack) setContextSnapshots((p) => (p[sid] ? { ...p, [sid]: { ...p[sid], marks: ack.marks } } : p));
        // W2.3: live nested AGENTS.md list — patch an existing snapshot's system
        // block (no snapshot yet → the panel's own refresh will carry it).
        const nested = parseContextFiles(r);
        if (nested)
          setContextSnapshots((p) =>
            p[sid]?.system ? { ...p, [sid]: { ...p[sid], system: { ...p[sid].system!, nested } } } : p,
          );
        // Async subagents: lifecycle relays drive the sticky run cards (fire-and-
        // forget; never open the modal). The completion also arrives as a
        // triggered assistant turn — this just manages the card + a flow notice.
        const sub = parseSubagentEvent(r);
        if (sub) handleSubagentEvent(sid, sub);
        // §26 part 2: an agent terminal opened or was killed. Fire-and-forget,
        // like the subagent relays — it drives the sticky card, never a modal.
        const termEv = parseTerminalEvent(r);
        if (termEv) {
          if (termEv.stage === "started" && termEv.terminalId) {
            const { terminalId, title } = termEv;
            // The card needs the terminal in the shared map straight away: main
            // pushes title/exit updates for it, but never an initial record.
            setTerminals((p) =>
              p[terminalId]
                ? p
                : {
                    ...p,
                    [terminalId]: {
                      id: terminalId,
                      workspaceId: termEv.workspaceId ?? "",
                      title: title ?? "",
                      running: true,
                      exitCode: null,
                    },
                  },
            );
            setAgentTerms((p) => ({
              ...p,
              // A1: `toolCallId` is kept here because this notify is the ONLY
              // moment it and the terminal id are ever seen together — the same
              // shape of trap as §12's `asyncCards`, one feature over.
              [sid]: {
                ...p[sid],
                // `title` is remembered here because a KILLED terminal loses its
                // live entry the moment main pushes the exit — and the circle has
                // to keep naming itself for the length of its exit animation.
                [terminalId]: { intent: termEv.intent ?? "", startedAt: Date.now(), toolCallId: termEv.toolCallId, title: title ?? "" },
              },
            }));
          } else if (termEv.terminalId) {
            dropAgentTerminal(sid, termEv.terminalId);
          }
        }
        // §28: the agent opened/navigated/acted in its browser. The pane itself
        // is main's; what the renderer does here is make it VISIBLE — a tab
        // placed so it never covers the chat the agent is talking in.
        const browserEv = parseBrowserEvent(r);
        if (browserEv?.browserId) {
          const bid = browserEv.browserId;
          if (browserEv.stage === "opened") {
            setBrowserOwners((p) => ({ ...p, [bid]: sid }));
            const ws = browserEv.workspaceId ?? activeWsRef.current;
            if (ws) {
              setTabsByWs((p) => ({ ...p, [ws]: openBrowserTab(p[ws] ?? emptyTabs, bid, chatTab(sid)) }));
              setActiveWs(ws);
              setView("chat");
            }
            void window.hv.browserGet(bid).then((info) => {
              if (info) setBrowsers((p) => ({ ...p, [bid]: info }));
            });
          } else if (browserEv.stage === "closed") {
            setBrowserOwners((p) => {
              const next = { ...p };
              delete next[bid];
              return next;
            });
            setBrowsers((p) => {
              const next = { ...p };
              delete next[bid];
              return next;
            });
            const ws = browserEv.workspaceId ?? activeWsRef.current;
            if (ws) {
              setTabsByWs((p) => {
                const t = p[ws] ?? emptyTabs;
                const slot = paneOf(t, browserTab(bid));
                return slot < 0 ? p : { ...p, [ws]: closeTab(t, slot, browserTab(bid)) };
              });
            }
          }
        }
        // §14: raw-read fallback — the model loaded a skill by reading SKILL.md
        // instead of use_skill. Surface a lightweight notice (the use_skill happy
        // path already renders as its own tool card, so only detected reads here).
        if (r.method === "notify") {
          try {
            const p = JSON.parse(r.message ?? "") as {
              kind?: string;
              name?: string;
              detected?: boolean;
              typed?: string;
              expanded?: string;
            };
            // §24: Pi expanded a prompt template. The bubble on screen holds
            // either the typed text (idle send) or the expansion (steered via
            // queue_update) depending on a race the user never chose, so fold
            // the pairing in and let both collapse to the same card.
            if (p?.kind === "hv.prompt-template" && p.typed && p.expanded) {
              const pair = { typed: p.typed, expanded: p.expanded };
              setTranscripts((prev) => {
                const cur = prev[sid] ?? [];
                const next = applyPromptTemplatePair(cur, pair);
                // Identity means nothing matched — skip the re-render.
                return next === cur ? prev : { ...prev, [sid]: next };
              });
            }
            if (p?.kind === "hv.skill" && p.name) {
              // Round 6: track EVERY invocation for the top-bar chip's "used"
              // marks — the use_skill happy path (detected:false) used to be
              // dropped here, so nothing outside its tool card knew it happened.
              setSkillsUsed((prev) => {
                const cur = prev[sid];
                if (cur?.includes(p.name!)) return prev;
                return { ...prev, [sid]: [...(cur ?? []), p.name!] };
              });
              // The transcript notice stays for the raw-read heuristic ONLY: the
              // use_skill path already renders its own tool card.
              if (p.detected) {
                appendItem(sid, { kind: "notice", text: `Loaded skill “${p.name}” by reading it directly` });
              }
            }
          } catch {
            /* not JSON — ignore */
          }
        }
      }
    };
    const offUiRequest = window.hv.onUiRequest(handleUiRequest);
    // Catch up on anything raised before this window existed. Errors are
    // swallowed: a window that cannot reach main has larger problems, and the
    // badge still reports the count.
    void window.hv
      .pendingUiRequests()
      .then((rs) => rs.forEach(handleUiRequest))
      .catch(() => {});

    void window.hv.listModels().then(setScheduleModels).catch(() => {});
    // §35: the schedules list feeds BOTH the page and the sidebar row's
    // subtitle — one fact, one reader path, so they cannot disagree.
    void window.hv
      .schedulesList()
      .then((list) => {
        setSchedules(list);
        // The launch-time `hv:schedules-missed` push RACES this subscription and
        // loses: catchUp runs inside registerIpc, which index.ts calls right
        // after openWindow() returns — before this renderer exists — and
        // broadcast has no replay. The boot list is the answer for the
        // cold-start path, which is the case the dialog exists for.
        if (list.some((s) => s.missed)) setMissedOpen(true);
      })
      .catch(() => {});
    const offSchedules = window.hv.onSchedulesChanged(setSchedules);
    // The agent proposed a schedule: the drawer is the confirm step, and it must
    // answer the pending envelope on Create AND on Cancel.
    const offScheduleDrawer = window.hv.onScheduleDrawerRequest((r) => {
      setScheduleDrawerReq(r);
      navigateRef.current?.({ view: "schedules" });
    });
    const offMissed = window.hv.onSchedulesMissed(() => setMissedOpen(true));
    // §35: a scheduled run's prompt came from main, so draw the user's message
    // here — the composer never saw it, and a transcript that opens straight
    // into the reply hides the one thing the run was asked to do.
    const offPrompted = window.hv.onSessionPrompted(({ sessionId, text }) => {
      appendItem(sessionId, { kind: "user", text, ts: Date.now() });
    });
    // A finish notification was clicked: land on the run, in its own workspace.
    const offShowSession = window.hv.onShowSession(({ sessionId, workspaceId }) => {
      setActiveWs(workspaceId);
      void openSessionRef.current?.(sessionId);
    });

    const offSubStatus = window.hv.onSubagentStatus(({ sessionId, runId, status, cost }) => {
      setDelegations((p) => {
        const run = p[sessionId]?.[runId];
        if (!run) return p;
        const live = {
          currentTool: status.currentTool as string | undefined,
          activityState: status.activityState as string | undefined,
          attentionReason: status.attentionReason as string | undefined,
          turnCount: status.turnCount as number | undefined,
          recentTools: status.recentTools as Array<{ tool: string; args?: string }> | undefined,
          // Keep the last figure when a tick arrives without one: a stopped or
          // finishing run must freeze on what it cost, never blank back to
          // nothing after having shown a number.
          cost: cost ?? run.live?.cost,
          // Same keep-the-last rule as cost, for the same reason: this object is
          // REBUILT on every push, so a field omitted here is silently dropped
          // on the next tick rather than merged.
          context: (status.context as { window: number; limit: number } | undefined) ?? run.live?.context,
          // main calls these `steps` (upstream's own word); the card calls them
          // children. Same keep-the-last rule as the two above.
          children: (status.steps as DelegationChild[] | undefined) ?? run.live?.children,
        };
        return { ...p, [sessionId]: { ...p[sessionId], [runId]: { ...run, live } } };
      });
    });

    // §23: live plan-file progress (checklist n/m + status) from the fs watcher.
    const offPlanChanged = window.hv.onPlanChanged(({ sessionId, workspaceId, path, status, done, total }) => {
      updatePlanCardByPath(path, { status, done, total });
      // Keep the active-plan pill live. When main tags the push with a
      // sessionId (the respawn path) this also CREATES the entry — that is how
      // a restored plan reaches the pill with its real status instead of a
      // guessed "draft".
      setActivePlan((p) => {
        let changed = false;
        const next: Record<string, PlanCardData> = {};
        for (const [sid, card] of Object.entries(p)) {
          if (card.path === path) { changed = true; next[sid] = { ...card, status, done, total }; }
          else next[sid] = card;
        }
        if (sessionId && !next[sessionId]) {
          changed = true;
          next[sessionId] = { sessionId, workspaceId, path, status, done, total };
        }
        return changed ? next : p;
      });
    });

    const offPiExit = window.hv.onPiExit(({ sessionId, code, intentional, stderr }) => {
      // Dead Pi: its prompts are unanswerable and dangerous mode never survives a respawn.
      setUiQueue((q) => dropSession(q, sessionId));
      setDangerous((p) => ({ ...p, [sessionId]: false }));
      setBusy((p) => ({ ...p, [sessionId]: false }));
      // Dead Pi won't emit tool_execution_end — drop any dangling FOREGROUND
      // delegation cards. Async (detached) runs survive the process; a resume
      // re-syncs their cards via /hv-subagent-list.
      setDelegations((p) => {
        const cur = p[sessionId];
        if (!cur) return p;
        const kept = Object.fromEntries(Object.entries(cur).filter(([, r]) => r.kind === "async"));
        return { ...p, [sessionId]: kept };
      });
      if (!intentional) {
        setCrashCodes((p) => ({ ...p, [sessionId]: code ?? -1 }));
        // B2: crash lands in the transcript too, with a retriable action.
        // Round 12: and with the child's stderr tail, when there is one. A bare
        // exit code sent people to a terminal to find out what the app already
        // knew — the launcher/Node mismatch that motivated this printed a
        // perfectly clear SyntaxError that never reached the window.
        appendItem(sessionId, {
          kind: "error",
          text: `The session crashed (code ${code ?? -1}).`,
          retriable: true,
          detail: stderr || undefined,
        });
      }
      setStatuses((p) => {
        const next = { ...p };
        if (intentional) delete next[sessionId];
        else next[sessionId] = "crashed";
        return next;
      });
    });

    const offPiEvent = window.hv.onPiEvent((e) => {
      const sid = e.sessionId as string | undefined;
      if (!sid) return;
      // The verdict on a turn that ended on an error (see errorVerdict): anything
      // but a retry means the failure was final, and its card lands now.
      if (errorVerdict.current.has(sid) && e.type !== "auto_retry_start") {
        errorVerdict.current.delete(sid);
        flushPendingError(sid);
      }
      // §7 round 25: any event resets the "Waiting for the model · Ns" counter.
      activityRef.current[sid] = { eventAt: Date.now(), streamAt: activityRef.current[sid]?.streamAt ?? 0 };
      scheduleFlush();
      // pi-subagents' wait tool is always intercepted by the bridge in HappyVibe
      // (async results auto-deliver as a new turn), so it never does anything
      // useful — hide its card entirely instead of showing a scary blocked-tool
      // error. Name-matched via the shared set, because upstream renamed it once
      // already (`wait` → `subagent_wait`, no alias) and a literal here silently
      // starts rendering the card again.
      if (isWaitTool((e as { toolName?: string }).toolName)) return;
      // §23: plan-mode tools are internal transitions — the PlanCard/banner
      // represent them, so never render them as raw tool cards.
      if (PLAN_TOOL_NAMES.has((e as { toolName?: string }).toolName ?? "")) return;
      // A `subagent` call that only INSPECTS a run (`{action:"status"}`) is the
      // model polling its own machinery, not work the user asked for. It used to
      // draw a delegation card with no agent and no task — literally "→ asked ?".
      // Hidden for the same reason as the wait tool above; the delegation, its
      // result and any artifact read all still show.
      // Only the pre-switch `subagent` tool had machinery-only calls. tintinweb's `Agent`
      // always carries work (`subagent_type` + `prompt`, none of the old field names), and
      // running it through this guard hid EVERY delegation card (GUI pass, 2026-09-27).
      if (
        (e as { toolName?: string }).toolName === "subagent"
        && isSubagentQuery((e as { args?: unknown }).args)
      ) return;
      // §7 round 16: a tool call IS the next action — settle the reasoning that
      // chose it, so the collapsed block sits above the card it produced.
      if (e.type === "tool_execution_start") {
        toolDraftRef.current[sid] = null; // the card has landed; it carries the headline now
        commitThinking(sid);
        const t = e as unknown as { toolCallId: string; toolName: string; args: unknown };
        commitStream(sid); // flush the live bubble before the tool card (order preserved)
        const pending = pendingApproval.current[sid];
        const approval = pending?.tool === t.toolName ? pending.choice : undefined;
        if (approval) pendingApproval.current[sid] = null;
        appendItem(sid, {
          kind: "tool",
          card: { toolCallId: t.toolCallId, toolName: t.toolName, args: t.args, status: "running", approval },
        });
        // V2.C1: raise a run card in the sticky section (concurrent runs stack).
        // Raised as "fg"; if the delegation turns out async (tool_execution_end
        // carries details.asyncId) this card is dropped and the async card
        // (keyed by runId, raised by the hv.subagent `started` notify) takes over.
        if (isSubagentTool(t.toolName)) {
          const run: DelegationRun = {
            id: t.toolCallId,
            kind: "fg",
            toolCallId: t.toolCallId,
            // Either stack (`agent` / tintinweb `subagent_type`): applySubagentStarted matches the
            // `started` notify to THIS run by agent name, so a wrong name would draw two circles.
            agent: delegationAgent(t.args) ?? "subagent",
            label: delegationLabel(t.args),
            startedAt: Date.now(),
            status: "running",
          };
          setDelegations((p) => ({ ...p, [sid]: { ...p[sid], [run.id]: run } }));
        }
      }
      // B6: subagent delegation streams the child transcript live through
      // tool_execution_update.partialResult (s0.3). Merge it onto the card.
      if (e.type === "tool_execution_update") {
        const t = e as unknown as { toolCallId: string; toolName?: string; partialResult?: unknown };
        if (isSubagentTool(t.toolName)) {
          const trace = traceFromUpdate(t.partialResult);
          const idx = toolIndex.current[sid] ??= new Map();
          setTranscripts((p) => ({
            ...p,
            [sid]: updateToolCard(p[sid] ?? [], idx, t.toolCallId, (card) => ({ ...card, trace })),
          }));
        }
      }
      if (e.type === "tool_execution_end") {
        // §22: the first wow, once. The old overlay's step 3 said this in a
        // card in the corner; it says it here, where the cards actually are.
        if (sid === firstRunSession.current && !wowShown.current.tools) {
          wowShown.current.tools = true;
          appendItem(sid, { kind: "notice", text: ONBOARDING_COPY.noticeTools });
        }
        const t = e as unknown as { toolCallId: string; toolName?: string; result: unknown; isError: boolean };
        const isSub = isSubagentTool(t.toolName);
        // §23: a plan-mode block arrives as an error end — keep it calm ("skipped").
        const blocked = planBlocked.current[sid]?.has(t.toolCallId);
        if (blocked) planBlocked.current[sid]?.delete(t.toolCallId);
        const idx = toolIndex.current[sid] ??= new Map();
        setTranscripts((p) => ({
          ...p,
          [sid]: updateToolCard(p[sid] ?? [], idx, t.toolCallId, (card) => ({
            ...card,
            status: blocked ? ("skipped" as const) : t.isError ? ("error" as const) : ("done" as const),
            result: t.result,
            // The end lacks the transcript — merge the outcome onto the
            // live trace so messages captured during _update survive.
            ...(isSub ? { trace: mergeTrace(card.trace, traceFromEnd(t.result)) } : {}),
          })),
        }));
        if (isSub) {
          // Async dispatch: this tool call returned immediately (details.asyncId).
          // RE-KEY the card from toolCallId to runId rather than dropping it and
          // waiting for the bridge's `started` notify to raise a fresh one.
          //
          // pi-subagents 0.50 made that notify unreliable: every top-level
          // delegation now runs as mode:"workflow" (its legacy single/chain/parallel
          // entry points were removed), and the workflow path emits only
          // `subagent:async-complete` — never `subagent:async-started`. Measured
          // twice with a probe extension: the handler never fires. (0.55 unwrapped
          // single-child launches, so at 0.58 the notify DOES fire again — the
          // re-key still wins because the notify carries no toolCallId and so
          // cannot caption two same-agent runs apart. See d1.md §0.58.) Raising
          // the card from the notify therefore showed the user NOTHING for the whole run,
          // then dropped the result in — the opposite of PRD §12's "watch it run
          // while you keep chatting".
          //
          // Everything the card needs is already here and is NOT redacted: the
          // runId is details.asyncId, and this card already carries the real task
          // and agent from tool_execution_start's original args. So the conversion
          // is strictly more robust than the notify AND survives whichever path
          // upstream takes next. The `started` handler stays as belt-and-braces
          // (it still fires for nested/single runs) and is idempotent against this.
          const detached = asyncResultInfo(t.result);
          if (detached) {
            // §12 (2026-08-30): the ONE moment both ids exist together. The
            // completion notify carries only the runId, so without this the
            // transcript card froze at "running in the background" forever.
            (asyncCards.current[sid] ??= new Map()).set(detached.asyncId, t.toolCallId);
            setDelegations((p) => {
              const fg = p[sid]?.[t.toolCallId];
              if (!fg) return p;
              const next = { ...p[sid] };
              delete next[t.toolCallId];
              // Keep an already-raised async card (its status/live fields), but the
              // TASK and AGENT come from THIS card: `fg` took them from
              // tool_execution_start's own args, which are exact per call. The
              // notify's caption is a best-effort pairing — `subagent:async-started`
              // carries no tool call id, so with two same-agent delegations in one
              // turn it cannot tell them apart. Letting it win is what captioned a
              // Beat Saber run "Minesweeper" (2026-08-29); the store now declines to
              // guess, and this prefers the value that was never a guess.
              const raised = next[detached.asyncId];
              next[detached.asyncId] = raised
                ? { ...raised, label: fg.label || raised.label, agent: fg.agent || raised.agent }
                : { ...fg, id: detached.asyncId, kind: "async", status: "running" };
              return { ...p, [sid]: next };
            });
          } else {
            // Foreground (async:false): mark done/failed — the card shows the
            // outcome briefly, then slides away; remove after the animation.
            const status = t.isError ? ("error" as const) : ("done" as const);
            setDelegations((p) => {
              const run = p[sid]?.[t.toolCallId];
              return run ? { ...p, [sid]: { ...p[sid], [t.toolCallId]: { ...run, status } } } : p;
            });
            // A2 (2026-09-10): flag the exit 150 ms before the delete, so CSS
            // can play it. One timer pair off one constant — a second clock
            // somewhere else is how an exit ends up half-played.
            setTimeout(() => {
              setDelegations((p) => {
                const run = p[sid]?.[t.toolCallId];
                return run ? { ...p, [sid]: { ...p[sid], [t.toolCallId]: { ...run, leaving: true } } } : p;
              });
            }, 2_500 - DUR.base);
            setTimeout(() => {
              setDelegations((p) => {
                if (!p[sid]?.[t.toolCallId]) return p;
                const next = { ...p[sid] };
                delete next[t.toolCallId];
                return { ...p, [sid]: next };
              });
            }, 2_500);
          }
        }
      }
      const ame = (e as { assistantMessageEvent?: { type: string; delta?: string } }).assistantMessageEvent;
      if (e.type === "message_update" && ame?.type === "text_delta" && ame.delta) {
        // Round 11: Stop already closed this bubble, but the abort is still in
        // flight (renderer → main → child stdin), so late deltas land here. Merge
        // them into the bubble we just committed instead of opening a second one.
        if (aborted.current[sid]) {
          const delta = ame.delta;
          setTranscripts((p) => ({ ...p, [sid]: mergeIntoLastAssistant(p[sid] ?? [], delta) }));
          return;
        }
        // Perf: accumulate in the ref (O(1)) and repaint one live bubble per
        // frame — no transcript-array copy, no committed-markdown re-parse.
        // The turn has moved on to the answer — settle the reasoning first, so
        // the collapsed block lands ABOVE the bubble it produced.
        if (!streaming.current[sid]) commitThinking(sid);
        streamRef.current[sid] = applyDelta(streamRef.current, sid, ame.delta, streaming.current[sid]);
        activityRef.current[sid] = { eventAt: Date.now(), streamAt: Date.now() };
        streaming.current[sid] = true;
        scheduleFlush();
      }
      // §7 round 16 — the agent's own reasoning, streamed live.
      //
      // Pi already emits these three on the same channel as text_delta
      // (json-event.js forwards the event untouched); the app simply never read
      // them. They accumulate in thinkRef and mirror into thinkingText on the
      // SAME rAF as the answer, so a long think shows its reasoning as it
      // happens instead of a spinner. thinking_end does NOT commit — see
      // commitThinking for why the next action does.
      if (e.type === "message_update" && ame?.type === "thinking_start") {
        thinkRef.current[sid] = "";
        thinkStart.current[sid] = Date.now();
        scheduleFlush();
      }
      if (e.type === "message_update" && (ame?.type === "thinking_delta" || ame?.type === "thinking") && ame.delta) {
        thinkRef.current[sid] = (thinkRef.current[sid] ?? "") + ame.delta;
        activityRef.current[sid] = { eventAt: Date.now(), streamAt: Date.now() };
        scheduleFlush();
      }
      // A triggered turn (e.g. an async subagent completion delivering its
      // result) starts without a local send, so mark busy here too — otherwise
      // the composer would send a fresh prompt instead of steering into it.
      if (e.type === "agent_start") {
        toolDraftRef.current[sid] = null; // review I5: a crashed or retried attempt leaves no label behind
        setBusy((p) => (p[sid] ? p : { ...p, [sid]: true }));
      }
      // A retry after a mid-tool-call stream error starts a fresh assistant message.
      if (e.type === "message_start") {
        toolDraftRef.current[sid] = null;
      }
      // §7 round 25 — the busy status line. Pi strips `partial` over RPC, so
      // the raw fragments ARE the arguments until the card lands (d1.md).
      if (e.type === "message_update" && ame?.type === "toolcall_start") {
        const s = ame as unknown as { contentIndex: number; toolName?: string };
        toolDraftRef.current[sid] = { contentIndex: s.contentIndex, toolName: s.toolName ?? "", raw: "" };
      }
      if (e.type === "message_update" && ame?.type === "toolcall_delta") {
        const d = ame as unknown as { contentIndex: number; delta?: string };
        const cur = toolDraftRef.current[sid];
        // ponytail: one draft per session, the latest call; parallel calls in one message show the newest.
        if (cur && cur.contentIndex === d.contentIndex && d.delta) toolDraftRef.current[sid] = { ...cur, raw: cur.raw + d.delta };
      }
      if (e.type === "message_update" && ame?.type === "toolcall_end") {
        toolDraftRef.current[sid] = null;
      }
      if (e.type === "agent_end") {
        toolDraftRef.current[sid] = null;
        // A turn that thought and then said nothing still keeps its reasoning.
        commitThinking(sid);
        commitStream(sid); // finalize the live bubble into the transcript
        stampTurnEnd(sid); // round 15: "· 34s" on that bubble, now that it exists
        // §22: the second wow, once — after a whole turn, when there is
        // something in the window worth opening the gauge for. AFTER the reply
        // is committed and stamped, so the notice lands below it, not above.
        if (sid === firstRunSession.current) {
          firstRunTurns.current += 1;
          if (!wowShown.current.context) {
            wowShown.current.context = true;
            appendItem(sid, { kind: "notice", text: ONBOARDING_COPY.noticeContext });
          } else if (firstRunTurns.current >= 2 && !wowShown.current.extend) {
            // §22 (2026-10-09): one turn later, so two notices never land at once.
            wowShown.current.extend = true;
            appendItem(sid, { kind: "notice", text: ONBOARDING_COPY.noticeExtend, goTo: "plugins" });
          }
        }
        delete aborted.current[sid]; // the abort window closes with the turn
        // A provider error waits for Pi's verdict: the next event says whether
        // this attempt is retried (no card) or was the last one (the card).
        if (pendingError.current[sid]) errorVerdict.current.add(sid);
        setBusy((p) => ({ ...p, [sid]: false }));
        setTurns((p) => ({ ...p, [sid]: (p[sid] ?? 0) + 1 }));
      }
      // Auto-retry around a transient provider error (Pi retries with backoff).
      // Show it as a live notice instead of a frozen-looking gap; the deferred
      // hard error card only lands if all retries are exhausted (agent_end).
      if (e.type === "auto_retry_start") {
        const r = e as unknown as { attempt?: number; maxAttempts?: number; delayMs?: number; errorMessage?: string };
        delete pendingError.current[sid]; // this failure is being retried, not final
        errorVerdict.current.delete(sid);
        commitStream(sid);
        retryStarted.current[sid] ??= Date.now();
        // The turn is paused, not over: agent_end cleared `busy` a moment ago, and
        // without it Stop disappears and a new message would start a fresh turn
        // instead of joining this one.
        setBusy((p) => (p[sid] ? p : { ...p, [sid]: true }));
        // A pause, in one notice that updates in place: what is wrong and when
        // the next try is. The provider's own words and the try count ride the
        // hover title; if the tries run out, the error card at agent_end carries them.
        const title = `${r.errorMessage ?? "Unknown error"} (try ${r.attempt ?? 1} of ${r.maxAttempts ?? "?"})`;
        upsertRetryNotice(sid, retryNoticeText(r), title);
      }
      if (e.type === "auto_retry_end") {
        const r = e as unknown as { success?: boolean };
        const started = retryStarted.current[sid];
        delete retryStarted.current[sid];
        if (r.success) resolveRetryNotice(sid, resumedText(Date.now() - (started ?? Date.now())));
        else resolveRetryNotice(sid, null); // exhausted or stopped — the error card (agent_end) tells the story
      }
      // B5: compaction is slow (Pi's model summarization, not our bug), so show
      // an ONGOING notice that resolves in place — never a scary error box.
      // compaction_end bumps turns so the gauge re-reads (it'll read "pending"
      // until the next LLM response) and the open panel re-fetches its snapshot.
      if (e.type === "compaction_start") {
        commitStream(sid); // flush any live bubble before the notice
        // Reserved, not predicted (see upsertRetryNotice): an overflow's error card
        // can be queued in this same event, by the errorVerdict flush above.
        const id = idCounter.current++;
        compactionNotice.current[sid] = id;
        setTranscripts((p) => ({ ...p, [sid]: [...(p[sid] ?? []), { kind: "notice", text: "Compacting context…", pending: true, id, live: true }] }));
      }
      if (e.type === "compaction_end") {
        const noticeId = compactionNotice.current[sid];
        delete compactionNotice.current[sid];
        setTranscripts((p) => {
          const items = p[sid];
          if (!items) return p;
          const i = items.findIndex((it) => it.id === noticeId && it.kind === "notice");
          if (i < 0) {
            // No pending notice found (missed start) — append a resolved one.
            return { ...p, [sid]: [...items, { kind: "notice", text: "Compaction complete", pending: false, id: idCounter.current++ }] };
          }
          const next = items.slice();
          next[i] = { ...items[i], kind: "notice", text: "Compaction complete", pending: false };
          return { ...p, [sid]: next };
        });
        setTurns((p) => ({ ...p, [sid]: (p[sid] ?? 0) + 1 }));
        setCompactions((p) => ({ ...p, [sid]: (p[sid] ?? 0) + 1 }));
      }
      // B2: pending steering/follow-up queue. Messages that leave the queue
      // were delivered to the agent — append them as user items right there,
      // keeping transcript order truthful.
      if (e.type === "queue_update") {
        const { queue, delivered } = applyQueueUpdate(queueRef.current[sid] ?? emptyQueue, e);
        queueRef.current[sid] = queue;
        setQueues((p) => ({ ...p, [sid]: queue }));
        // Round 27: while a Take back is in flight, a text that left the queue may have been
        // CLEARED rather than delivered — clear_queue's answer decides (takeBackQueue).
        const c = clearing.current[sid];
        let landed = delivered;
        if (c?.inFlight) {
          c.held.push(...delivered);
          landed = [];
        } else if (c?.owed.length) {
          const t = takeCleared(delivered, c.owed);
          c.owed = t.owed;
          landed = t.delivered;
        }
        for (const text of landed) {
          commitStream(sid); // flush any live bubble before the delivered user item
          // A steer delivered mid-turn does NOT restart the clock: the turn
          // the user is waiting on is still the one that began with their
          // first prompt, and resetting here would report it as shorter.
          appendItem(sid, { kind: "user", text, ts: Date.now() });
        }
      }
      // B2: provider errors (model call failed) as distinct transcript items.
      // "aborted" is the user's own Stop — no error item for that. We DEFER the
      // card: Pi fires message_end(error) on every failed attempt, so committing
      // it now would stack a red card per retry. Hold it; agent_end flushes it if
      // the turn ultimately failed, while auto_retry_start clears it on a retry.
      if (e.type === "message_end") {
        const m = (e as {
          message?: {
            role?: string; stopReason?: string; errorMessage?: string; provider?: string; model?: string;
            timestamp?: number; content?: string | Array<{ type?: string; text?: string }>;
          };
        }).message;
        // §17 round 28: the bubble learns Pi's own timestamp — the key a fork is made by.
        if (m?.role === "user" && typeof m.timestamp === "number") {
          const ts = m.timestamp;
          const text = typeof m.content === "string"
            ? m.content
            : (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
          setTranscripts((p) => {
            const n = stampPiTs(p[sid] ?? [], ts, stripInjectedBlocks(text));
            return n === p[sid] ? p : { ...p, [sid]: n };
          });
        }
        if (m?.role === "assistant" && m.stopReason === "error") {
          // The partial answer is held with the error (discardStream): shown with
          // the card if this failure is final, dropped if Pi retries the attempt.
          const partial = discardStream(sid);
          // Keep the provider and model alongside the text: some providers answer
          // a failure with a word ("ERROR", "terminated") and nothing else, and
          // then the only way to say anything useful is to name what failed.
          pendingError.current[sid] = {
            raw: m.errorMessage || "The model call failed.",
            ...(m.provider ? { provider: m.provider } : {}),
            ...(m.model ? { model: m.model } : {}),
            ...(partial ? { partial } : {}),
          };
        }
      }
    });

    // Cleanup: without this, StrictMode's dev double-mount leaves two
    // listeners registered and every stream delta renders twice.
    // A config change (MCP, skills, prompts, built-in tools) → main respawns this
    // session (resumed) to apply it, and says which. The intentional exit clears
    // the crash banner (onPiExit); note why it blinked.
    const offReloading = window.hv.onSessionReloading(({ sessionId, reason }) => {
      appendItem(sessionId, { kind: "notice", text: reloadNotice(reason), title: reloadNoticeTitle(reason) });
    });

    // An extension asked for a prompt HappyVibe has no UI for. Main already
    // denied it so the extension isn't left hanging; say so rather than letting
    // it look like nothing happened.
    const offUiUnhandled = window.hv.onUiUnhandled(({ sessionId }) => {
      appendItem(sessionId, {
        kind: "notice",
        text: "An extension asked something HappyVibe can't display — denied.",
      });
    });

    return () => {
      offSessions();
      offUiRequest();
      offPiExit();
      offPiEvent();
      offPlanChanged();
      offReloading();
      offUiUnhandled();
      offSubStatus();
      offSchedules();
      offScheduleDrawer();
      offMissed();
      offPrompted();
      offShowSession();
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // ── W2.2: tab/editor handlers ──────────────────────────────────────
  const openFileTab = useCallback((wsId: string, rel: string): void => {
    // WS7: opening any AGENTS.md opens the edition dialog, not a plain editor tab.
    if (tabBasename(rel) === "AGENTS.md") {
      setAgentsMd(rel);
      return;
    }
    setActiveWs(wsId); // the layout being filled is this workspace's
    setTabsByWs((p) => ({ ...p, [wsId]: openFile(p[wsId] ?? emptyTabs, rel) }));
  }, []);

  // Stable identity so memoized transcript items don't re-render per App
  // update — the current workspace is read through a ref at click time.
  const selectedWsRef = useRef<string | null>(null);
  useEffect(() => {
    selectedWsRef.current = sessions.find((s) => s.id === selectedId)?.workspaceId ?? null;
  }, [selectedId, sessions]);
  const openFileFromCard = useCallback(
    (rel: string): void => {
      if (selectedWsRef.current) openFileTab(selectedWsRef.current, rel);
    },
    [openFileTab]
  );

  const watchedWsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const want = watchTargets(tabsByWs, activePlan);
    const have = watchedWsRef.current;
    for (const w of want) if (!have.has(w)) void window.hv.watchWorkspace(w).catch(() => {});
    for (const w of have) if (!want.has(w)) void window.hv.unwatchWorkspace(w).catch(() => {});
    watchedWsRef.current = want;
  }, [tabsByWs, activePlan]);

  /**
   * §29 1b: the branch under every workspace row. Cheap by construction — one
   * `git status` per workspace at mount, then main's `.git` watch pushes when a
   * branch moves, including one switched in an outside terminal (the file-tree
   * watcher filters `.git`, so nothing else would ever notice).
   */
  const [gitBranches, setGitBranches] = useState<Record<string, string | null>>({});
  /**
   * §29: every root that draws a branch line — the projects and their
   * worktrees. `gitStatus` for a worktree is also what makes main refresh
   * discovery for it, so this one loop feeds both.
   */
  const roots = useMemo(
    () => [...workspaces, ...Object.values(worktrees).flat().map((w) => w.path)],
    [workspaces, worktrees],
  );
  useEffect(() => {
    let alive = true;
    const load = (ws: string): void => {
      void window.hv.gitStatus(ws).then((p) => {
        if (!alive) return;
        setGitBranches((m) => ({ ...m, [ws]: p.status?.branch.branch ?? null }));
      }).catch(() => {});
    };
    for (const ws of roots) load(ws);
    const off = window.hv.onGitChanged(({ workspaceId }) => load(workspaceId));
    return () => { alive = false; off(); };
  }, [roots]);

  useEffect(
    () =>
      window.hv.onWorktreesChanged(({ workspaceId, worktrees: list }) =>
        setWorktrees((p) => ({ ...p, [workspaceId]: list })),
      ),
    [],
  );

  const gitInfo = useMemo(() => {
    const out: Record<string, { branch: string | null; changes: number | null; tint: "green" | "amber" }> = {};
    for (const ws of roots) {
      out[ws] = {
        branch: gitBranches[ws] ?? null,
        changes: ws === activeWs ? gitSummary.files : null,
        tint: ws === activeWs ? badgeTint(gitSummary.changedLines) : "green",
      };
    }
    return out;
  }, [roots, gitBranches, activeWs, gitSummary]);

  /**
   * §29: the working tree of the ACTIVE workspace. Refetched when the workspace
   * changes and whenever main pushes hv:git-changed — which it fires from the fs
   * watcher, the narrow `.git` watch and turn end, suppressing the first two
   * while a session here is busy. The renderer therefore never polls.
   *
   * Only the active workspace runs a `git status`; the sidebar's other rows get
   * a branch name only, because a status sweep of every repo at boot is a cost
   * nobody asked for.
   */
  useEffect(() => {
    if (!activeWs) {
      setGitStatus(null);
      return;
    }
    let alive = true;
    const refresh = (): void => {
      void window.hv.gitStatus(activeWs).then((p) => {
        if (!alive) return;
        setGitStatus(p);
        setGitAvailable(p.state.kind !== "no-git");
      }).catch(() => {});
    };
    refresh();
    const off = window.hv.onGitChanged(({ workspaceId }) => {
      if (workspaceId === activeWs) refresh();
    });
    return () => {
      alive = false;
      off();
    };
  }, [activeWs]);

  // WS7: session context stats for the tab-strip bubble + panel, plus the cost
  // ledger for the spend pill. Both fetched once per agent_end (turns bump),
  // debounced; reset search/context/cost on session switch. Settling on
  // agent_end is deliberate: Pi only writes a call's usage once the message
  // lands, so there is no honest intra-turn number to show.
  const selectedTurns = selectedId ? turns[selectedId] : 0;
  useEffect(() => {
    setSearchOpen(false);
    setContextOpen(false);
    setCostOpen(false);
    if (!selectedId) { setSelStats(null); setSelCalls(null); return; }
    let live = true;
    const t = setTimeout(() => {
      window.hv.getStats(selectedId).then((s) => live && setSelStats(s as SessionStats | null));
      window.hv.getSessionCalls(selectedId).then((c) => live && setSelCalls(c)).catch(() => {});
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [selectedId, selectedTurns]);

  // §14 round 6: the session's LOADED skill set comes from main's per-session
  // manifest (the exact dirs passed to Pi as --skill). Re-fetched when the
  // skills config changes, since that respawns sessions with a new manifest.
  useEffect(() => {
    if (!selectedId) return;
    let live = true;
    const load = (): void => {
      void window.hv.skillsSession(selectedId).then((s) => { if (live) setSkillsLoaded((p) => ({ ...p, [selectedId]: s })); });
    };
    load();
    const off = window.hv.onSkillsChanged(load);
    return () => { live = false; off(); };
  }, [selectedId]);

  /**
   * §12 (2026-08-29): fetch the agent roster per session, for the composer's
   * `@agent` menu and the delegate chip.
   *
   * It used to be requested ONLY by AgentsView on mount, which made both
   * affordances empty until the user had visited the settings page — precisely
   * the user the "delegate from the flow" item exists for. Same shape as the
   * skills effect above; the reply arrives as an hv.agents notify.
   */
  useEffect(() => {
    if (!selectedId) return;
    void window.hv.listAgents(selectedId);
  }, [selectedId]);

  /**
   * §26: persist the layout. Debounced, because a divider drag fires this on
   * every animation frame and config.json is a whole-file rewrite.
   *
   * Gated on layoutLoaded: the first render's `{}` would otherwise land before
   * the stored layout had been read, wiping it on every launch.
   */
  useEffect(() => {
    if (!layoutLoaded) return;
    const id = setTimeout(() => {
      void window.hv.setWindowTabs(tabsByWs as unknown as Record<string, unknown>).catch(() => {});
    }, 400);
    return () => clearTimeout(id);
  }, [tabsByWs, layoutLoaded]);

  /**
   * §7 round 23 — tell main what this window HOLDS, on every layout change.
   *
   * This is how a prompt finds the window showing its session (promptRouting.ts)
   * and how closing a window knows which terminals and panes went with it. It is
   * DECLARED rather than derived: main must not learn to parse a tab id, and the
   * tabs module is the only thing that knows what one means.
   *
   * NOT debounced, unlike the persist above — routing a prompt to the window
   * that had the tab 400ms ago is exactly the bug this prevents.
   */
  useEffect(() => {
    if (!layoutLoaded) return;
    const all = Object.values(tabsByWs);
    void window.hv.windowHolds({
      sessions: all.flatMap(allChats),
      terminals: all.flatMap(allTerminals),
      browsers: all.flatMap(allBrowsers),
    });
  }, [tabsByWs, layoutLoaded]);

  /**
   * §26 part 2: this session's terminal no longer belongs on its card stack —
   * it was killed, or the human promoted it to a tab. The PTY's own fate is
   * decided elsewhere; this only forgets the card.
   */
  /**
   * Retire an agent terminal's run — in TWO steps, like a delegation.
   *
   * It used to be one synchronous delete, so a killed terminal's circle
   * vanished in a single frame with no animation at all (reported 2026-09-10 as
   * "almost invisible"). A delegation already did this properly: its 2.5s
   * outcome timer raises `leaving` before it removes the run.
   *
   * The delete still has to HAPPEN, and on its own clock rather than the
   * caller's, because the caller is usually main's exit push — see the render
   * site, which keeps a leaving run on screen after its live entry is gone.
   */
  const dropAgentTerminal = (sid: string, terminalId: string): void => {
    setAgentTerms((p) => {
      const run = p[sid]?.[terminalId];
      return run && !run.leaving ? { ...p, [sid]: { ...p[sid], [terminalId]: { ...run, leaving: true } } } : p;
    });
    setTimeout(() => {
      setAgentTerms((p) => {
        const forSession = p[sid];
        if (!forSession?.[terminalId]) return p;
        const { [terminalId]: _gone, ...rest } = forSession;
        return { ...p, [sid]: rest };
      });
    }, DUR.base);
  };

  /**
   * §26 part 2: the human moves an agent terminal into a tab of its own. The
   * agent NEVER does this — that invariant is the reason the card exists. The
   * PTY is untouched: the tab just attaches a fresh emulator to main's buffer.
   */
  const openAgentTerminalAsTab = (sid: string, ws: string, terminalId: string): void => {
    // B6 (2026-09-10): the run leaves the rail and becomes a tab, so the same
    // ghost that flew INTO the circle flies out of it to the tab. The origin
    // must be read BEFORE `dropAgentTerminal` removes the circle — a rect taken
    // from a node React has already unmounted is all zeros, and `flyGhost`
    // declines those rather than flashing something at the origin.
    // Found by the circle's MAP key, which for a terminal IS the terminal id we
    // were handed. The first attempt queried `data-hv-run-avatar` — the DOM
    // key, which is the tool call id once the join exists (A1 prereq 3) — so it
    // matched nothing and the flight silently never ran. Re-deriving the same
    // identity in a second place is the bug; asking for the id we already hold
    // is the fix.
    const from = document.querySelector<HTMLElement>(`[data-hv-run-key="${CSS.escape(terminalId)}"]`);
    // Measured NOW, while the circle is still laid out. Opening the tab makes it
    // the active one, which hides the chat pane the circle lives in — so by the
    // frame the destination exists, this node measures 0x0 and the flight would
    // decline. Reported as "#26 is not really visible"; it never ran at all.
    const fromRect = from?.getBoundingClientRect();
    setTabsByWs((p) => ({ ...p, [ws]: openTerminal(p[ws] ?? emptyTabs, terminalId) }));
    dropAgentTerminal(sid, terminalId);
    setActiveWs(ws);
    setView("chat");
    if (from && fromRect && fromRect.width > 0) {
      // Wait for the TAB to exist rather than assuming one frame is enough:
      // three state updates land here and the strip may commit on a later one.
      // Capped, so a tab that never appears costs a few frames and no more.
      let frames = 0;
      const whenTabExists = (): void => {
        const to = document.querySelector<HTMLElement>(`[data-hv-tab="${CSS.escape(termTab(terminalId))}"]`);
        if (to) void flyGhost(from, to, { duration: DUR.flight, fromRect, fit: "contain" });
        else if (++frames < 10) requestAnimationFrame(whenTabExists);
      };
      requestAnimationFrame(whenTabExists);
    }
  };

  /**
   * §26 part 2: ask before ending a session that still has terminals running.
   * Returns undefined when there are none, so a session without terminals ends
   * exactly as it did before — no extra click for the common case.
   */
  const askAboutTerminals = async (sid: string): Promise<"stop" | "keep" | null | undefined> => {
    const terms = await window.hv.sessionTerminals(sid).catch(() => []);
    if (!terms.length) return undefined;
    return new Promise((resolve) => setTermConfirm({ terms, resolve }));
  };

  /** §26: open a terminal in the focused pane of `ws`. ⌘T and the `+` menu. */
  const newTerminal = async (ws: string): Promise<void> => {
    window.hv.usageFeature(ws, "terminal"); // §39
    try {
      const info = await window.hv.termCreate(ws);
      setTerminals((p) => ({ ...p, [info.id]: info }));
      setTabsByWs((p) => ({ ...p, [ws]: openTerminal(p[ws] ?? emptyTabs, info.id) }));
      setActiveWs(ws);
      setView("chat");
    } catch (err) {
      surface(err);
    }
  };

  /**
   * §28: open a browser in the focused pane of `ws`. ⌘B and the `+` menu.
   *
   * Mirrors newTerminal exactly, with one difference that matters: the pane is
   * created BLANK (browsers.create starts at url: "") so the URL bar takes focus
   * and the human types where they want to go — a human-opened browser has no
   * destination to guess, unlike the agent's, which always opens ON something.
   */
  const newBrowser = async (ws: string, url?: string): Promise<void> => {
    try {
      const info = await window.hv.browserCreate(ws);
      setBrowsers((p) => ({ ...p, [info.id]: info }));
      // No tab to avoid: this opens where the human asked — the focused pane,
      // which the caller (⌘B or a specific pane's `+`) has just set. The AGENT's
      // call passes the chat tab instead, and only that path does placement.
      setTabsByWs((p) => ({ ...p, [ws]: openBrowserTab(p[ws] ?? emptyTabs, info.id) }));
      // Docs round: a help link opens ON its page, where a pane a human opens starts blank.
      if (url) await window.hv.browserNavigate(info.id, url);
      setActiveWs(ws);
      setView("chat");
    } catch (err) {
      surface(err);
    }
  };

  /**
   * Docs in the app (2026-09-29): every guide link — a screen's help link, Help ▸ HappyVibe Guide,
   * an error card — opens the User guide page at the right address. A page needs no workspace.
   */
  const [guide, setGuide] = useState({ url: docsIndexUrl, nonce: 0 });
  const openDocs = (url: string): void => {
    // Before any model is connected the app is locked to Models and the sidebar won't navigate,
    // so the page could not show: the system browser is the only door then.
    if (keyState === "missing") {
      void window.hv.openExternal(url);
      return;
    }
    setGuide((g) => ({ url, nonce: g.nonce + 1 }));
    navigate({ view: "guide" });
  };
  // Docs in the app: Help ▸ HappyVibe Guide. A ref, so the one subscription always sees the
  // current workspaces instead of the ones from the render it was made in.
  const openDocsRef = useRef(openDocs);
  openDocsRef.current = openDocs;
  useEffect(() => window.hv.onOpenDocs(() => openDocsRef.current(docsIndexUrl)), []);

  /**
   * §26: close a terminal tab, which KILLS its PTY — a terminal tab IS its
   * terminal. That is why this confirms where closing a chat tab does not: a
   * chat tab only stops showing a session that keeps running.
   */
  const closeTerminalTab = async (ws: string, paneIdx: number, tab: TabId): Promise<void> => {
    const id = terminalOf(tab);
    if (!id) return;
    const info = terminals[id];
    // Ask main rather than trusting the cached title: the poll is 500ms and a
    // confirm must not be decided by a stale label.
    if (info?.running && termSettings?.confirmCloseRunning) {
      const running = await window.hv.termForeground(id).catch(() => null);
      if (running && !window.confirm(`${running} is still running. Close anyway?`)) return;
    }
    await window.hv.termClose(id).catch(() => {});
    setTerminals((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
    setTabsByWs((p) => ({ ...p, [ws]: closeTab(p[ws] ?? emptyTabs, paneIdx, tab) }));
  };

  /**
   * §28: closing a browser tab DESTROYS its pane — a browser tab IS its browser,
   * exactly like a terminal tab.
   *
   * Round 15: it asks first when the session DRIVING it is mid-turn. Normally
   * there is nothing to confirm — nothing is running, nothing is unsaved, and
   * the page is one navigation away from coming back — but pulling the pane out
   * from under an agent that is reading it fails its turn, and now that ⌘W
   * reaches this tab type the close is one reflex keystroke away. A pane nobody
   * owns (⌘B) still closes silently, which is most of them.
   */
  const closeBrowserTab = (ws: string, paneIdx: number, tab: TabId): void => {
    const id = browserOf(tab);
    if (!id) return;
    const owner = browserOwners[id];
    if (owner && busy[owner]) {
      const title = sessions.find((s) => s.id === owner)?.title ?? "A session";
      if (!window.confirm(`${title} is using this browser right now. Close it anyway?`)) return;
    }
    void window.hv.browserClose(id).catch(() => {});
    setBrowsers((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
    setTabsByWs((p) => ({ ...p, [ws]: closeTab(p[ws] ?? emptyTabs, paneIdx, tab) }));
  };

  const closeFileTab = (wsId: string, paneIdx: number, tab: TabId): void => {
    // A chat closes via closeChatTab, a terminal via closeTerminalTab and a
    // browser via closeBrowserTab — each has different semantics (a chat keeps
    // running, a terminal dies, a browser pane is destroyed).
    if (isChatTab(tab) || isTermTab(tab) || isBrowserTab(tab)) return;
    const key = bufferKey(wsId, tab);
    if (dirtyMap[key] && !window.confirm(`Close ${tab}? Unsaved changes will be lost.`)) return;
    setTabsByWs((p) => ({ ...p, [wsId]: closeTab(p[wsId] ?? emptyTabs, paneIdx, tab) }));
    setDirtyMap((p) => {
      if (!(key in p)) return p;
      const next = { ...p };
      delete next[key];
      return next;
    });
  };
  /**
   * Round 11: close a chat tab. The SESSION keeps running (hibernation and the
   * sidebar own its lifecycle, §17) — this only stops showing it, which is why
   * there is no confirm and nothing is deleted.
   */
  /**
   * Round 11: get a session to run the skill creator in AND leave the user on its
   * chat. Both halves are the fix: the button was hidden without a session, and
   * on the path where it did fire the interview streamed into a chat nobody was
   * looking at — which is exactly "it does nothing".
   */
  const openSessionForSkillCreator = async (workspaceId?: string): Promise<string | null> => {
    const ws = workspaceId ?? wsId ?? workspaces[0];
    if (!ws) return null;
    // A session already focused in this workspace is the one to use.
    const current = selectedId && sessions.find((x) => x.id === selectedId);
    if (current && current.workspaceId === ws) {
      await selectSession(current.id);
      return current.id;
    }
    try {
      const meta = await window.hv.createSession(ws);
      setStatuses((p) => ({ ...p, [meta.id]: "running" }));
      setTranscripts((p) => ({ ...p, [meta.id]: [] }));
      setSelectedId(meta.id);
      setActiveWs(ws);
      setTabsByWs((p) => ({ ...p, [ws]: openChat(p[ws] ?? emptyTabs, meta.id) }));
      setSessions(await window.hv.listSessions());
      setView("chat");
      return meta.id;
    } catch (err) {
      surface(err);
      return null;
    }
  };

  const closeChatTab = async (ws: string, paneIdx: number, tab: TabId): Promise<void> => {
    const sid = sessionOf(tab);
    // §17 round 12: closing the LAST tab of a session ENDS its process. Until
    // now a chat tab was a pure view, which left the child running with no way
    // to stop it short of deleting the conversation. Counted across panes: the
    // same session open twice must survive one of them closing.
    if (sid && chatTabCount(tabsByWs[ws] ?? emptyTabs, sid) === 1) {
      if (
        busy[sid] &&
        !window.confirm("This session is still working. Close it and stop the agent?")
      ) {
        return;
      }
      // §26's existing confirm — a session with live terminals names them and
      // offers stop/keep. Undefined means it had none, so nothing is asked.
      const terms = await askAboutTerminals(sid);
      if (terms === null) return; // cancelled
      // Round 15: main deletes the session outright when no prompt was ever
      // sent, and says so — refresh the list rather than leaving a row for a
      // session that no longer exists.
      const res = await window.hv.closeSession(sid, terms).catch((e) => {
        surface(e);
        return { deleted: false };
      });
      if (res?.deleted) setSessions(await window.hv.listSessions());
    }
    const next = closeTab(tabsByWs[ws] ?? emptyTabs, paneIdx, tab);
    setTabsByWs((p) => ({ ...p, [ws]: next }));
    if (sid && selectedId === sid) {
      // Follow whatever took its place in that pane when it is a chat, so the
      // sidebar highlight, shortcuts and stats keep pointing at something real.
      // Going straight to null was half of the blank-center bug above.
      const a = next.panes[next.focused]?.active;
      const nextSid = a ? sessionOf(a) : null;
      setSelectedId(nextSid);
    }
  };
  // WS6: mutate this workspace's tab layout with a pure tabs.ts helper.
  const updateTabs = (wsId: string, fn: (t: WorkspaceTabs) => WorkspaceTabs): void =>
    setTabsByWs((p) => ({ ...p, [wsId]: fn(p[wsId] ?? emptyTabs) }));

  const setDirtyFlag = useCallback((key: string, d: boolean): void => {
    setDirtyMap((p) => (!!p[key] === d ? p : { ...p, [key]: d }));
  }, []);

  /**
   * §7 round 23 — remove a tab from THIS window with NO side effect on its
   * subject, which is what makes a move a move.
   *
   * The pure `closeTab` deliberately, never App's own closeTerminalTab /
   * closeBrowserTab wrappers: those kill the PTY and destroy the pane. Right
   * for closing a tab, catastrophic for moving one.
   */
  const detachTab = (ws: string, tab: TabId): void => {
    // A moved chat tab took its unsent message along (carryDraft): none stays behind here.
    if (isChatTab(tab)) dropDraft(sessionOf(tab));
    setTabsByWs((p) => {
      const t = p[ws];
      if (!t) return p;
      const slot = paneOf(t, tab);
      return slot < 0 ? p : { ...p, [ws]: closeTab(t, slot, tab) };
    });
  };

  /** Open any tab kind into a layout, by its id alone. */
  const openInto = (t: WorkspaceTabs, tab: TabId): WorkspaceTabs => {
    const sid = sessionOf(tab);
    if (sid) return openChat(t, sid);
    const tid = terminalOf(tab);
    if (tid) return openTerminal(t, tid);
    const bid = browserOf(tab);
    if (bid) return openBrowserTab(t, bid);
    return openFile(t, tab);
  };

  /**
   * Hand a tab to another window — a brand-new one, or an existing one by id.
   *
   * The source detaches only once main CONFIRMS: detaching first would lose the
   * tab outright if the target window died between the click and the push.
   */
  const moveTabToWindow = async (
    ws: string,
    tab: TabId,
    target: "new" | number,
    at?: { x: number; y: number },
  ): Promise<void> => {
    // A file tab carries its buffer and a chat tab its unsent message; a terminal
    // and a browser pane live in main.
    const draft = draftOf(ws, tab);
    // The destination layout is built HERE, by the renderer that owns the tabs
    // module — main stays unable to tell a tab from a filename.
    const record = target === "new"
      ? {
          tabsByWs: { [ws]: openInto(emptyTabs, tab) } as unknown as Record<string, unknown>,
          ui: { "hv:active-ws": ws, "hv:sidebar-collapsed": "1" },
        }
      : undefined;
    const ok = await window.hv.moveTab({ tab, ws, draft, record, target, at }).catch(() => false);
    if (ok) detachTab(ws, tab);
  };

  /** The record a window should open with when it is to hold exactly this tab. */
  const recordFor = (ws: string, tab: TabId): Record<string, unknown> => ({
    tabsByWs: { [ws]: openInto(emptyTabs, tab) } as unknown as Record<string, unknown>,
    ui: { "hv:active-ws": ws, "hv:sidebar-collapsed": "1" },
  });

  const draftOf = (ws: string, tab: TabId): string | undefined => {
    if (isChatTab(tab)) return carryDraft(sessionOf(tab));
    return isTermTab(tab) || isBrowserTab(tab) ? undefined : draftsRef.current[bufferKey(ws, tab)];
  };

  /**
   * §7 round 23 — a drag ended. Main decides what that MEANT from the release
   * POINT, because it is the only side that knows where every window is:
   * another window → hand the tab over; no window → tear off a new one; its own
   * window → nothing.
   *
   * `dragstart` and `dragend` fire in the SOURCE window, so this path is
   * available whatever the target does — which is why the tear-off, whose
   * target is no window at all, has always worked.
   */
  const onTabDragEnd = (ws: string, tab: TabId, at: { x: number; y: number }): void => {
    void window.hv
      .dragRelease(at, recordFor(ws, tab))
      .then((moved) => { if (moved) detachTab(ws, tab); else window.hv.dragEnd(); })
      .catch(() => window.hv.dragEnd());
  };

  /**
   * §7 round 23 — a tab dropped on a strip or an empty pane. Moves it BETWEEN
   * PANES, and only for a tab this window already owns.
   *
   * A drag from another window DOES reach here — a comment three versions of
   * this feature carried claimed the opposite, and that error is what broke
   * cross-window drag. Chromium keeps the drag internal to the app, so both the
   * MIME type and its data cross windows intact. The foreign drop therefore ran
   * as if it were a local one: `moveTab` did nothing (the tab is not in this
   * window's panes) and then `dragEnd` told main to FORGET the drag — so the
   * source window's `dragend`, which arrives afterwards and is what actually
   * performs the move, found nothing in flight and dropped the gesture. The tab
   * bar lit up, the release did nothing, and no error was raised anywhere.
   *
   * So a tab that is not ours is left strictly alone: no `preventDefault`, no
   * `dragEnd`. The source window's release point completes it (see above).
   * `paneOf` returning -1 is the whole discriminator — main is not consulted,
   * because a window can answer "is this tab mine" by itself.
   */
  const onTabDropped = (e: React.DragEvent, slot: number, ws: string): void => {
    const id = e.dataTransfer.getData("application/x-hv-tabid");
    if (!id || paneOf(tabsByWs[ws] ?? emptyTabs, id) < 0) return;
    e.preventDefault();
    updateTabs(ws, (t) => moveTab(t, id, slot));
    // The drag is CONSUMED. Main forgets it, so the `dragend` that follows
    // cannot ALSO move the tab to another window or tear one off.
    window.hv.dragEnd();
  };

  const surface = (err: unknown): void => setError(ipcMessage(err));

  /**
   * §29: a worktree is a root, so "open it" is just the active root moving —
   * tabs, the drawer and the composer's New-session target all key off `wsId`
   * and follow with no further wiring.
   */
  const activateRoot = (rootPath: string): void => {
    setActiveWs(rootPath);
    setView("chat");
  };

  /**
   * §29: a worktree whose folder is gone cannot be opened, so its row sends you
   * to the PROJECT's Changes panel, where the clean-up lives. The sidebar
   * navigates and the panel acts — the same split as the branch line above.
   *
   * The drawer is set by key rather than through `setDrawerPanel`, which reads
   * the CURRENT `activeWs` from its closure and would open the drawer on the
   * workspace we are leaving.
   */
  /**
   * §29: the sidebar asks, the panel acts.
   *
   * Carried as the WORKSPACE PATH rather than a nonce, and consumed by the
   * panel, because the panel remounts whenever you come back to it (`key` is
   * the workspace) — a nonce would re-open the dialog on every return.
   */
  const [pendingNewWorktree, setPendingNewWorktree] = useState<string | null>(null);
  /**
   * §29: the project a root belongs to. The active root may BE a worktree, and
   * we do not nest them — so ⌘⇧T inside one makes a worktree of its PROJECT.
   */
  const projectOfRoot = (root: string): string =>
    Object.entries(worktrees).find(([, list]) => list.some((w) => w.path === root))?.[0] ?? root;
  const startNewWorktree = (ws: string): void => {
    setActiveWs(ws);
    setView("chat");
    setDrawerByWs((m) => ({ ...m, [ws]: "changes" }));
    setPendingNewWorktree(ws);
  };

  const cleanUpWorktrees = (parent: string): void => {
    setActiveWs(parent);
    setView("chat");
    setDrawerByWs((m) => ({ ...m, [parent]: "changes" }));
  };

  const addWorkspace = async (): Promise<void> => {
    const ws = await window.hv.addWorkspace();
    if (ws) setWorkspaces(await window.hv.listWorkspaces());
  };

  const newSession = async (workspaceId: string): Promise<string | null> => {
    try {
      const meta = await window.hv.createSession(workspaceId);
      setStatuses((p) => ({ ...p, [meta.id]: "running" }));
      setTranscripts((p) => ({ ...p, [meta.id]: [] }));
      setSelectedId(meta.id);
      setView("chat");
      // Round 11: a new session is a new tab, in the workspace it belongs to.
      setActiveWs(workspaceId);
      setTabsByWs((p) => ({ ...p, [workspaceId]: openChat(p[workspaceId] ?? emptyTabs, meta.id) }));
      setError(null);
      return meta.id;
    } catch (err) {
      surface(err);
      return null;
    }
  };

  const dismissOnboarding = (): void => {
    setOnboarding(false);
    seenOnboarding.current = true;
    void window.hv.setOnboardingSeen(true);
  };

  // §36 — the two ways out of the star nudge. Both close it; they differ only
  // in how long it stays closed. The ✕ shares `starLater`, because closing is
  // not a stronger signal than "Later", it is the same one with less clicking.
  const starClicked = (): void => {
    setStarNudge(false);
    // The long snooze is written only once the browser actually opened.
    // shell.openExternal REJECTS when the OS refuses (ChangesPanel's lesson —
    // swallowing that is what made the PR button read as "it did something and
    // then nothing happened"), and someone who never reached GitHub has not
    // had their chance: the 3-day stamp written at show then stands, and we
    // ask again rather than going quiet for a month over a failed launch.
    void window.hv
      .openExternal(STAR_URL)
      .then(() => {
        trackUi("star_nudge_answered", { action: "starred" }); // §39: only once the browser opened
        return window.hv.snoozeStarNudge(STAR_SNOOZE_DAYS.starred);
      })
      .catch(() => {});
  };

  const starLater = (): void => {
    trackUi("star_nudge_answered", { action: "later" }); // §39: the button and the ✕ alike (§36)
    setStarNudge(false); // the 3-day stamp landed at show
  };

  /** §22 kit: the beat opened. Writes the small-model preset, then loads what the kit lists. */
  const openKit = async (preset: "full" | "basics"): Promise<void> => {
    try {
      // Written ONCE, before anything else, so quitting mid-beat leaves the safe preset (§22).
      if (preset === "basics") await window.hv.builtinsSet(basicsPatch());
      // The real switches FIRST: a list call failing below must not leave the catch's
      // defaults in the draft, or Start would write them back over the user's settings.
      const b = await window.hv.builtinsGet();
      setKitSwitches({ plan: b.plan, askUser: b.askUser, terminal: b.terminal, browser: b.browser, web: b.web, memory: b.memory, schedules: b.schedules, document: b.document, images: b.images, subagents: b.subagents, workflows: b.workflows, skills: b.skills, coreOff: b.coreOff });
      const [sk, pt, shell] = await Promise.all([window.hv.skillsList(), window.hv.promptTemplatesList(), window.hv.agentShell()]);
      setKitItems({
        skills: sk.global.filter((s) => s.source === "bundled").map((s) => ({ id: s.id, name: s.name, tokens: s.estTokens.card, description: s.description })),
        prompts: pt.global.filter((p) => p.source === "bundled").map((p) => ({ id: p.id, name: p.name, tokens: 0, description: p.description })),
        agents: [], // filled from the hv.agents notify (the `agents` state) at the call site
        imagesAvailable,
        core: coreToolNames(shell.shell),
      });
      // AFTER the preset write: builtinsSet restarts the utility client, which would drop a pending /hv-agents.
      void window.hv.listAgents();
    } catch (err) {
      surface(err);
      // The kit beat has no ✕ — without a draft Start would never enable. Fall back to the preset it meant.
      setKitSwitches((p) => p ?? { ...DEFAULT_SWITCHES, ...(preset === "basics" ? basicsPatch() : {}) });
      setKitItems((p) => p ?? { skills: [], agents: [], prompts: [], imagesAvailable, core: coreToolNames(agentShell ?? "bash") });
    }
  };

  /**
   * The wizard's handover (§22 round 19). It closes by DOING the next thing:
   * creating the session it just set the user up for, with chips chosen from
   * what the folder actually holds.
   */
  const finishOnboarding = async (d: KitDraft): Promise<void> => {
    // One builtins write (each one restarts the utility client), then only the items the user unticked.
    // All awaited BEFORE newSession, or the first session spawns with the old switches.
    try {
      await window.hv.builtinsSet(d.switches);
      for (const id of d.skillsOff) await window.hv.skillsSetEnabled(id, false);
      for (const name of d.agentsOff) await window.hv.setAgentEnabled(name, false);
      for (const id of d.promptsOff) await window.hv.promptTemplatesSetEnabled(id, false);
    } catch (err) {
      surface(err); // the session still opens; Built-in tools shows what actually saved
    }
    // Never rejects past this point either: fsList is caught and newSession catches its own.
    const ws = workspaces[0];
    dismissOnboarding();
    if (!ws) return;
    const entries = await window.hv.fsList(ws, ".").catch(() => []);
    setChips(chipsFor(folderHasCode(entries)));
    const sid = await newSession(ws);
    // The two wow notices belong to THIS session only — a second session on day
    // one must not repeat them.
    if (sid) firstRunSession.current = sid;
  };

  /**
   * Load a session's history (and start/resume its Pi process), once.
   *
   * Extracted from selectSession because SELECTING a session and SHOWING one
   * are different events, and only the first used to hydrate. The layout
   * restore and the tab strip both set `selectedId` directly, so after a
   * restart a restored chat tab rendered the empty "Ready when you are." state
   * while its transcript sat on disk and the cost pill happily showed what the
   * conversation had already cost. Hydration now hangs off "is this chat on
   * screen", which every one of those paths routes through.
   *
   * Idempotent twice over: the status guard covers the settled cases, and the
   * ref guard covers the unsettled one — an effect can fire again before
   * setStatuses has committed, and two concurrent openSession calls for one
   * session would race two Pi spawns.
   */
  const hydrateSession = async (id: string): Promise<void> => {
    if (statuses[id] === "running" || statuses[id] === "waking") return;
    if (hydrating.current.has(id)) return;
    hydrating.current.add(id);
    try {
      await hydrateSessionInner(id);
    } finally {
      hydrating.current.delete(id);
    }
  };

  const selectSession = async (id: string): Promise<void> => {
    setSelectedId(id);
    setView("chat");
    // The sidebar orders by last use, and going to a session IS use. On the
    // GESTURE, never on the load: `hydrateSession` below also runs for the
    // chats already on screen at boot, and bumping there would re-stamp the
    // restored layout at every launch. It also returns early for a session
    // that is already live, so a genuine re-focus would never have reached it.
    window.hv.touchSession(id);
    // Round 11: opening a session ADDS a tab (or focuses the one it already has)
    // rather than replacing whatever chat was on screen.
    const ws = sessions.find((x) => x.id === id)?.workspaceId;
    if (ws) {
      setActiveWs(ws);
      setTabsByWs((p) => ({ ...p, [ws]: openChat(p[ws] ?? emptyTabs, id) }));
    }
    await hydrateSession(id);
  };
  // §35: kept fresh for the one-shot subscription effect above, which is
  // registered before selectSession exists and must not re-run.
  openSessionRef.current = selectSession;

  /**
   * Hydrate whatever chats are ON SCREEN.
   *
   * This is the seam that fixes "restarted the app and my sessions are empty".
   * Three different paths put a chat on screen — the layout restore at boot,
   * clicking a tab in the strip, and switching workspace — and all three set
   * `selectedId` without loading anything; only the sidebar's selectSession
   * ever called openSession. Rather than patch each caller (and miss the
   * fourth), hydration is a consequence of visibility.
   *
   * `visibleChats` and not `allChats` on purpose: the active tab of each pane,
   * so a restored layout costs one Pi process per visible pane instead of one
   * per restored tab. Off-screen tabs hydrate when they are brought forward.
   */
  const visibleKey = activeWs ? visibleChats(tabsByWs[activeWs] ?? emptyTabs).sort().join(",") : "";
  useEffect(() => {
    if (!layoutLoaded || !visibleKey) return;
    for (const sid of visibleKey.split(",")) {
      if (sid) void hydrateSession(sid);
    }
    // hydrateSession is re-created every render and is idempotent; keying on
    // the visible-session list is what makes this fire exactly when the set
    // of on-screen chats changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutLoaded, visibleKey]);

  const hydrateSessionInner = async (id: string): Promise<void> => {
    // Show a loader while the Pi process starts / the session file loads — for
    // ANY not-yet-running open, not only hibernated resumes (round-4 follow-up:
    // a fresh open showed a static empty state with no loader).
    setStatuses((p) => ({ ...p, [id]: "waking" }));
    try {
      const { meta, messages, compaction, plan } = await window.hv.openSession(id);
      setStatuses((p) => ({ ...p, [id]: "running" }));
      // §23: seed the active-plan pill. This is the path that survives a
      // renderer reload — there is no session_start replay then, and main's
      // planState outlives the renderer.
      if (plan) {
        setActivePlan((p) => ({
          ...p,
          [id]: { sessionId: id, workspaceId: meta.workspaceId, path: plan.path, status: plan.status, done: plan.done, total: plan.total },
        }));
      }
      if (messages) {
        // Rebuilt from Pi's session file — only adopt when we hold nothing newer.
        // Reconstructs tool cards too (intent + result persist in the session
        // file); reconstructed cards are "done" and render collapsed by default.
        // Stable ids (like appendItem) keep rewind (#11) + React keys working.
        const items: TranscriptItem[] = toTranscriptItems(
          messages,
          { sessionId: id, workspaceId: meta.workspaceId },
          () => idCounter.current++,
        );
        // §17 round 28: a fork or duplicate marks where its own history starts. Everything
        // above is the original's, so a sub-agent card there cannot inspect its children
        // (they belong to the original session) — `preFork` is set here, after restoreMap,
        // which keeps only the fields it names.
        if (meta.forkedFrom) {
          const at = forkMarkerIndex(items.map((x) => ({ ts: "ts" in x ? x.ts : undefined })), Date.parse(meta.forkedFrom.at));
          for (let k = 0; k < at; k++) {
            const x = items[k];
            if (x.kind === "tool") items[k] = { ...x, card: { ...x.card, preFork: true } };
          }
          items.splice(at, 0, { kind: "forkMarker", fromId: meta.forkedFrom.sessionId, id: idCounter.current++ });
        }
        // §14 round 6: the skills chip's "used" marks came only from live hv.skill
        // notifies, so a REOPENED session reported "0 used" while its own restored
        // transcript listed use_skill cards. The session file is the source of
        // truth — seed from it (raw-read fallbacks stay unmarked; they're a
        // heuristic and card as a plain `read`).
        const restoredUsed = messages.flatMap((m) =>
          m.kind === "tool" && m.toolName === "use_skill"
            ? [(m.args as { name?: string } | undefined)?.name].filter((n): n is string => !!n)
            : [],
        );
        if (restoredUsed.length > 0) {
          setSkillsUsed((p) => ({ ...p, [id]: [...new Set([...(p[id] ?? []), ...restoredUsed])] }));
        }
        const restoredPlanPaths = new Set(messages.flatMap((m) => (m.kind === "plan" ? [m.planPath] : [])));
        setTranscripts((p) => {
          const existing = p[id] ?? [];
          // Adopt the file-rebuilt transcript only when we don't already hold a
          // LIVE conversation. A PlanCard/notice that raced in from the
          // session_start hv.plan notify does NOT count as conversation — else
          // reopening a plan session would keep only the plan card and drop the
          // restored messages.
          const hasConversation = existing.some(
            (it) => it.kind === "user" || it.kind === "assistant" || it.kind === "tool",
          );
          if (hasConversation) return p;
          // Keep any plan cards that raced in but AREN'T already positioned in the
          // rebuilt history (dedupe by path) — avoids a duplicate bottom card.
          const extraPlans = existing.filter((it) => it.kind === "plan" && !restoredPlanPaths.has(it.card.path));
          // §9 round 9: a compacted session's rebuilt history is only the slice
          // Pi still holds — cap it with the boundary bubble so the gap is
          // visible instead of silent. `get_messages` gave us the in-context
          // half; the rest is loadable from the file on demand.
          const head: TranscriptItem[] = compaction
            ? [{ kind: "boundary", compactions: compaction.count, reason: compaction.reason, loaded: false, id: idCounter.current++ }]
            : [];
          const merged = [...head, ...items, ...extraPlans];
          // Rebuild the tool index so any late tool_execution_end still matches.
          toolIndex.current[id] = indexTools(merged);
          return { ...p, [id]: merged };
        });
      }
      setError(null);
    } catch (err) {
      setStatuses((p) => {
        if (p[id] !== "waking") return p;
        const next = { ...p };
        delete next[id];
        return next;
      });
      surface(err);
    }
  };

  /**
   * Round 11: `sid` is a PARAMETER, not `selectedId`. Every chat tab is mounted, so
   * in a split two composers can be visible at once — and typing into one while
   * another is "selected" sent the prompt to the wrong session. A handler shared by
   * N instances must never resolve which session from a global.
   */
  const send = async (
    sid: string,
    msg: string,
    behavior?: "followUp",
    attachments?: ImageAttachment[],
    mentions?: string[],
    /** §31: the attached documents — paths go to main, name/format draw the chip. */
    documents?: DocumentAttachment[],
    /** §39: the composer's counts and flags, tracked only once main accepted the prompt. */
    usage?: UsageParams,
  ): Promise<void> => {
    // §22: the suggestion chips have done their job the moment anything is
    // sent — they never come back, in this session or any other.
    if (chips) setChips(null);
    // W2.1: attached images ride the RPC `images` param (ImageContent[]).
    const images = attachments?.length ? buildImages(attachments) : undefined;
    // §31: main takes paths and converts; the bubble takes name + format, because
    // on the live path the blocks it would otherwise parse do not exist yet.
    const documentPaths = documents?.length ? documents.map((d) => d.path) : undefined;
    const documentChips = documents?.length ? documents.map((d) => ({ path: d.path, format: d.format })) : undefined;
    // F3: @file mention warnings (skipped binaries, over-cap dirs) surface as notices.
    const noteWarnings = (w: string[]): void => w.forEach((text) => appendItem(sid, { kind: "notice", text }));
    // Round 11: the files open in THIS session's workspace, paths only. Main
    // decides whether to send them (global setting) and whether the set changed.
    const ws = sessions.find((x) => x.id === sid)?.workspaceId;
    const openFiles = ws ? allFiles(tabsByWs[ws] ?? emptyTabs) : undefined;
    // B2: while the agent runs, a bare prompt errors — Enter/send steers
    // (V2.A: the Queue button is gone; the followUp behavior plumbing stays).
    // The message shows as a chip (queue_update) and only joins the
    // transcript when Pi delivers it.
    if (busy[sid]) {
      // Round 27: if Pi starts it as a turn instead, main's hv:session-prompted draws the bubble.
      try {
        const { warnings } = await window.hv.promptSession(sid, msg, behavior ?? "steer", images, mentions, openFiles, documentPaths);
        noteWarnings(warnings);
        if (usage) trackUi("prompt_sent", usage);
      } catch (err) {
        refused(sid, msg, err);
      }
      return;
    }
    const sendId = ++sendSeq.current;
    // Round 15: stamp when it was sent. This is also what starts the turn
    // clock — turnStart below is read at agent_end to fill the duration.
    appendItem(sid, { kind: "user", text: msg, ts: Date.now(), images: attachments?.map(attachmentUrl), documents: documentChips, sendId });
    turnStart.current[sid] = Date.now();
    streaming.current[sid] = false;
    // A fresh prompt ends any abort window: this turn's text belongs to a new
    // bubble, never merged into the one the user stopped.
    delete aborted.current[sid];
    // §7 round 25: the wait counter starts at this send, not at the last turn's final event
    // (a hibernated session can take seconds to emit its first one).
    activityRef.current[sid] = { eventAt: Date.now(), streamAt: 0 };
    setActivity((p) => ({ ...p, [sid]: activityRef.current[sid] }));
    setBusy((p) => ({ ...p, [sid]: true }));
    try {
      const { warnings, disposition } = await window.hv.promptSession(sid, msg, undefined, images, mentions, openFiles, documentPaths);
      // Round 27: Pi says what it did. Queued (a turn the composer hadn't heard of) → the chip and
      // the delivery draw it; handled (a command) → no run, so the dots stop.
      const o = sendOutcome(false, { disposition });
      if (o.removeBubble) removeSent(sid, sendId);
      if (o.idle) setBusy((p) => ({ ...p, [sid]: false }));
      noteWarnings(warnings);
      if (usage) trackUi("prompt_sent", usage);
    } catch (err) {
      setBusy((p) => ({ ...p, [sid]: false }));
      refused(sid, msg, err, sendId);
    }
  };

  /** §7 round 27: Take back — every queued message returns to the box; a delivered one stays a bubble. */
  const takeBackQueue = async (sid: string): Promise<void> => {
    // A second click mid-flight would reset `held` and drop a message Pi delivered meanwhile.
    if (clearing.current[sid]?.inFlight) return;
    clearing.current[sid] = { inFlight: true, held: [], owed: clearing.current[sid]?.owed ?? [] };
    try {
      const r = await window.hv.clearQueue(sid);
      const cleared = [...r.steering, ...r.followUp];
      const prev = clearing.current[sid];
      const t = takeCleared(prev.held, cleared);
      clearing.current[sid] = { inFlight: false, held: [], owed: [...prev.owed, ...t.owed] };
      for (const text of t.delivered) appendItem(sid, { kind: "user", text, ts: Date.now() });
      if (cleared.length) {
        setComposerInsert((prev) => ({ sid, text: cleared.map(stripInjectedBlocks).join("\n\n"), nonce: (prev?.nonce ?? 0) + 1 }));
      }
    } catch (err) {
      const held = clearing.current[sid]?.held ?? [];
      clearing.current[sid] = { inFlight: false, held: [], owed: [] };
      for (const text of held) appendItem(sid, { kind: "user", text, ts: Date.now() }); // Pi cleared nothing we know of
      surface(err);
    }
  };

  /** Round 27: Pi (or main) refused the message — say why and give the words back. */
  const refused = (sid: string, msg: string, err: unknown, sendId?: number): void => {
    if (sendId !== undefined) removeSent(sid, sendId);
    appendItem(sid, { kind: "notice", text: ipcMessage(err) });
    setComposerInsert((prev) => ({ sid, text: stripInjectedBlocks(msg), nonce: (prev?.nonce ?? 0) + 1 }));
  };

  // B2: "restart & resend" for a crashed session — restart the agent, then
  // resend the last user message (if any).
  //
  // §16 follow-up: the same button also serves a TRANSIENT PROVIDER ERROR (429,
  // 5xx, 529, network), where the session is perfectly alive. Restarting there
  // would be wrong, not just wasteful: a respawn resets that session's
  // in-memory permission grants and dangerous mode to safe defaults. So the
  // restart is conditional on the session actually being crashed.
  /** Same rule as `send`: the session is a parameter, never `selectedId`. */
  const retryCrash = async (sid: string): Promise<void> => {
    const lastUser = [...(transcripts[sid] ?? [])].reverse().find((it) => it.kind === "user");
    if (statuses[sid] === "crashed") {
      setStatuses((p) => {
        const next = { ...p };
        delete next[sid];
        return next;
      });
      await selectSession(sid);
    }
    if (lastUser && lastUser.kind === "user") await send(sid, lastUser.text);
  };

  // Selecting a session surfaces ITS oldest pending prompt (B4 routing).
  const uiReq = headFor(uiQueue, selectedId);
  const respondPermission = (choice: PermissionChoice): void => {
    if (uiReq?.kind !== "permission") return;
    const sid = uiReq.req.sessionId;
    const tool = uiReq.info.tool;
    // Round 3 #13: persistent grants aren't understood by the bridge — respond
    // with a plain "Allow" for this call and write a tool-layer allow rule at the
    // chosen scope (workspace path, or global). The rules reload covers future calls.
    let bridgeChoice: "Allow" | "Allow for session" | "Allow for this run" | "Deny" = "Deny";
    // §10 (Phase 4): a sub-agent's answer never becomes a rule — it covers that run at most.
    if (!uiReq.info.child && (choice === "Allow for workspace" || choice === "Always allow")) {
      const ws = choice === "Allow for workspace" ? (sessions.find((s) => s.id === sid)?.workspaceId ?? null) : null;
      // Round 29: a shell prompt saves its command patterns, never the shell itself.
      void window.hv.addPermissionRule(ws, tool, uiReq.info.commandGrant ?? undefined);
      bridgeChoice = "Allow";
    } else if (choice !== "Allow for workspace" && choice !== "Always allow") {
      bridgeChoice = choice;
    }
    window.hv.respondPermission(uiReq.req.id, bridgeChoice);
    // A child's call is not a card in the parent's transcript, so it gets no denied card and
    // no pending approval there — its own run card and the audit log carry the outcome.
    if (sid && !uiReq.info.child) {
      if (bridgeChoice === "Deny") {
        // A denied call never reaches tool_execution_start — show the outcome as its own card.
        appendItem(sid, {
          kind: "tool",
          card: {
            toolCallId: `denied-${uiReq.req.id}`,
            toolName: uiReq.info.tool,
            args: uiReq.info.summary,
            status: "denied",
          },
        });
      } else {
        const choiceMark = bridgeChoice as "Allow" | "Allow for session";
        // The card for this call is already on screen (tool_execution_start precedes the gate): mark it.
        // Only when none is waiting does the choice wait for a card that arrives later.
        if (stampApproval(transcripts[sid] ?? [], uiReq.info.tool, choiceMark)) {
          setTranscripts((p) => {
            const stamped = stampApproval(p[sid] ?? [], uiReq.info.tool, choiceMark);
            return stamped ? { ...p, [sid]: stamped } : p;
          });
        } else {
          pendingApproval.current[sid] = { tool: uiReq.info.tool, choice: choiceMark };
        }
      }
    }
    // Pop the answered prompt (not necessarily the global head — B4 queues are per-session).
    setUiQueue((q) => q.filter((e) => e.req.id !== uiReq.req.id));
  };

  // V2.B: answer/dismiss an ask_user question. Submit echoes the choices into
  // the transcript as a user-style item so the conversation reads coherently;
  // Dismiss maps to {cancelled:true} → the bridge tells the model to proceed.
  const respondAskUser = (answers: AskAnswer[] | null): void => {
    if (uiReq?.kind !== "askUser") return;
    window.hv.respondInput(uiReq.req.id, answers ? JSON.stringify(answers) : null);
    const sid = uiReq.req.sessionId;
    if (sid && answers) appendItem(sid, { kind: "user", text: answersSummary(answers), ts: Date.now(), synthetic: true });
    setUiQueue((q) => q.filter((e) => e.req.id !== uiReq.req.id));
  };

  // #11 rewind: truncate the transcript at (and after) a user message and best-
  // effort drop the matching tail from Pi's context. The composer repopulation is
  // done in ChatView (which owns the input). Chat-only — files are NOT reverted.
  const rewindTo = (it: TranscriptItem, scope: RewindScope): void => {
    if (it.id == null) return;
    // ids are globally unique (one monotonic counter), so locate the owning
    // session by the item's id rather than trusting selectedId — robust even if
    // the session changed while the confirm dialog was open.
    const sid =
      (selectedId && (transcripts[selectedId] ?? []).some((x) => x.id === it.id) && selectedId) ||
      Object.keys(transcripts).find((k) => transcripts[k].some((x) => x.id === it.id));
    if (!sid) return;
    const items = transcripts[sid] ?? [];
    const idx = items.findIndex((x) => x.id === it.id);
    if (idx < 0) return;
    const tail = items.slice(idx);
    const msgCount = tail.filter((x) => x.kind === "user" || x.kind === "assistant").length;
    const toolIds = new Set(tailToolCallIds(items, idx));
    const { truncateChat, restoreFiles } = rewindActions(scope);
    trackUi("context_changed", { action: "rewound", rewindMode: scope }); // §39

    // Files first: the restore reads the CURRENT transcript's tool ids, and it
    // must not depend on whether the chat half ran.
    if (restoreFiles) {
      void window.hv.rewindRestore(sid, [...toolIds]).then((res) => {
        if (!res) {
          appendItem(sid, { kind: "notice", text: "No snapshot for that message — no files were changed." });
          return;
        }
        const parts = [`${res.restored.length} restored`, `${res.deleted.length} removed`];
        if (res.stale.length) parts.push(`${res.stale.length} left alone (changed since)`);
        appendItem(sid, { kind: "notice", text: `Files rewound — ${parts.join(", ")}.` });
      });
    }
    if (!truncateChat) return;

    setTranscripts((p) => ({ ...p, [sid]: (p[sid] ?? []).slice(0, idx) }));
    pendingRewind.current[sid] = { msgCount, toolIds };
    void window.hv.contextSnapshot(sid);
  };

  // §17 round 28: open a just-made fork or duplicate of `fromSid`. It inherits the original's
  // workspace, so its tab is opened HERE, as newSession does: selectSession looks the id up
  // in `sessions`, which this render's closure may not have received yet, and would add no tab.
  const openCopyOf = async (fromSid: string, newSid: string): Promise<void> => {
    const ws = sessions.find((s) => s.id === fromSid)?.workspaceId;
    if (ws) {
      setActiveWs(ws);
      setTabsByWs((p) => ({ ...p, [ws]: openChat(p[ws] ?? emptyTabs, newSid) }));
    }
    await openSessionRef.current?.(newSid);
  };

  // §17 round 28: Duplicate (tab menu) — the whole conversation, as a new session in a new
  // tab. Offered only while idle (canDuplicate); main refuses mid-turn too.
  const duplicateSession = async (sid: string): Promise<void> => {
    try {
      const r = await window.hv.duplicateSession(sid);
      await openCopyOf(sid, r.sessionId);
    } catch (err) {
      appendItem(sid, { kind: "notice", text: ipcMessage(err) });
    }
  };

  // §17 round 28: the "Forked from" marker names the original's CURRENT title, or none when it is gone.
  /** §17 round 30: Open ‹title› on a session-tool card — an id or 8-char prefix, by CURRENT title. */
  const sessionLink = (ref: string): { title: string; onOpen: () => void } | null => {
    const r = ref.toLowerCase();
    const hits = sessions.filter((x) => x.id.toLowerCase() === r || (r.length >= 8 && x.id.toLowerCase().startsWith(r)));
    const t = hits.length === 1 ? hits[0] : undefined;
    return t ? { title: t.title, onOpen: () => void selectSession(t.id) } : null;
  };

  const forkOriginOf = (sid: string): ForkOrigin | undefined => {
    const me = sessions.find((x) => x.id === sid);
    // §17 round 30: a started session's marker opens the session that started it.
    const from = me?.forkedFrom?.sessionId ?? me?.startedBy;
    if (!from) return undefined;
    const orig = sessions.find((x) => x.id === from);
    return { title: orig?.title ?? null, onOpen: orig ? () => void selectSession(from) : undefined };
  };

  // §17 round 28: Fork from a message — a NEW session holding everything before `it`,
  // opened with `it` back in its composer. The original's conversation is never
  // touched; with "both" its workspace files roll back after the fork exists (they are shared).
  const forkFrom = async (it: TranscriptItem, scope: RewindScope): Promise<void> => {
    if (it.id == null || it.kind !== "user" || it.piTs == null) return;
    // Same owner lookup as rewindTo: ids are globally unique.
    const sid =
      (selectedId && (transcripts[selectedId] ?? []).some((x) => x.id === it.id) && selectedId) ||
      Object.keys(transcripts).find((k) => transcripts[k].some((x) => x.id === it.id));
    if (!sid) return;
    const items = transcripts[sid] ?? [];
    const idx = items.findIndex((x) => x.id === it.id);
    if (idx < 0) return;
    try {
      const r = await window.hv.forkSession(sid, it.piTs);
      await openCopyOf(sid, r.sessionId);
      // §31: the documents ride along, as Rewind re-attaches them, or edit-and-resend drops them.
      const docs = parseDocumentChips(it.text).map((d) => d.path);
      setComposerInsert((prev) => ({ sid: r.sessionId, text: stripInjectedBlocks(it.text), docs, nonce: (prev?.nonce ?? 0) + 1 }));
      // The fork exists now, so a failed restore can no longer cost the user the fork. A running
      // turn may be writing those files right now — never roll them back under it. ChatView
      // already hides "both" while busy; this is the backstop.
      if (scope === "both" && !busy[sid]) {
        let res: Awaited<ReturnType<typeof window.hv.rewindRestore>> = null;
        try {
          res = await window.hv.rewindRestore(sid, tailToolCallIds(items, idx));
        } catch {
          /* falls through to the no-files-changed notice */
        }
        if (!res) {
          appendItem(sid, { kind: "notice", text: "No snapshot for that message — no files were changed." });
        } else {
          const parts = [`${res.restored.length} restored`, `${res.deleted.length} removed`];
          if (res.stale.length) parts.push(`${res.stale.length} left alone (changed since)`);
          appendItem(sid, { kind: "notice", text: `Files rewound — ${parts.join(", ")}.` });
        }
      }
    } catch (err) {
      appendItem(sid, { kind: "notice", text: ipcMessage(err) });
    }
  };

  // §20 round 17 — the one nav callback GoTo rides, via NavContext.
  //
  // MUST stay above the keyState early return: a hook after it is called on
  // some renders and not others, and React counts. It reads keyState directly
  // rather than `needsSetup`, which is declared below the guard.
  //
  // Mirrors ⌘, (openSettings): a settings page renders on activeView alone, but
  // arriving with the sidebar's Settings group collapsed means landing
  // somewhere with no visible sign of where you are. And a workspace
  // destination must be selected BEFORE the view, or it renders the previously
  // selected workspace under the right title.
  const navigate = useCallback((t: NavTarget) => {
    if (keyState !== "present") return;
    if (t.workspace) setWsSettings(t.workspace);
    // §35: Schedules is a top-level row, not a Settings page — expanding that
    // group on the way there would point at the wrong place.
    if (t.view !== "chat" && t.view !== "schedules") setSettingsOpen(true);
    revealGroup(t.view);
    setView(t.view);
  }, [keyState, revealGroup]);
  // §35: same reason as openSessionRef — the subscription effect needs to
  // navigate when the agent proposes a schedule, and it runs once.
  navigateRef.current = navigate;

  /**
   * §4.1 — "Repeat this on a schedule…".
   *
   * The prompt comes from the transcript already in memory, so this costs no
   * IPC and no model call. It is the creation path we expect people to use: do
   * the task by hand once, like it, make it recurring.
   */
  /**
   * §35: is this session a clamped read-only run?
   *
   * DERIVED from the session's own schedule, not only from the bridge's
   * `hv.readonly` notify — that notify fires at session_start, so a renderer
   * reload lost the pill while the run was still clamped. The schedule is the
   * same thing the spawn reads to set the clamp, so the two cannot disagree;
   * the notify stays as the live signal for the moment before the schedules
   * list has been fetched.
   */
  const isReadonlyRun = (sid: string): boolean => {
    if (readonlyRuns[sid]) return true;
    const scheduleId = sessions.find((s) => s.id === sid)?.scheduleId;
    return !!scheduleId && schedules.find((x) => x.id === scheduleId)?.mode === "readonly";
  };

  /**
   * §17 round 24 — export this session as HTML.
   *
   * The outcome lands as a transcript NOTICE in that session's own pane rather
   * than as a new toast mechanism: the export is per-session, the notice pill
   * is already bounded (§7 round 16) and its `title` carries the full path or
   * the full error without widening it. A cancel says NOTHING — dismissing a
   * save dialog is not a failure and does not want a receipt.
   */
  const exportSessionHtml = (sid: string): void => {
    void window.hv.exportSessionHtml(sid).then((r) => {
      if (r.ok) {
        // `basename`, never `split("/")` — the save dialog hands back a native
        // path, so on Windows a slash-only split never splits and the pill would
        // read the whole `C:\Users\…\foo.html`. PRD §4's Windows round found
        // fifteen sites doing this; `tests/mod-key-copy.test.ts` scans for a
        // sixteenth, and this was it.
        appendItem(sid, { kind: "notice", text: `Exported to ${tabBasename(r.path)}`, title: r.path });
        return;
      }
      if (r.canceled) return;
      const why = r.error ?? "The export did not finish.";
      appendItem(sid, { kind: "notice", text: why.split("\n")[0], title: why });
    });
  };

  const repeatOnSchedule = (sid: string): void => {
    const meta = sessionsRef.current.find((s) => s.id === sid);
    const first = (transcripts[sid] ?? []).find((i) => i.kind === "user" && !!i.text);
    setSchedulePrefill({
      workspaceId: meta?.workspaceId,
      prompt: first && "text" in first ? first.text : "",
      title: meta?.titleSource === "fallback" ? "" : meta?.title,
    });
    navigate({ view: "schedules" });
  };

  /**
   * §36 — arm the star nudge, ten minutes into an eligible app run.
   *
   * A one-shot timer rather than an effect keyed on app state: the only input
   * is wall time, so there is no beat to hook the way §34's pulse hooks the
   * turn counter. Quitting before the ten minutes are up simply means this run
   * did not ask.
   *
   * Like every other hook here it MUST sit above the `keyState === "loading"`
   * early return further down — a hook after a conditional return changes the
   * hook count between renders and React tears the whole app down to a white
   * window.
   */
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      // Re-read rather than trusting a value fetched at boot: a second window
      // opened inside the same ten minutes must see the first one's stamp and
      // stay quiet, instead of both of them asking.
      void window.hv.getStarNudge().then((until) => {
        if (!alive || !starDue(until, Date.now())) return;
        setStarNudge(true);
        // Stamped at SHOW, the same rule as §34's `pulseAskedAt`: quitting with
        // the card up must not re-ask on the next launch. A star click
        // overwrites this with the longer snooze.
        void window.hv.snoozeStarNudge(STAR_SNOOZE_DAYS.later);
      });
    }, STAR_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  /**
   * §34 — may this session be asked how it is going?
   *
   * MUST sit above the `keyState === "loading"` early return below. A hook
   * placed after a conditional return changes the hook COUNT between renders,
   * and React tears the whole app down: "Rendered more hooks than during the
   * previous render", a white window and nothing else. That is what happened
   * the first time this shipped, and only the GUI pass could see it — no test
   * in this suite renders App.
   *
   * An EFFECT rather than a line inside the `agent_end` handler: that handler is
   * registered once and would read every input through a stale closure, needing
   * a ref per gate. `turns` bumping is the same beat, one render later, and it
   * carries the fresh state with it.
   *
   * It re-derives the focused session rather than using `focusedChatSessionId`,
   * which is computed below the return — only the focused pane may raise a
   * pulse, and that is also where its clock starts: a session sitting in a
   * background pane is not accruing a sitting.
   */
  useEffect(() => {
    if (!(feedbackInfo.available && !!privacy?.on.sessionPulse)) return;
    const ws = activeWs ?? sessions.find((x) => x.id === selectedId)?.workspaceId ?? null;
    const tabs = (ws ? tabsByWs[ws] : undefined) ?? emptyTabs;
    const tab = activeTabOf(tabs);
    const sid = tab ? sessionOf(tab) : null;
    if (!sid || pulseShow[sid]) return;
    const timing = feedbackInfo.fastPulse ? PULSE_TIMING.fast : PULSE_TIMING.normal;
    const clock = (pulseClock.current[sid] ??= { openedAt: Date.now(), offsetMs: drawOffset(timing, Math.random) });
    const meta = sessions.find((x) => x.id === sid);
    const show = pulseDecision(
      {
        asked: !!meta?.pulseAskedAt,
        openedAt: clock.openedAt,
        offsetMs: clock.offsetMs,
        now: Date.now(),
        turns: turns[sid] ?? 0,
        busy: !!busy[sid],
        promptOpen: (pendingBySession[sid] ?? 0) > 0,
        // The crash banner. The red-zone one is ChatView's own state, and it
        // re-checks that at render — the pulse yields to both.
        bannerShowing: statuses[sid] === "crashed",
        focused: true,
        available: feedbackInfo.available && !!privacy?.on.sessionPulse,
      },
      timing,
    );
    if (show) setPulseShow((p) => ({ ...p, [sid]: true }));
  }, [activeWs, selectedId, tabsByWs, turns, busy, statuses, pendingBySession, sessions, feedbackInfo, privacy, pulseShow]);

  /**
   * Animations round (2026-09-10) — the right drawer's exit.
   *
   * It is a conditional render, so React removes it before any transition can
   * run; `usePresence` keeps it mounted for the 120 ms exit and `lastDrawer`
   * remembers WHICH panel it was showing, because by then the state that says
   * so is already null.
   *
   * Both MUST sit above the `keyState === "loading"` early return, for exactly
   * the reason §34's effect above records: a hook after a conditional return
   * changes the hook COUNT between renders and React tears the whole app down.
   * Presence is driven by `drawerPanel` alone because `wsId` is not resolved
   * until after that return — the render itself still requires a workspace, so
   * a drawer never appears without one.
   */
  const drawerShow = usePresence(!!drawerPanel, DUR.fast);
  const lastDrawer = useRef<{ panel: DrawerPanel; ws: string } | null>(null);

  // B3: the two app-level banners, same treatment and for the same reason —
  // each takes a strip off the top, so appearing and vanishing shoves the whole
  // conversation. Both hooks live up here for the rule the block above records.
  const errorBanner = usePresence(!!error, DUR.fast);
  // §37: a crash report left the machine without anyone clicking Send, so the
  // app says so. Once per window load and NOT persisted — this is a notice
  // about something that just happened, not a setting (§20 Principle 10).
  const [crashNotice, setCrashNotice] = useState(false);
  const crashBanner = usePresence(crashNotice, DUR.fast);
  // Both halves are load-bearing and they fail in opposite directions. The
  // live event covers a crash while you are looking at the app; the `lastSent`
  // read covers the far more likely case — the app crashed, queued the report,
  // and sent it on the next launch, which is a window you were never shown.
  useEffect(() => {
    void window.hv.crashInfo().then((i) => { if (i.lastSent) setCrashNotice(true); });
    return window.hv.onCrashSent(() => setCrashNotice(true));
  }, []);
  // §39: every visit, whatever path set the view — the sidebar, ⌘, / ⌘/, a
  // GoTo link or navigate(). `activeView`'s expression, inlined for the same
  // reason as the banner below: a hook cannot sit under the early return.
  const screenNow: View = keyState === "missing" && !onboarding ? "models" : view;
  useEffect(() => { screenView(screenNow); }, [screenNow]);
  // `activeView`'s own expression, inlined: that const is computed below the
  // early return and a hook cannot wait for it. Spelling it out rather than
  // approximating with `view` keeps the banner off the forced Models page.
  const dangerBanner = usePresence(
    (keyState === "missing" && !onboarding ? "models" : view) === "chat" &&
      !!selectedId &&
      !!dangerous[selectedId],
    DUR.fast,
  );

  if (keyState === "loading") {
    return <div className="h-full flex items-center justify-center text-ink-soft">…</div>;
  }

  const needsSetup = keyState === "missing";
  // §22 round 19: on first run the WIZARD is the setup surface, so the redirect
  // stands down — leaving it on would put the same three doors behind the scrim
  // the wizard is already showing, and dismissing would land on a page that was
  // already there. Dismissing re-arms it, which is what keeps `I'll set up
  // myself` with no model landing on Models.
  const activeView: View = needsSetup && !onboarding ? "models" : view;
  const selected = sessions.find((s) => s.id === selectedId) ?? null;

  // ── W2.2/WS6: current workspace's tab state + dirty flags for the strip ──
  /**
   * The workspace whose layout the center area is showing.
   *
   * Round 11 bugfix: this used to be `selected?.workspaceId`, i.e. a projection
   * of the SELECTED SESSION. Chat tabs became closable in this round, which made
   * "tabs exist but no session is selected" reachable for the first time — and
   * with wsId null every `{wsId && …}` block stopped rendering, so closing a chat
   * tab blanked the whole center area while every tab, file and unsaved buffer
   * was still there, invisible. The layout belongs to a workspace, not to a
   * selection, so it tracks the workspace directly and only falls back to the
   * selected session's (first paint, before anything has been opened).
   */
  const wsId = activeWs ?? selected?.workspaceId ?? null;
  const wsTabs = (wsId ? tabsByWs[wsId] : undefined) ?? emptyTabs;
  /**
   * §34: the session in the FOCUSED slot of this window's grid, or null when the
   * focused tab is not a chat. It decides two things: which session's model a
   * feedback report names, and which pane may raise the pulse — a pulse in a
   * pane the user is not looking at is an interruption from nowhere.
   */
  const focusedChatSessionId = ((): string | null => {
    const tab = activeTabOf(wsTabs);
    return tab ? sessionOf(tab) : null;
  })();

  // F6: refresh the global-shortcut closure with the current render's state.
  shortcutRef.current = (e: KeyboardEvent): void => {
    // Round 8: dispatch off the registry, so a rebind on the shortcuts page is
    // the only place a key is decided. ⌘S / ⌘F are absent on purpose — the
    // editor and the chat own those, each reading the same binding.
    const b = eventToBinding(e);
    if (!b) return;
    const is = (id: ShortcutId): boolean => bindings[id] === b;
    if (is("toggleSidebar")) { e.preventDefault(); setSidebarCollapsed((c) => !c); return; }
    if (is("toggleFileDrawer")) { e.preventDefault(); toggleDrawer("files"); return; }
    if (is("toggleChangesPanel")) { e.preventDefault(); if (gitAvailable) toggleDrawer("changes"); return; }
    if (is("newSession")) {
      e.preventDefault();
      const ws = wsId ?? workspaces[0];
      if (ws) void newSession(ws);
      return;
    }
    if (is("newTerminal")) {
      e.preventDefault();
      const ws = wsId ?? workspaces[0];
      if (ws) void newTerminal(ws);
      return;
    }
    // §28: ⌘B. Same shape as ⌘T — the workspace falls back to the first one so
    // the key works before anything is focused.
    if (is("newBrowser")) {
      e.preventDefault();
      const ws = wsId ?? workspaces[0];
      if (ws) void newBrowser(ws);
      return;
    }
    if (is("newWorktree")) {
      e.preventDefault();
      // Same `wsId ?? workspaces[0]` fallback as newTerminal/newBrowser above,
      // so the key works before anything has been focused.
      const root = wsId ?? workspaces[0];
      if (root) startNewWorktree(projectOfRoot(root));
      return;
    }
    if (is("findSession")) {
      e.preventDefault();
      // A shortcut that silently does nothing is a bug: the 48px rail has no
      // filter to focus, so expand it first.
      if (sidebarCollapsed) setSidebarCollapsed(false);
      setSearchNonce((n) => n + 1);
      return;
    }
    // ⌘, and ⌘/ set the view directly rather than going through navigate(),
    // so they need the same group reveal or they land on an invisible row.
    if (is("openSettings")) { e.preventDefault(); if (!needsSetup) { setSettingsOpen(true); revealGroup("models"); setView("models"); } return; }
    if (is("openShortcuts")) { e.preventDefault(); if (!needsSetup) { setSettingsOpen(true); revealGroup("shortcuts"); setView("shortcuts"); } return; }
    if (is("closeTab")) {
      // Round 15: ⌘W closes the focused pane's active tab, WHATEVER it is —
      // session, terminal or browser. Window close is ⌘⇧W.
      //
      // This reverses round 12's chat exemption, which existed because closing
      // a session's last tab now ends its process and "should not sit under a
      // reflex keystroke". The guard moves rather than disappearing: it is the
      // STATE that decides, not the input device. closeChatTab already asks
      // before killing a working session and already runs §26's stop/keep
      // question for live terminals — so routing ⌘W through it means the
      // keystroke and the tab's own × cannot diverge, which is what the
      // exemption was really protecting against.
      if (!wsId) return;
      const close = (slot: number, tab: TabId): void => {
        if (isChatTab(tab)) void closeChatTab(wsId, slot, tab);
        else if (isTermTab(tab)) void closeTerminalTab(wsId, slot, tab);
        else if (isBrowserTab(tab)) closeBrowserTab(wsId, slot, tab);
        else closeFileTab(wsId, slot, tab);
      };
      const focusedActive = wsTabs.panes[wsTabs.focused]?.active;
      if (focusedActive) {
        e.preventDefault();
        close(wsTabs.focused, focusedActive);
        return;
      }
      // The focused pane is empty — fall back to the first pane that has a tab.
      const i = liveSlots(wsTabs).find((s) => wsTabs.panes[s]?.active);
      if (i != null) { e.preventDefault(); close(i, wsTabs.panes[i]!.active!); }
    }
  };
  // Round 11: every session with an open chat tab in THIS workspace. Each gets a
  // mounted ChatView; only the one placed in a pane is visible.
  const chatSessions = wsId ? allChats(wsTabs) : [];
  // Every session with a chat tab in ANY workspace — the sidebar spans them all.
  const openSessionIds = new Set(Object.values(tabsByWs).flatMap(allChats));
  const dirtyForWs: Record<string, boolean> = {};
  if (wsId) for (const f of allFiles(wsTabs)) dirtyForWs[f] = !!dirtyMap[bufferKey(wsId, f)];
  // Every open file across ALL workspaces stays mounted (hidden) so unsaved
  // buffers survive session/workspace/view switches.
  const openFileEntries = Object.entries(tabsByWs).flatMap(([w, t]) => allFiles(t).map((f) => [w, f] as const));
  /**
   * §26: every terminal with a tab in THIS workspace gets a mounted emulator.
   *
   * Scoped to the active workspace, unlike openFileEntries above: a file tab
   * stays mounted across workspaces to protect an unsaved BUFFER, and a
   * terminal has no such thing — its buffer lives in main's headless mirror,
   * so an off-workspace terminal can be unmounted and repainted on return.
   */
  const terminalIds = wsId ? allTerminals(wsTabs) : [];
  const browserIds = wsId ? allBrowsers(wsTabs) : [];
  // WS6 / round 11: which pane's content cell a tab occupies when it's that
  // pane's active tab. Content is mounted flat and placed via CSS grid-area
  // (NEVER reparented — see the invariant in tabs.ts).
  const AREAS = ["contentA", "contentB", "contentC", "contentD"] as const;
  const areaFor = (tab: TabId): string | null => {
    const p = liveSlots(wsTabs).find((s) => wsTabs.panes[s]!.active === tab);
    return p != null ? AREAS[p] : null;
  };
  /**
   * A content cell draws only its LEFT edge. The horizontal rule is owned by the
   * tab strip directly above it (TabStrip has its own border-b), so adding
   * border-t here doubled that line to 4px.
   */
  const paneDivider = (area?: string | null): string => {
    const slot = ["contentA", "contentB", "contentC", "contentD"].indexOf(area ?? "");
    if (slot < 0) return "";
    return paneEdges(wsTabs, slot).left ? "border-l-2 border-line" : "";
  };
  // v5.1: a persistent `toolbar` area is pinned top-right (strip row only);
  // content spans under it. The file tree is a separate absolute overlay (below),
  // so opening it never shrinks the panes. Content stays mounted-flat (WS6).
  const DRAWER = drawerPanel && !!wsId ? drawerPanel : null;
  // Animations round: what the drawer renders while it is LEAVING. The stale
  // value is only reused for the workspace it belonged to — switching
  // workspaces must not flash the previous one's Changes panel on the way out.
  if (DRAWER && wsId) lastDrawer.current = { panel: DRAWER, ws: wsId };
  const shownDrawer =
    DRAWER && wsId
      ? { panel: DRAWER, ws: wsId }
      : wsId && lastDrawer.current?.ws === wsId
        ? lastDrawer.current
        : null;
  const gridStyle = buildGridStyle(wsTabs);

  return (
    <NavContext.Provider value={navigate}>
    <OpenDocsContext.Provider value={openDocs}>
      {/* §35: one dialog for every missed schedule, not one per schedule. Its
          rows come from the LIST rather than from the push that opened it, so
          answering one makes it leave and the last answer closes the dialog. */}
      {missedOpen && (
        <MissedRunsDialog missed={schedules.filter((s) => s.missed)} onClose={() => setMissedOpen(false)} />
      )}
    <div className="h-full flex">
      {/* Docs in the app: the guide has a left column of its own, so it takes the whole window.
          `contents` keeps this wrapper out of the flex row; `hidden` keeps the sidebar MOUNTED, so its
          open groups, scroll and dialogs are still there after "← Back". */}
      <div className={activeView === "guide" ? "hidden" : "contents"}>
      <Sidebar
        workspaces={workspaces}
        activeWs={wsId}
        sessions={sessions}
        statuses={statuses}
        busy={busy}
        pending={pendingBySession}
        planning={Object.fromEntries(Object.entries(planMode).map(([sid, p]) => [sid, p.enabled]))}
        selectedId={selectedId}
        openSessionIds={openSessionIds}
        view={activeView}
        onNavigate={(v) => !needsSetup && setView(v)}
        feedbackAvailable={feedbackInfo.available && !!privacy?.on.feedback}
        onFeedback={() => setFeedbackOpen(true)}
        onAddWorkspace={addWorkspace}
        onWorkspaceSettings={(ws) => { setWsSettings(ws); setView("workspace"); }}
        gitInfo={gitInfo}
        worktrees={worktrees}
        onActivateRoot={activateRoot}
        onCleanUp={cleanUpWorktrees}
        onNewWorktree={startNewWorktree}
        newSessionKey={formatBinding(bindings.newSession)}
        newWorktreeKey={formatBinding(bindings.newWorktree)}
        findSessionKey={formatBinding(bindings.findSession)}
        sidebarKey={formatBinding(bindings.toggleSidebar)}
        onBranchMenu={(ws) => {
          // The branch menu lives in the panel, where switching also gets the
          // three-choice dialog for a dirty tree — one implementation, not two.
          //
          // Keyed, not `setDrawerPanel`: that helper reads the CURRENT `activeWs`
          // from its closure, so clicking the branch line of a workspace you are
          // NOT on moved the active root and opened the drawer on the one you
          // just left — the panel simply did not appear. Same fix as
          // `cleanUpWorktrees` below, which routes here for a stale worktree.
          setActiveWs(ws);
          setView("chat");
          setDrawerByWs((m) => ({ ...m, [ws]: "changes" }));
        }}
        onNewSession={newSession}
        onSelectSession={selectSession}
        onRenameSession={(id, title) => window.hv.renameSession(id, title)}
        onPinSession={(id, pinned) => void window.hv.pinSession(id, pinned).catch(surface)}
        onArchiveSession={(id, archived) => window.hv.archiveSession(id, archived)}
        onDeleteSession={async (id) => {
          // §26: the terminals this session started outlive it unless the user
          // says otherwise — asked BEFORE anything is torn down, so cancelling
          // leaves the session exactly as it was.
          const decision = await askAboutTerminals(id);
          if (decision === null) return;
          // V2.C2: deleting the selected session falls back to no-selection.
          if (selectedId === id) setSelectedId(null);
          // Round 11: the tab must follow a DELETION (closing a tab leaves the
          // session alive, but a deleted session has to lose its tab, or the
          // strip keeps one for a session that no longer exists).
          setTabsByWs((p) => {
            const ws = sessions.find((x) => x.id === id)?.workspaceId;
            const t = ws ? p[ws] : undefined;
            if (!ws || !t) return p;
            return { ...p, [ws]: closeSessionTabs(t, id) };
          });
          // §23: drop its plan too — activePlan feeds watchTargets, so a stale
          // entry would keep the workspace watched for a session that is gone.
          setActivePlan((p) => {
            if (!(id in p)) return p;
            const next = { ...p };
            delete next[id];
            return next;
          });
          // "keep" needs no work: an agent terminal already IS an ordinary
          // workspace terminal, so main just releases the claim. Its tab, if
          // the user wants one, is Open-as-tab from the card.
          await window.hv.deleteSession(id, decision ?? undefined); // sessions-changed broadcast refreshes the list
          dropDraft(id);
          setAgentTerms((p) => {
            if (!(id in p)) return p;
            const { [id]: _gone, ...rest } = p;
            return rest;
          });
        }}
        settingsOpen={settingsOpen}
        onToggleSettingsOpen={() => setSettingsOpen((o) => !o)}
        searchNonce={searchNonce}
        scheduleSubtitle={scheduleSubtitle(schedules, new Date())}
        openGroups={openGroups}
        onToggleGroup={(g) =>
          setOpenGroups((p) => {
            const next = new Set(p);
            if (next.has(g)) next.delete(g);
            else next.add(g);
            return next;
          })
        }
        railCollapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
      />
      </div>
      <main className="flex-1 min-w-0 flex flex-col">
        {errorBanner.mounted && (
          <Banner tone="attention" leaving={errorBanner.leaving} onDismiss={() => setError(null)}>
            <span className="flex-1">{error}</span>
          </Banner>
        )}
        {crashBanner.mounted && (
          <Banner tone="info" leaving={crashBanner.leaving} onDismiss={() => setCrashNotice(false)}>
            <span className="flex-1">A crash report was sent to HappyVibe.</span>
            <button
              type="button"
              className="underline font-bold cursor-pointer"
              onClick={() => { setCrashNotice(false); navigate({ view: "privacy" }); }}
            >
              What was sent
            </button>
            <button
              type="button"
              className="underline font-bold cursor-pointer"
              onClick={() => { setCrashNotice(false); void window.hv.setCrashReports(false); }}
            >
              Turn off
            </button>
          </Banner>
        )}
        {/* B4: permanent dangerous-mode warning with one-click off. */}
        {dangerBanner.mounted && (
          <Banner tone="danger" leaving={dangerBanner.leaving}>
            <span className="flex-1">
              Dangerous mode is ON for this session — every tool call runs without asking.
            </span>
            <button
              type="button"
              // The session id is re-checked here rather than narrowed by the
              // render guard: `usePresence` keeps this banner mounted for its
              // 120 ms exit, and by then the selection may already be gone.
              onClick={() => {
                if (selectedId) void window.hv.promptSession(selectedId, "/hv-dangerous off");
              }}
              className="text-xs font-bold rounded-lg border-2 border-berry px-2.5 py-1 hover:bg-berry hover:text-paper cursor-pointer"
            >
              Turn off
            </button>
          </Banner>
        )}
        {/* Animations round (2026-09-10) — A6: a settings page fades up on
            arrival. ONE wrapper keyed on the view, so `@starting-style` fires
            on every switch; it reproduces the flex-child contract these pages
            already rely on (`flex-1 min-h-0 flex flex-col`, each page being
            `flex-1 overflow-y-auto` inside it). It renders only off the chat
            view — an empty `flex-1` sibling would eat the chat area.

            There is deliberately no EXIT: leaving is instant, which is the
            snappy choice for navigation. And deliberately no View Transition:
            its snapshot freezes the scope, so a streaming transcript would go
            stale behind the switch. */}
        {activeView !== "chat" && (
          <div
            key={activeView}
            className="flex-1 min-h-0 flex flex-col motion-safe:transition-[opacity,translate] motion-safe:duration-[210ms] motion-safe:ease-hv-out motion-safe:starting:opacity-0 motion-safe:starting:translate-y-1"
          >
          {activeView === "models" && (
            <ModelsView
              firstRun={needsSetup}
              onSaving={() => setView("models")}
              onSaved={() => {
                setKeyState("present");
                setView("chat");
              }}
            />
          )}
          {activeView === "permissions" && <PermissionsView />}
          {activeView === "workspace" && wsSettings && (
            <WorkspaceSettingsView
              workspace={wsSettings}
              onNewSkillSession={async () => {
                const sid = await openSessionForSkillCreator(wsSettings);
                // The creator's prompt is fired by SkillsSection; echo it so the
                // transcript shows what was sent (hv:prompt-session emits none).
                if (sid) appendItem(sid, { kind: "user", text: "/skill:skill-creator", ts: Date.now() });
                return sid;
              }}
              onRemoved={async () => {
                // Round 11: the workspace is gone — refresh the list, drop its tabs,
                // and leave a page that now describes nothing.
                setWorkspaces(await window.hv.listWorkspaces());
                setSessions(await window.hv.listSessions());
                setTabsByWs((p) => { const n = { ...p }; delete n[wsSettings]; return n; });
                setActiveWs((w) => (w === wsSettings ? null : w));
                setWsSettings(null);
                setView("chat");
              }}
            />
          )}
          {activeView === "sysprompt" && <SystemPromptView sessionId={selectedId} />}
          {activeView === "onBehalf" && <OnBehalfView />}
          {activeView === "stats" && <DashboardView workspaces={workspaces} />}
          {activeView === "audit" && <AuditView sessions={sessions} workspaces={workspaces} />}
          {activeView === "changelog" && <ChangelogView />}
          {activeView === "privacy" && <PrivacyView />}
          {activeView === "memory" && <MemoryView workspaceId={selected?.workspaceId ?? null} />}
          {activeView === "guide" && (
            <GuideView url={guide.url} nonce={guide.nonce} onClose={() => navigate({ view: "chat" })} />
          )}
          {activeView === "schedules" && (
            <SchedulesView
              schedules={schedules}
              workspaces={workspaces}
              models={scheduleModels}
              prefill={schedulePrefill}
              drawerRequest={scheduleDrawerReq}
              onPrefillUsed={() => setSchedulePrefill(null)}
              onDrawerRequestUsed={() => setScheduleDrawerReq(null)}
              onOpenSession={(id) => void selectSession(id)}
              onDecideMissed={() => setMissedOpen(true)}
            />
          )}
          {activeView === "skills" && (
            <SkillsView
              sessionId={selectedId}
              workspaceId={selected?.workspaceId ?? null}
              onNewSkillSession={async () => {
                const sid = await openSessionForSkillCreator();
                if (sid) appendItem(sid, { kind: "user", text: "/skill:skill-creator", ts: Date.now() });
                return sid;
              }}
            />
          )}
          {activeView === "promptTemplates" && (
            <PromptTemplatesView sessionId={selectedId} workspaceId={selected?.workspaceId ?? null} />
          )}
          {activeView === "plugins" && <PluginsView />}
          {activeView === "mcp" && <McpView />}
          {activeView === "appearance" && <AppearanceView />}
          {activeView === "shortcuts" && <ShortcutsView bindings={bindings} onChange={setBindings} />}
          {activeView === "terminal" && <TerminalView settings={termSettings} onChange={setTermSettings} />}
          {/* §27: settings are global, so the page needs no props. */}
          {activeView === "voice" && <VoiceView settings={voiceSettings} onChange={setVoiceSettings} />}
          {activeView === "agents" && <AgentsView agents={agents} sessionId={selectedId} />}
          {activeView === "tools" && (
            <AllToolsView tools={tools} sessionId={selectedId} workspaceId={selected?.workspaceId ?? null} />
          )}
          {activeView === "builtinTools" && <BuiltinToolsView onPlanBuiltinChange={setPlanBuiltinOn} />}
          <DocsLink view={activeView} onOpen={openDocs} />
          </div>
        )}
        {/* W2.2: the chat area stays MOUNTED (hidden) on other views so open
            editor buffers and chat state survive a Settings detour. Center is
            tabbed: chat tab + file tabs; the docked file tree sits to the
            right IN FLOW (ContextPanel is a fixed overlay above it, z-40). */}
        {/* Animations round: the chat fades up when you come BACK to it, which
            is a `display` flip rather than a mount — hence `transition-discrete`
            with `display` in the list, so the browser holds the swap to 100%
            and the fade is actually visible. Going away stays instant. */}
        <div
          className={`flex-1 min-h-0 ${activeView === "chat" ? "flex" : "hidden"} motion-safe:transition-[opacity,display] motion-safe:transition-discrete motion-safe:duration-[210ms] motion-safe:ease-hv-out motion-safe:starting:opacity-0`}
        >
          <div
            // B5 (Animations round, 2026-09-10): the grid eases between RATIOS.
            //
            // Measured, and narrower than the proposal claimed: splitting and
            // unsplitting change the number of TRACKS (`959px` → `479.5px
            // 479.5px`), and CSS cannot interpolate one track into two — those
            // two gestures land in a single frame and no transition can change
            // that. What this does cover is a ratio change at a fixed track
            // count, which eases correctly (measured 451/507 → 287/671).
            //
            // `data-dragging` kills it while a divider is held: the drag writes
            // a new percentage on every mousemove, and easing on top of that
            // makes the divider lag the pointer. It is set on THIS element by
            // the drag handler, which already holds it as `parentElement`, so
            // no state is plumbed through two components to say a mouse is
            // down. A new pane's CONTENT still enters — the tab pops in (B6)
            // and its transcript items rise (A7).
            className="flex-1 min-w-0 min-h-0 grid relative motion-safe:transition-[grid-template-columns,grid-template-rows] motion-safe:duration-270 motion-safe:ease-hv-out motion-safe:data-[dragging]:transition-none"
            style={gridStyle}
            onDragOver={(e) => e.dataTransfer.types.includes("application/x-hv-relpath") && e.preventDefault()}
            onDrop={(e) => {
              const rel = e.dataTransfer.getData("application/x-hv-relpath");
              if (rel && wsId) { e.preventDefault(); openFileTab(wsId, rel); }
            }}
          >
            {wsId && liveSlots(wsTabs).map((slot) => {
              const pane = wsTabs.panes[slot]!;
              const STRIPS = ["stripA", "stripB", "stripC", "stripD"] as const;
              // A pane can be in column 2 AND row 2 (slot 3 always is), so both
              // edges come from one rule — the old one returned only one and the
              // primary divider stopped halfway down.
              const e = paneEdges(wsTabs, slot);
              const edge = `${e.left ? "border-l-2 border-line" : ""} ${e.top ? "border-t-2 border-line" : ""}`;
              return (
                <div
                  key={slot}
                  style={{ gridArea: STRIPS[slot] }}
                  className={`min-w-0 h-11 ${edge} ${slot === wsTabs.focused ? "bg-paper-deep/30" : ""}`}
                  onMouseDown={() => updateTabs(wsId, (t) => focusPane(t, slot))}
                >
                  <TabStrip
                    pane={pane}
                    paneIndex={slot}
                    sessionTitleFor={(sid) => sessions.find((x) => x.id === sid)?.title ?? "Session"}
                    terminalTitleFor={(tid) => terminals[tid]?.title ?? "Terminal"}
                    browserTitleFor={(bid) => {
                      const info = browsers[bid];
                      if (info?.title) return info.title;
                      try {
                        return info?.url ? new URL(info.url).hostname : "Browser";
                      } catch {
                        return "Browser";
                      }
                    }}
                    terminalExited={(tid) => terminals[tid]?.running === false}
                    dirty={dirtyForWs}
                    busyFor={(sid) => !!busy[sid]}
                    onSelect={(tab) => {
                      updateTabs(wsId, (t) => activateTab(t, slot, tab));
                      // Round 11: focusing a chat tab IS selecting that session —
                      // the sidebar highlight, shortcuts and stats follow it.
                      const sid = sessionOf(tab);
                      if (sid) { setSelectedId(sid); setView("chat"); window.hv.touchSession(sid); }
                    }}
                    onClose={(tab) => {
                      // Four tab kinds, four lifecycles: a chat keeps its
                      // session running, a file may hold unsaved edits, a
                      // terminal DIES with its tab (§26) — so it confirms — and
                      // a browser pane is destroyed with no confirm (§28:
                      // nothing is running and nothing is unsaved).
                      if (isChatTab(tab)) void closeChatTab(wsId, slot, tab);
                      else if (isTermTab(tab)) void closeTerminalTab(wsId, slot, tab);
                      else if (isBrowserTab(tab)) closeBrowserTab(wsId, slot, tab);
                      else closeFileTab(wsId, slot, tab);
                    }}
                    onRepeatOnSchedule={repeatOnSchedule}
                    onExportHtml={exportSessionHtml}
                    onDuplicate={(sid) => void duplicateSession(sid)}
                    canDuplicate={(sid) => !busy[sid]}
                    isPinned={(sid) => !!sessions.find((x) => x.id === sid)?.pinnedAt}
                    onPin={(sid, pinned) => void window.hv.pinSession(sid, pinned).catch(surface)}
                    onRename={(tab, title) => {
                      // §7 round 12: a chat tab renames the SESSION — the
                      // sidebar row changes with it, because it is the
                      // session's name and not a per-tab alias.
                      const sid = sessionOf(tab);
                      if (sid) {
                        void window.hv
                          .renameSession(sid, title)
                          .then(() => window.hv.listSessions())
                          .then(setSessions)
                          .catch(surface);
                        return;
                      }
                      const tid = terminalOf(tab);
                      if (tid) void window.hv.termRename(tid, title).catch(surface);
                    }}
                    onTabDrop={(e, to) => onTabDropped(e, to, wsId)}
                    onMoveToWindow={(tab, target) => void moveTabToWindow(wsId, tab, target)}
                    otherWindows={allWindows.filter((w) => w.id !== window.hv.boot.windowId)}
                    // Every kind can move since stage 3 re-parents a pane's
                    // WebContentsView onto whichever window reports its bounds.
                    canMoveToWindow={() => true}
                    onDragBegin={(tab) => window.hv.dragBegin({ tab, ws: wsId, draft: draftOf(wsId, tab) })}
                    onDragEnd={(tab, at) => onTabDragEnd(wsId, tab, at)}
                    onNewSession={() => void newSession(wsId)}
                    newSessionKey={formatBinding(bindings.newSession)}
                    onNewTerminal={() => {
                      // Focus first, so the terminal lands in the pane whose
                      // `+` was clicked rather than in whatever was focused.
                      updateTabs(wsId, (t) => focusPane(t, slot));
                      void newTerminal(wsId);
                    }}
                    newTerminalKey={formatBinding(bindings.newTerminal)}
                    onNewBrowser={() => {
                      updateTabs(wsId, (t) => focusPane(t, slot));
                      void newBrowser(wsId);
                    }}
                    newBrowserKey={formatBinding(bindings.newBrowser)}
                    onOpenFilePanel={() => setDrawerPanel("files")}
                    splitOptions={splitOptions(wsTabs, slot)}
                    onSplit={(dir) => updateTabs(wsId, (t) => splitAt(t, slot, dir))}
                    onClosePane={
                      liveSlots(wsTabs).length > 1
                        ? () => updateTabs(wsId, (t) => closePane(t, slot))
                        : undefined
                    }
                    // §7 round 13: the Files/Changes cluster is layout-wide, so
                    // it renders in exactly ONE strip — the top-right one. In
                    // normal flow, so there is no toolbar track for content to
                    // span under and no overlay for a browser pane to cover.
                    trailing={
                      slot === topRightSlot(wsTabs) ? (
                        <RightRail
                          open={DRAWER}
                          onToggle={toggleDrawer}
                          gitAvailable={gitAvailable}
                          branch={gitStatus?.status?.branch?.branch ?? null}
                          changeCount={gitSummary.files}
                          changeTint={badgeTint(gitSummary.changedLines)}
                          filesKey={formatBinding(bindings.toggleFileDrawer)}
                          changesKey={formatBinding(bindings.toggleChangesPanel)}
                        />
                      ) : undefined
                    }
                  />
                </div>
              );
            })}
            {/* §26: one mounted emulator per open terminal, a FLAT grid child
                exactly like ChatView and FileTab. Nesting it inside a pane
                would remount it on every drag between panes — which for a
                terminal does not merely lose a buffer, it detaches the PTY
                listener and throws the whole thing away. */}
            {termSettings &&
              terminalIds.map((tid) => {
                const area = areaFor(termTab(tid));
                return (
                  <TerminalTab
                    key={tid}
                    terminalId={tid}
                    settings={termSettings}
                    gridArea={area ?? undefined}
                    hidden={area === null}
                    searchKey={bindings.search}
                    closeKey={bindings.closeTab}
                    dividerClass={paneDivider(area)}
                  />
                );
              })}
            {/* §28: one mounted BrowserTab per open pane, a FLAT grid child like
                every other tab. It renders only the CHROME — main composites the
                real page over the placeholder inside it — so the mount-once rule
                matters for a second reason here: a remount would re-measure from
                zero and flash the page across the window. */}
            {browserIds.map((bid) => {
              const area = areaFor(browserTab(bid));
              return (
                <BrowserTab
                  key={bid}
                  browserId={bid}
                  info={browsers[bid]}
                  gridArea={area ?? undefined}
                  hidden={area === null || activeView !== "chat"}
                  dividerClass={paneDivider(area)}
                  // Where this pane meets another: the view insets itself so the
                  // divider's drag strip is never underneath a composited page.
                  edges={paneNeighbours(wsTabs, paneOf(wsTabs, browserTab(bid)))}
                  // §7 round 13: make ROOM for the drawer instead of vanishing
                  // under it. A WebContentsView cannot be painted over, but it
                  // can be made smaller — and the drawer is a stable rectangle
                  // on the right edge, unlike the transient menus that still
                  // (correctly) hide it.
                  drawerWidth={DRAWER ? drawerWidth : 0}
                  onPicked={(payload) => {
                    // §28: the OWNER of the pane first — the session that opened
                    // or adopted it is the agent actually driving this page — and
                    // the selected chat only as a fallback, which is all a ⌘B pane
                    // can have. Returning false (nowhere to put it) is what stops
                    // the comment being silently dropped: the popup says so and
                    // stays open, holding what was typed.
                    const owner = browserOwners[bid];
                    const target = owner && sessions.some((x) => x.id === owner) ? owner : selectedId;
                    if (!target) return false;
                    setPageRefs((p) => ({ ...p, [target]: [...(p[target] ?? []), payload] }));
                    // A chip filed into a composer nobody can see is the same as
                    // losing it, so bring that chat forward — ALWAYS, not only
                    // when it differs from the selected one. A session can be
                    // selected with no tab open (selecting it in the sidebar
                    // opens one; other routes do not), and then the comment
                    // lands somewhere real but invisible. openChat is
                    // addOrFocus, so this is a no-op when the tab is already up.
                    setSelectedId(target);
                    if (wsId) setTabsByWs((p) => ({ ...p, [wsId]: openChat(p[wsId] ?? emptyTabs, target) }));
                    return true;
                  }}
                />
              );
            })}
            {/* v5.1: persistent top-right toolbar — split + file-panel controls,
                always visible regardless of split state. */}
            {/* Round 11: draggable dividers. Absolutely positioned over the grid
                lines rather than grid children, so they cost no track and cannot
                perturb the areas the mount-once placement depends on. */}
            {wsId && wsTabs.split && (
              <PaneDividers
                tabs={wsTabs}
                onResize={(which, ratio) => updateTabs(wsId, (t) => setSize(t, which, ratio))}
              />
            )}
            {/* An empty pane still needs to say what to do with it. */}
            {wsId && liveSlots(wsTabs).filter((slot) => wsTabs.panes[slot]!.active === null).map((slot) => {
              const CONTENTS = ["contentA", "contentB", "contentC", "contentD"] as const;
              return (
                <div
                  key={`empty-${slot}`}
                  style={{ gridArea: CONTENTS[slot] }}
                  className={`min-h-0 flex items-center justify-center text-sm text-ink-soft ${paneDivider(CONTENTS[slot])}`}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes("application/x-hv-tabid")) e.preventDefault();
                  }}
                  onDrop={(e) => onTabDropped(e, slot, wsId)}
                >
                  Open a file or drag a tab here.
                </div>
              );
            })}
            {/* Round 11 bugfix: with no workspace layout active (fresh launch,
                nothing opened yet) there are no strips and no ChatViews, so the
                centre was a blank void that read as a crash. Round 5 always
                mounted one ChatView and showed this welcome; keep that. */}
            {!wsId && (
              <div
                style={{ gridArea: "contentA" }}
                className={`min-h-0 min-w-0 flex-col ${activeView === "chat" ? "flex" : "hidden"}`}
              >
                <ChatWelcome onOpenFolder={addWorkspace} />
              </div>
            )}
            {/* Round 11: ONE ChatView per open chat tab, all mounted, so two
                sessions can stream at once and either can be watched. Placement
                is by grid-area like every other tab (mount-once invariant). */}
            {chatSessions.map((sid) => {
              const sess = sessions.find((x) => x.id === sid) ?? null;
              const area = areaFor(chatTab(sid));
              return (
              <Fragment key={sid}>
            <div
              style={{ gridArea: area ?? undefined }}
              // Round 11: a click ANYWHERE in the pane focuses it — not just on its
              // tab strip. Two composers can be visible at once, so "the pane I am
              // typing in" has to be the focused one or every global read (stats,
              // cost, the sidebar highlight) describes a different session.
              onMouseDown={() => {
                const slot = paneOf(wsTabs, chatTab(sid));
                if (wsId && slot >= 0) updateTabs(wsId, (t) => focusPane(t, slot));
                if (selectedId !== sid) setSelectedId(sid);
              }}
              // §7 round 21: `relative` positions the pane-scoped session
              // dialogs, which are `absolute inset-0` within it. Without it an
              // absolute dialog resolves against some ancestor and lands
              // somewhere else entirely.
              data-hv-pane-session={sid}
              ref={(el) => {
                if (el) paneHosts.current.set(sid, el);
                else paneHosts.current.delete(sid);
              }}
              className={`relative min-h-0 min-w-0 flex-col ${paneDivider(area)} ${activeView === "chat" && area ? "flex" : "hidden"}`}
            >
              <ChatView
            // Same expression as the wrapper's flex/hidden above — the recording
            // indicator docks into the pane when it can be seen, and falls back
            // to a body portal when it cannot (a display:none ancestor collapses
            // even a fixed child to 0x0).
            visible={activeView === "chat" && !!area}
            workspace={sess?.workspaceId ?? null}
            sessionId={sid}
            sessionModel={sess?.model ?? null}
            sessionThinking={sess?.thinking ?? null}
            items={transcripts[sid] ?? []}
            streaming={streamText[sid] || undefined}
            toolDraft={toolDrafts[sid] ?? undefined}
            activity={activity[sid]}
            promptWaiting={(pendingBySession[sid] ?? 0) > 0}
            thinking={thinkingText[sid] || undefined}
            busy={busy[sid] || false}
            /* §34: `show` drops while the agent streams and comes back at idle;
               the component stays mounted, so `onAsked` still fires exactly once. */
            pulse={
              feedbackInfo.available && !!privacy?.on.sessionPulse
                ? {
                    // Mounting is sticky; `hidden` is what the stream toggles.
                    show: !!pulseShow[sid] && !pulseDone[sid],
                    hidden: !!busy[sid],
                    facts: () => ({
                      sittingMs: Date.now() - (pulseClock.current[sid]?.openedAt ?? Date.now()),
                      turns: turns[sid] ?? 0,
                      messages: (transcripts[sid] ?? []).length,
                      // The GAUGE's figure, null right after a compaction — never
                      // stats.tokens, which is cumulative since session start.
                      contextTokens: (sid === selectedId ? selStats : null)?.contextUsage?.tokens ?? null,
                      contextWindow: (sid === selectedId ? selStats : null)?.contextUsage?.contextWindow ?? null,
                      compactions: compactions[sid] ?? 0,
                    }),
                    onAsked: () => void window.hv.sessionPulseAsked(sid),
                    onDone: () => setPulseDone((p) => ({ ...p, [sid]: true })),
                    onOpenDialog: () => setFeedbackOpen(true),
                  }
                : null
            }
            waking={(statuses[sid] === "waking") || false}
            crashed={statuses[sid] === "crashed" ? (crashCodes[sid] ?? -1) : null}
            turns={turns[sid] || 0}
            queue={queues[sid] ?? emptyQueue}
            delegations={Object.values(delegations[sid] ?? {})}
            onStopRun={(runId) => void window.hv.subagentInterrupt(sid, runId)}
            agents={agents}
            // §26 part 2: title and running-state come from the shared
            // `terminals` map, which the push channel keeps live — so an exited
            // terminal leaves the card stack with no extra bookkeeping.
            terminalRuns={Object.entries(agentTerms[sid] ?? {}).flatMap(([id, meta]) => {
              const info = terminals[id];
              // A killed terminal loses its live entry immediately, so without
              // the `meta.leaving` arm the circle would still disappear in one
              // frame however the exit is animated — the live map, not the
              // delete, is what actually removes it.
              if (!info && !meta.leaving) return [];
              return [{
                terminalId: id,
                title: info?.title ?? meta.title ?? "",
                running: info?.running ?? false,
                intent: meta.intent,
                startedAt: meta.startedAt,
                toolCallId: meta.toolCallId,
                ...(meta.leaving ? { leaving: true as const } : {}),
              }];
            })}
            terminalSettings={termSettings}
            onStopTerminal={(id) => {
              // No confirmation: the human can always kill an agent terminal.
              void window.hv.termClose(id);
              dropAgentTerminal(sid, id);
            }}
            onOpenTerminalAsTab={(id) => {
              const ws = sess?.workspaceId;
              if (ws) openAgentTerminalAsTab(sid, ws, id);
            }}
            contextSnapshot={contextSnapshots[sid] ?? null}
            fallbackWindow={fallbackWindow}
            stats={sid === selectedId ? selStats : undefined}
            searchOpen={searchOpen && sid === selectedId}
            onSearchOpenChange={setSearchOpen}
            searchKey={bindings.search}
            contextOpen={contextOpen && sid === selectedId}
            onContextOpenChange={setContextOpen}
            costCalls={sid === selectedId ? selCalls?.calls : undefined}
            costTotal={sid === selectedId ? selCalls?.total : undefined}
            costOpen={costOpen && sid === selectedId}
            onCostOpenChange={setCostOpen}
            planEnabled={planMode[sid]?.enabled || false}
            readonlyRun={isReadonlyRun(sid)}
            onRepeatOnSchedule={() => repeatOnSchedule(sid)}
            sessionSkills={(skillsLoaded[sid] ?? []).map((s) => ({
              ...s,
              used: (skillsUsed[sid] ?? []).includes(s.name),
            }))}
            // Important 1 fix: the chip/exit-✕ only render when the global toggle
            // is on — otherwise clicking them would hit main's hv:plan-set bail
            // (a dead click) instead of simply not existing.
            onTogglePlan={planBuiltinOn ? (on) => {
              // main aborts any live turn before flipping plan mode (hv:plan-set);
              // mirror the Stop path and clear busy now so the composer unlocks
              // even if the aborted turn's agent_end never arrives.
              // planSet aborts a busy session in main (abortIfBusy), so this is an
              // abort window too — late deltas merge rather than split the bubble.
              aborted.current[sid] = true;
              void window.hv.planSet(sid, on).catch(() => {});
              commitStream(sid);
              setBusy((p) => ({ ...p, [sid]: false }));
            } : undefined}
            composerInsert={composerInsert?.sid === sid ? composerInsert : undefined}
            chips={firstRunSession.current === sid ? chips : null}
            onChip={(text) => setComposerInsert((prev) => ({ sid, text, nonce: (prev?.nonce ?? 0) + 1 }))}
            onOpenAgentsMd={() => setAgentsMd("AGENTS.md")}
            onSend={(msg, behavior, images, mentions, documents, usage) => void send(sid, msg, behavior, images, mentions, documents, usage)}
            onTakeBackQueue={() => void takeBackQueue(sid)}
            pageRefs={pageRefs[sid]}
            onDropPageRef={(i) =>
              setPageRefs((p) => ({ ...p, [sid]: (p[sid] ?? []).filter((_, j) => j !== i) }))
            }
            onClearPageRefs={() => setPageRefs((p) => ({ ...p, [sid]: [] }))}
            onRetry={() => void retryCrash(sid)}
            onOpenDoc={openDocs}
            onCompact={(trigger) =>
              void window.hv.compactSession(sid).then(() => trackUi("context_changed", { action: "compacted", trigger }))
            }
            onAbort={() => {
              // Mark BEFORE committing: the abort has a renderer→main→child round
              // trip to make, so deltas arriving in that window must merge into the
              // bubble commitStream is about to close, not open a second one.
              aborted.current[sid] = true;
              void window.hv.abortSession(sid);
              // Stop is an explicit end: clear busy now instead of waiting for an
              // agent_end that an abort may not emit (else the composer stays
              // stuck in steer-only mode). A late agent_end is idempotent here.
              commitStream(sid);
              setBusy((p) => ({ ...p, [sid]: false }));
            }}
            onRestart={async () => {
              setStatuses((p) => {
                const next = { ...p };
                delete next[sid];
                return next;
              });
              await selectSession(sid);
            }}
                onOpenFolder={addWorkspace}
                onOpenFile={openFileFromCard}
                onOpenMcp={() => setView("mcp")}
                onOpenVoice={() => setView("voice")}
                voiceSettings={voiceSettings}
                onRewind={rewindTo}
                onFork={(it, scope) => void forkFrom(it, scope)}
                onLoadEarlier={() => void loadEarlier(sid)}
                forkOrigin={forkOriginOf(sid)}
                sessionLink={sessionLink}
                // §17 round 30: rendered by the Transcript, so a session followed live gets it too.
                startedFrom={sessions.find((x) => x.id === sid)?.startedBy && !sessions.find((x) => x.id === sid)?.forkedFrom ? forkOriginOf(sid) : undefined}
                activePlan={activePlan[sid] ?? null}
              />
            </div>
              </Fragment>
              );
            })}
            {openFileEntries.map(([w, f]) => {
              const area = wsId === w ? areaFor(f) : null;
              return (
                <FileTab
                  key={bufferKey(w, f)}
                  workspace={w}
                  relPath={f}
                  active={activeView === "chat" && wsId === w && area !== null}
                  gridArea={area ?? undefined}
                  className={paneDivider(area)}
                  onSendToChat={
                    // The chat that receives it is the focused one; with no chat
                    // open there is nowhere to send, so the button is not offered.
                    selectedId
                      ? (text) => {
                          setComposerInsert((prev) => ({ sid: selectedId, text, block: true, nonce: (prev?.nonce ?? 0) + 1 }));
                          setView("chat");
                        }
                      : undefined
                  }
                  onDirtyChange={(d, text) => {
                    setDirtyFlag(bufferKey(w, f), d);
                    // §7 round 23: keep the unsaved text where a cross-window
                    // move can find it. A ref, so this costs no render.
                    if (d) draftsRef.current[bufferKey(w, f)] = text;
                    else delete draftsRef.current[bufferKey(w, f)];
                  }}
                  takeDraft={() => {
                    const k = bufferKey(w, f);
                    const d = arrivedDrafts.current[k];
                    delete arrivedDrafts.current[k];
                    return d;
                  }}
                  saveKey={bindings.save}
                  searchKey={bindings.search}
                />
              );
            })}
            {/* v5.1: file tree is a right-side OVERLAY drawer (top below the tab
                bar, h-11) — it overlays the content instead of a grid column, so
                opening it never shrinks the panes. Below the ContextPanel (z-40). */}
            {drawerShow.mounted && shownDrawer && (
              <div
                // §7 round 13: plain `bg-paper`, NOT the sidebar's pegboard.
                // Tried and reverted: the texture is the app's mark for its own
                // chrome — the sidebar, where you pick a workspace or open
                // settings. This drawer is the workspace's own contents, so it
                // belongs to the centre, and giving it the sidebar's surface
                // said the opposite.
                // §7 round 13: marked so BrowserTab can make ROOM for it
                // instead of hiding under it — see its `drawerWidth` prop.
                data-hv-drawer=""
                // Animations round: it enters from its OWN edge (12px, not off
                // screen) and leaves the same way, faster. It must never slide
                // ACROSS a browser pane — but it does not: the pane insets
                // itself by this rect, and this element is exempt from the
                // coverage check by `data-hv-drawer`.
                data-leaving={drawerShow.leaving || undefined}
                className="absolute top-11 right-0 bottom-0 z-30 border-l-2 border-line bg-paper shadow-sticker-lg flex flex-col motion-safe:transition-[opacity,translate] motion-safe:duration-270 motion-safe:ease-hv-out motion-safe:starting:opacity-0 motion-safe:starting:translate-x-3 motion-safe:data-[leaving]:opacity-0 motion-safe:data-[leaving]:translate-x-3 motion-safe:data-[leaving]:duration-180 motion-safe:data-[leaving]:ease-hv-in"
                style={{ width: drawerWidth }}
              >
                {/* §29: the drag strip. Absolutely placed on the drawer's own
                    left edge so it costs no layout and cannot shift the tabs. */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize the panel"
                  title="Drag to resize"
                  className="absolute left-0 top-0 bottom-0 w-2 -ml-1 cursor-col-resize z-10"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const startX = e.clientX;
                    const startW = drawerWidth;
                    const move = (ev: MouseEvent): void =>
                      setDrawerWidth(clampDrawer(startW + (startX - ev.clientX)));
                    const up = (): void => {
                      window.removeEventListener("mousemove", move);
                      window.removeEventListener("mouseup", up);
                    };
                    window.addEventListener("mousemove", move);
                    window.addEventListener("mouseup", up);
                  }}
                />
                {/* §7 round 13: ONE panel at a time. The rail is the switcher,
                    so the drawer carries no tab header of its own — which is
                    what gives Changes the whole width it needs. */}
                {/* Animations round: `key` on the SWAP, so switching Changes ↔
                    Files remounts and `starting:` fires — a crossfade, where a
                    plain replace was a hard cut. `contents` keeps the flex
                    layout of the row exactly as it was. */}
                <div
                  key={shownDrawer.panel}
                  className="min-h-0 flex-1 motion-safe:transition-opacity motion-safe:duration-180 motion-safe:ease-hv-out motion-safe:starting:opacity-0"
                >
                  {shownDrawer.panel === "changes" ? (
                    <ChangesPanel
                      key={shownDrawer.ws}
                      workspace={shownDrawer.ws}
                      onOpenFile={(rel) => openFileTab(shownDrawer.ws, rel)}
                      onWorktreeCreated={(p) => { activateRoot(p); void newSession(p); }}
                      onWorktreeRemoved={(parent) => activateRoot(parent)}
                      staleWorktrees={(worktrees[shownDrawer.ws] ?? []).filter((w) => w.prunable).length}
                      pendingNewWorktree={pendingNewWorktree}
                      onNewWorktreeConsumed={() => setPendingNewWorktree(null)}
                    />
                  ) : (
                    <FileTree
                      key={shownDrawer.ws}
                      workspace={shownDrawer.ws}
                      onOpenFile={(rel) => openFileTab(shownDrawer.ws, rel)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      {/* §7 round 21: over the pane that raised it. `paneHost` answers null
          whenever that pane is hidden (the user is on a settings page), and the
          modal then falls back to the viewport — a prompt that never times out
          must never be invisible. */}
      {uiReq?.kind === "permission" && (
        <PermissionModal req={uiReq.req} info={uiReq.info} onChoice={respondPermission} workspaceId={sessions.find((x) => x.id === uiReq.req.sessionId)?.workspaceId ?? null} container={paneHost(uiReq.req.sessionId)} />
      )}
      {uiReq?.kind === "askUser" && (
        <AskUserModal key={uiReq.req.id} ask={uiReq.ask} onSubmit={respondAskUser} onDismiss={() => respondAskUser(null)} container={paneHost(uiReq.req.sessionId)} />
      )}
      {/* §26 part 2: two NAMED outcomes, reusing the workspace-removal confirm
          pattern. Never silently kill (hostile — a dev server dies because a
          chat closed), never silently leak. */}
      {termConfirm && (
        <div
          className="hv-overlay fixed inset-0 flex items-center justify-center bg-scrim/60 p-8"
          onClick={() => { termConfirm.resolve(null); setTermConfirm(null); }}
        >
          <div
            className="hv-dialog-flow w-full max-w-md rounded-2xl border-2 border-tangerine bg-card p-5 shadow-sticker-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="font-bold mb-1">
              {termConfirm.terms.length === 1
                ? "1 process started by this session is still running"
                : `${termConfirm.terms.length} processes started by this session are still running`}
            </div>
            <ul className="text-sm text-ink-soft mb-4 list-disc pl-5">
              {termConfirm.terms.map((t) => (
                <li key={t.id} className="font-mono">{t.title || t.id}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { termConfirm.resolve("keep"); setTermConfirm(null); }}
                className="rounded-xl bg-card text-ink font-bold text-sm px-4 py-2 border-2 border-line shadow-sticker cursor-pointer hover:bg-paper-deep"
              >
                Keep them as terminals
              </button>
              <button
                type="button"
                onClick={() => { termConfirm.resolve("stop"); setTermConfirm(null); }}
                className="rounded-xl bg-berry text-paper font-bold text-sm px-4 py-2 border-2 border-berry shadow-sticker cursor-pointer hover:brightness-105"
              >
                Stop them
              </button>
            </div>
          </div>
        </div>
      )}
      {feedbackOpen && (
        <FeedbackDialog
          /* The dialog is app-level, so the session is context rather than
             scope: main resolves its model, and there is none to name from a
             settings page. */
          sessionId={activeView === "chat" ? focusedChatSessionId : null}
          view={activeView}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
      {onboarding && (
        <OnboardingDialog
          modelReady={keyState === "present"}
          workspaceReady={workspaces.length > 0}
          agentShell={agentShell}
          onRefreshModel={refreshKeyState}
          onOpenFolder={() => void addWorkspace()}
          onStartFresh={async (name) => {
            const dir = await window.hv.createWorkspaceFolder(name);
            if (dir) setWorkspaces(await window.hv.listWorkspaces());
            return dir;
          }}
          onGoModels={() => { dismissOnboarding(); navigate({ view: "models" }); }}
          onSkip={dismissOnboarding}
          onDone={finishOnboarding}
          onOpenGuide={() => void window.hv.openExternal(docUrl("first-launch"))}
          contextWindow={kitInputsReady ? fallbackWindow : undefined}
          kitItems={kitItems && agents ? { ...kitItems, agents: agents.filter((a) => a.source === "bundled").map((a) => ({ id: a.name, name: a.name, tokens: agentTokenCost(a), description: a.description })) } : null}
          kitSwitches={kitSwitches}
          onKitOpen={(p) => void openKit(p)}
          imagesAvailable={imagesAvailable}
          onOpenRoomGuide={() => void window.hv.openExternal(docUrl("connect-a-model", "give-your-model-more-room"))}
        />
      )}
      {/* §36: the star nudge. Not gated on onboarding — it cannot coincide,
          because it needs ten minutes and onboarding is decided at boot. */}
      <StarNudge show={starNudge} onStar={starClicked} onLater={starLater} />
      {/* WS7: AGENTS.md editor — root from the "+" menu, any AGENTS.md from the tree. */}
      {agentsMd && wsId && (
        <AgentsMdPanel
          workspace={wsId}
          relPath={agentsMd}
          sessionId={selectedId}
          // PRD §15 (2026-08-30): the draft is a delegation, so the Agents page
          // owns whether it can run at all. Same inventory that page renders —
          // not a second way to ask.
          agents={agents}
          onClose={() => setAgentsMd(null)}
          saveKey={bindings.save}
          searchKey={bindings.search}
        />
      )}
    </div>
    </OpenDocsContext.Provider>
    </NavContext.Provider>
  );
}


/**
 * Round 11: the draggable pane dividers.
 *
 * Absolutely positioned over the grid lines rather than being grid children, for
 * the same reason the file drawer is an overlay (§21 round 5.1): a divider that
 * occupied a track would change the areas that the mount-once placement depends
 * on, and would shrink the panes it sits between.
 *
 * `main` runs along the primary split; `cross` is the shared second-level one
 * (see the note on WorkspaceTabs.sizes for why it is shared).
 */
function PaneDividers({
  tabs,
  onResize,
}: {
  tabs: WorkspaceTabs;
  onResize: (which: "main" | "cross", ratio: number) => void;
}): React.JSX.Element | null {
  if (!tabs.split) return null;
  const vertical = tabs.split === "v";

  const drag = (which: "main" | "cross", alongX: boolean) => (e: React.MouseEvent): void => {
    e.preventDefault();
    // The grid this divider sits in — already needed for the drag maths, and
    // now also the element B5's transition lives on.
    const grid = (e.currentTarget as HTMLElement).parentElement;
    const box = grid?.getBoundingClientRect();
    if (!box || !grid) return;
    // Hold the transition for the length of the drag: the divider must track
    // the pointer exactly, not ease towards it 180 ms behind.
    grid.setAttribute("data-dragging", "");
    const onMove = (ev: MouseEvent): void => {
      const r = alongX ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height;
      onResize(which, r);
    };
    const onUp = (): void => {
      grid.removeAttribute("data-dragging");
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  // §28 round 1: a 10px hit strip centred on the 2px line, tinted on hover so it
  // is findable. 6px was too thin to catch on the first try, and beside a browser
  // pane only the outer half was live at all until the view learned to inset
  // itself away from the divider (BrowserTab DIVIDER_INSET).
  // §28 round 1, revised: the strip you GRAB stays 10px, but it no longer paints
  // itself — a 10px band of colour reads as a fat bar rather than a divider. The
  // tint is a 5px child centred on the line, so the affordance is half as thick
  // while the target is unchanged. Two different jobs, two different widths.
  const hit = "group absolute z-20";
  const tint = "absolute bg-transparent group-hover:bg-tangerine/40 transition-colors";
  const pct = (r: number): string => `${r * 100}%`;
  return (
    <>
      <div
        role="separator"
        aria-orientation={vertical ? "vertical" : "horizontal"}
        title="Drag to resize"
        onMouseDown={drag("main", vertical)}
        className={`${hit} ${vertical ? "top-0 bottom-0 w-2.5 cursor-col-resize -translate-x-1/2" : "left-0 right-0 h-2.5 cursor-row-resize -translate-y-1/2"}`}
        style={vertical ? { left: pct(tabs.sizes.main) } : { top: pct(tabs.sizes.main) }}
      >
        <div className={`${tint} ${vertical ? "inset-y-0 left-1/2 w-[5px] -translate-x-1/2" : "inset-x-0 top-1/2 h-[5px] -translate-y-1/2"}`} />
      </div>
      {/* §28 round 21: ONE strip per sub-split half, never one across the whole
          grid. A full-width strip lay over a browser pane that was not split at
          all, and the browser hid from it — see crossDividerSpans. Along the
          primary axis each strip is bounded by its own half; across it, the
          SHARED cross ratio positions both. `drag` measures the grid container
          either way, so one ratio still moves both. */}
      {crossDividerSpans(tabs).map(({ half, from, to }) => (
        <div
          key={`cross-${half}`}
          role="separator"
          aria-orientation={vertical ? "horizontal" : "vertical"}
          title="Drag to resize"
          onMouseDown={drag("cross", !vertical)}
          className={`${hit} ${vertical ? "h-2.5 cursor-row-resize -translate-y-1/2" : "w-2.5 cursor-col-resize -translate-x-1/2"}`}
          style={
            vertical
              ? { left: pct(from), right: pct(1 - to), top: pct(tabs.sizes.cross) }
              : { top: pct(from), bottom: pct(1 - to), left: pct(tabs.sizes.cross) }
          }
        >
          <div className={`${tint} ${vertical ? "inset-x-0 top-1/2 h-[5px] -translate-y-1/2" : "inset-y-0 left-1/2 w-[5px] -translate-x-1/2"}`} />
        </div>
      ))}
    </>
  );
}

