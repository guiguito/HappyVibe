import { GUIDE_COPY } from "../docsLinks";
import { WandButton } from "./WandButton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { basename } from "../basename";
import { uiGet, uiSet } from "../uiStore";
import { timeago } from "../timeago";
import { DOT_TITLE, SESSION_DOT, sessionDotState } from "../sessionDot";
import { flipChildren, snapshotRects } from "../motion";
import { Unfold } from "./Unfold";
import type { SessionStatus } from "../App";
import { workspaceEmoji } from "../workspaceEmoji";
import { MenuItem } from "./MenuItem";
import { HowItWorks } from "./HowItWorks";
import { bySidebarOrder, holdOrder, lastUsed, visibleWhenFolded } from "../sessionOrder";
import { AUTO, fractionFor, isSized, readSplit, writeSplit } from "../sidebarSplit";
import { BrandLogo } from "./BrandLogo";

// W1.4: audit + dashboard moved inside Settings (PRD "Settings" — neither lives in the sidebar).
// §13 round 6: the old combined "agents" page split into four peer destinations.
export type View =
  // §24: Commands sits beside Skills — same trust model, its own page.
  // §25: Plugins sits above them — it is where skills/prompts/servers come FROM.
  // §13 round 18: "tools" (the gated inventory) and "builtinTools" (the app's
  // own agent features) were one page that did two unrelated jobs.
  | "chat" | "plugins" | "skills" | "promptTemplates" | "mcp" | "agents" | "tools" | "builtinTools" | "memory"
  // Round 8: the settings scroll exploded into pages, each its own destination.
  // §19 (2026-08-30): the model calls the app makes without a session.
  // §30: the changelog is product state, like stats and audit.
  | "models" | "permissions" | "sysprompt" | "onBehalf" | "stats" | "audit" | "changelog" | "shortcuts"
  // §37: the one page that answers "what does this app send" — a usage
  // analytics switch lands here next, which is why it is not named "Crash reports".
  | "privacy"
  // Appearance › Density (main/density.ts): how the app looks — set once, like shortcuts.
  | "appearance"
  | "terminal"
  // §27.
  | "voice"
  // §35: a top-level destination, deliberately NOT in NAV — see the row below.
  | "schedules"
  // Docs in the app (2026-09-29): the user guide, a row BELOW the last settings group and
  // deliberately NOT in NAV — the guide needs no page about itself.
  | "guide"
  | "workspace";


/** §37: the Privacy glyph — a shield, the one icon nobody has to be taught. */
function PrivacyIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" />
      <path d="M9.5 12.2l1.8 1.8 3.4-3.6" />
    </svg>
  );
}

/** §35: the Schedules glyph, in both sidebar states and on a run's session row. */
function ClockIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/** F6: nav icons shared by the expanded footer and the collapsed rail. */
function AgentsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}
/** §13 round 6: icons for the four split-out pages, matching Section.tsx's SECTION_ICONS. */
function SkillsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  );
}
// §24: a terminal prompt — a command is something you type, not something the
// model discovers, and the glyph should say so at a glance.
/** §25: a jigsaw piece — the plugin glyph Claude Code and the docs both use. */
function PluginsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 3.5a1.5 1.5 0 0 1 3 0V5h2.5A1.5 1.5 0 0 1 17 6.5V9h1.5a1.5 1.5 0 0 1 0 3H17v2.5a1.5 1.5 0 0 1-1.5 1.5H13v1.5a1.5 1.5 0 0 1-3 0V16H6.5A1.5 1.5 0 0 1 5 14.5V12H3.5a1.5 1.5 0 0 1 0-3H5V6.5A1.5 1.5 0 0 1 6.5 5H10z" />
    </svg>
  );
}
/** §24: stacked cards — a prompt template is a REUSABLE saved thing.
    It used to be the `>_` chevron, byte-identical to `TerminalIcon` two groups
    down, so two nav rows drew the same glyph; `SysPromptIcon` is a third
    member of that family. The terminal keeps the chevron (it is a terminal),
    and this one leaves the family entirely rather than becoming a fourth
    variation on it. */
function PromptTemplatesIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="8" y="3" width="13" height="13" rx="2" />
      <path d="M16 21H5a2 2 0 0 1-2-2V8" />
    </svg>
  );
}
function McpIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12l8-8 8 8-8 8z" />
      <path d="M8 12l4-4 4 4-4 4z" />
    </svg>
  );
}
function ToolsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.6-.6-2.5z" />
    </svg>
  );
}
function GearIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" />
    </svg>
  );
}
/** Round 8: icons for the pages exploded out of the old Settings scroll.
    Same paths as the shared Section component's SECTION_ICONS. */
function ModelsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </svg>
  );
}
function PermissionsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />
    </svg>
  );
}
function SysPromptIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="m7 9 3 3-3 3M13 15h4" />
    </svg>
  );
}
/** §19: a hand doing something for you — the calls you did not ask for. */
/** §19 round 18: a pencil with a spark — the page WRITES things for you. The
    old glyph was a hand, drawn when the row read "On your behalf"; under
    "AI autofill" a hand says nothing. */
function AutofillIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 20.4l3.4-.8L18 9.1l-2.6-2.6L4.8 17z" />
      <path d="M14.2 7.7l2.6 2.6" />
      <path d="M18.6 2.8l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z" />
    </svg>
  );
}
function StatsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  );
}
/** §11: a CHECKLIST — every row is a decision that was allowed or denied.
    Paired deliberately against the Changelog's timeline two rows down: both
    read as lists, but ticks and a spine are different silhouettes at 16px,
    where two documents-with-lines were not. */
function AuditIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6.5l1.6 1.6L7.8 4.9" />
      <path d="M3 13l1.6 1.6L7.8 11.4" />
      <path d="M3 19.5l1.6 1.6L7.8 17.9" />
      <path d="M11.5 6.5H21M11.5 13H21M11.5 19.5h6.5" />
    </svg>
  );
}
/** §30: a release TIMELINE — versions down a spine. It used to be a page with
    a turned corner, which at 16px was indistinguishable from the audit log's
    document two rows above it; the comment claimed they were distinct and they
    were not. */
function ChangelogIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3.5v17" />
      <circle cx="5" cy="7" r="2.1" />
      <circle cx="5" cy="17" r="2.1" />
      <path d="M10 7h10M10 17h6.5" />
    </svg>
  );
}

function TerminalIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 17l6-5-6-5" />
      <path d="M12 19h8" />
    </svg>
  );
}

function VoiceIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  );
}

function GuideIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
      <path d="M4 21.5A2.5 2.5 0 0 1 6.5 19H20" />
    </svg>
  );
}

function AppearanceIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M9 9v11" />
    </svg>
  );
}

function KeyboardIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
    </svg>
  );
}

/**
 * §16 round 18 — four groups, and the order still lives in ONE place.
 *
 * Round 12's "one flat group with no sub-headings" was right for fourteen
 * entries and wrong at sixteen: measured in the running app, 640px of content
 * in a 423px scroll region, with `MCP`, `All Tools` and `System prompt` as the
 * first three names a beginner reads in the primary navigation.
 *
 * §29's rule governs the copy: one panel, two altitudes, one vocabulary. Group
 * headers speak human, items keep their real names, and no third vocabulary is
 * invented — nothing is renamed, and a header is not a destination.
 *
 * `NAV` stays the single flat exported array and each entry gains a `group`,
 * because `GoTo.tsx` derives `GOTO_LABELS` from it and `tests/go-to.test.ts`
 * asserts against this file's SOURCE. A `GROUPS` array listing item names per
 * group would put the order in two places, which is exactly what §20 round
 * 17's Principle 11 forbids. So `GROUPS` is headers only, the sidebar renders
 * `NAV.filter(n => n.group === g.id)`, and a test pins group members as
 * contiguous so NAV alone decides the order.
 */
export type NavGroup = "abilities" | "rules" | "app" | "record";

/**
 * Headers are short NOUNS, in the same small-caps style as the `WORKSPACES`
 * label above them — that is the sidebar's existing section idiom, and the
 * first cut broke it with four different grammatical shapes ("Set up your
 * agent", "What it's allowed to do", "What it did", "This app": an imperative,
 * a relative clause, a clause, a demonstrative). A column of mismatched forms
 * reads as arbitrary however good each name is on its own.
 *
 * Order applies round 12's own rule one level up: "the three you consult
 * rather than change sit at the bottom" — THE RECORD *is* that block (§30
 * calls it "consulted, not changed"), so it goes last.
 */
export const GROUPS: Array<{ id: NavGroup; label: string }> = [
  { id: "abilities", label: "Abilities" },
  // The three pages that answer "am I still in charge": what it may do, which
  // tools it has and whether they are allowed, and what it is told before every
  // turn. "Ground rules" was tried and read as jargon; "Control" is the word a
  // nervous beginner actually reaches for, and it covers the system prompt —
  // which is NOT a permission, so "What it's allowed to do" was filing it
  // wrongly.
  { id: "rules", label: "Control" },
  // What HappyVibe does, as distinct from what the agent does.
  { id: "app", label: "App features" },
  { id: "record", label: "The record" },
];

/**
 * §16 round 12 ordered this by how often it is REACHED, not by where it came
 * from. That rule is NOT superseded by the grouping — it now applies WITHIN
 * each group, with one deliberate exception noted at `permissions`.
 */
export const NAV: Array<{ view: View; label: string; Icon: () => React.JSX.Element; group: NavGroup | null }> = [
  // PINNED above every group (`group: null`). Round 12 already called it
  // first-among-equals — "a beginner can do nothing before it and ⌘, already
  // lands there" — and it is the one member of Abilities that is not one: the
  // others are capabilities you switch on and off, this is WHO the agent talks
  // to, and the app refuses to spawn without it (§16 finding 7).
  { view: "models", label: "Models", Icon: ModelsIcon, group: null },
  // Everything you GIVE the agent, each with its own on/off — the IPC surface
  // says so: skills-set-enabled, prompt-templates-set-enabled,
  // set-agent-enabled, plugins-enable-installed.
  //
  // The group reads HAVE → GET → GOT → AUTHOR. Built-in tools leads because it
  // is the only member that costs nothing to use: plan mode, the agent's
  // terminal and browser, and asking you a question are on by default and are
  // HappyVibe's own differentiators (§23, §26, §28, §7). Round 12's frequency
  // rule would put it last — it is rarely EDITED — but a page nobody opens
  // because they never learned it exists is a discovery failure, not evidence
  // it belongs at the bottom; that is §19's own argument for the AI autofill
  // page, one group over. Plugins then leads the three it can install.
  { view: "builtinTools", label: "Built-in tools", Icon: BuiltinToolsIcon, group: "abilities" },
  // §33: Memory sits SECOND, on exactly the argument that put Built-in tools first — it is on
  // by default and costs nothing to use, where every row below needs work before it does
  // anything (install a plugin, approve a skill, add a server, author an agent or a prompt).
  // It cannot go lower without breaking the Plugins → Skills · Prompts · MCP run, which the
  // classifier-derived test requires to stay contiguous.
  { view: "memory", label: "Memory", Icon: MemoryIcon, group: "abilities" },
  { view: "plugins", label: "Plugins", Icon: PluginsIcon, group: "abilities" },
  // Skills · Prompts · MCP sit directly under Plugins and in this order
  // because they are EXACTLY what a plugin can contain — `ACCEPTED_COMPONENTS`
  // in plugins/classify.ts is `["commands", "mcpServers", "skills"]`, and the
  // Plugins page says "composed exclusively of skills, prompts and MCP
  // servers". Round 12's "the source the three below it get their contents
  // from" is literal, not a figure of speech, so the run must stay contiguous.
  { view: "skills", label: "Skills", Icon: SkillsIcon, group: "abilities" },
  { view: "promptTemplates", label: "Prompts", Icon: PromptTemplatesIcon, group: "abilities" },
  { view: "mcp", label: "MCP", Icon: McpIcon, group: "abilities" },
  { view: "agents", label: "Agents", Icon: AgentsIcon, group: "abilities" },

  // Permissions leads ahead of All Tools, inverting round 12's flat order: it
  // is the more often reached of the two, and it is the group's thesis rather
  // than an inventory. System prompt closes it — the standing instructions
  // that shape every session, beside the rules that bound them.
  // Read top-down as general → specific: the System prompt applies to every
  // turn of every session, Permissions are the rules, and Agent tools is the
  // inventory those rules act on. System prompt leads on VALUE rather than on
  // round 12's frequency rule — it is the highest-leverage page in the group
  // and the least discovered — and a read-only inventory is the right place to
  // end. ("All Tools" claimed to be the complete catalogue while the switches
  // for half of it lived on the same page; it is the gated INVENTORY, so it
  // now says so.)
  { view: "sysprompt", label: "System prompt", Icon: SysPromptIcon, group: "rules" },
  { view: "permissions", label: "Permissions", Icon: PermissionsIcon, group: "rules" },
  { view: "tools", label: "Agent tools", Icon: ToolsIcon, group: "rules" },
  // Things the APP does for you. Terminal and Voice are surfaces you use
  // daily; the two configure-once pages trail. §19's page lives here rather
  // than with the records because it is not one: it carries a per-task
  // (model, append, on/off) record, so it CONFIGURES app behaviour.
  { view: "terminal", label: "Terminal", Icon: TerminalIcon, group: "app" },
  { view: "voice", label: "Voice", Icon: VoiceIcon, group: "app" },
  // "AI" is the app's ONLY use of the word, and it earns the exception: it is
  // an adjective separating GENERATED text from the browser-autofill sense of
  // remembered text, not a second name for "the agent" or "the model".
  { view: "onBehalf", label: "AI autofill", Icon: AutofillIcon, group: "app" },
  // How the app looks: set once, so it sits with the set-once pages.
  { view: "appearance", label: "Appearance", Icon: AppearanceIcon, group: "app" },
  // Closes the group: of the four it is the one you set once and never reopen.
  { view: "shortcuts", label: "Keyboard shortcuts", Icon: KeyboardIcon, group: "app" },
  // §37: last, past the set-once page — what the app sends is a thing you
  // decide once and then forget, and the group's order is by frequency.
  { view: "privacy", label: "Privacy", Icon: PrivacyIcon, group: "app" },
  // Consulted, not changed (§30's own phrase) — the read-only surfaces.
  { view: "stats", label: "Stats", Icon: StatsIcon, group: "record" },
  { view: "audit", label: "Audit log", Icon: AuditIcon, group: "record" },
  { view: "changelog", label: "Changelog", Icon: ChangelogIcon, group: "record" },
];

/** The group a destination lives in — `null` for the views that are not in the
    nav at all (`chat`, `workspace`). `App.navigate` uses it so a cross-page
    pointer can never land on a page whose row is inside a shut group. */
export function groupFor(view: View): NavGroup | null {
  return NAV.find((n) => n.view === view)?.group ?? null;
}

/** Rows that sit ABOVE the groups, always visible. */
export const PINNED = NAV.filter((n) => n.group === null);

/** Round 8: the collapse affordance — an actual chevron rather than a 10px
    glyph, sitting immediately right of the name it collapses. */
function Chevron({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`size-3.5 shrink-0 text-ink-soft transition-transform ${open ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

/** §7 round 18: the search affordance. The INPUT hides at rest; this does not. */
/**
 * §34 — the feedback button and its OWN tooltip.
 *
 * The `title` attribute produced nothing on hover in the running app, and a
 * native tooltip is unobservable from outside the renderer anyway, so it could
 * neither be relied on nor tested. This one is a DOM node: it renders in the
 * house style, its delay is ours to choose, and a test can assert it exists.
 *
 * `fixed` rather than `absolute` so no ancestor's overflow can clip it, with
 * the position taken from the button's own rect. It stays at the app's z-scale
 * (z-50, under the 100 that dialogs own) and `browserCoverage` finds it by its
 * class word and judges it by its small box, so it hides a browser pane only if
 * it genuinely overlaps one.
 */
function FeedbackButton({ onClick, className }: { onClick: () => void; className: string }): React.JSX.Element {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = (): void => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const show = (delay: number): void => {
    clear();
    timer.current = setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setAt({ top: Math.round(r.bottom + 6), left: Math.round(r.left) });
    }, delay);
  };
  const hide = (): void => {
    clear();
    setAt(null);
  };

  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => {
          hide();
          onClick();
        }}
        // Hover waits; keyboard focus does not — a tab-stop has already asked.
        onMouseEnter={() => show(350)}
        onMouseLeave={hide}
        onFocus={() => show(0)}
        onBlur={hide}
        aria-label="Send feedback"
        className={className}
      >
        <FeedbackIcon />
      </button>
      {at && (
        <div
          role="tooltip"
          style={{ top: at.top, left: at.left }}
          className="fixed z-50 rounded-lg border-2 border-ink/80 bg-card px-2 py-1 text-xs font-bold shadow-sticker pointer-events-none whitespace-nowrap"
        >
          Send feedback
        </div>
      )}
    </>
  );
}

/** §34: an outlined speech bubble — "tell us something", not "chat with us". */
/**
 * §34 round 24: a megaphone, not a speech bubble.
 *
 * The old single-path bubble's tail geometry was wrong and it read as a badly
 * formed chat bubble. A megaphone says *tell us* with no bubble ambiguity, and
 * unlike the lightbulb the slot invites it carries no "AI" connotation — §19
 * pins that word to exactly one use in this app.
 */
function FeedbackIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function SearchIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/** §13 round 18: sliders, because this page is switches — deliberately NOT the
    wrench `ToolsIcon` uses, so the two tool pages never read as the same row. */
// §33: two interlocking rings — the knot you tie to remember. Deliberately not a brain: every
// product draws one, and it says "AI" where §19 pins that word to exactly one use in this app.
function MemoryIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8.5" cy="12" r="5" />
      <circle cx="15.5" cy="12" r="5" />
    </svg>
  );
}
function BuiltinToolsIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

/** §17 round 30: the pin's words, read by the row AND the tab menu so they never differ. */
export const PIN_COPY = { pin: "Pin to top", unpin: "Unpin", mark: "Pinned" } as const;

function PinIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 17v5" />
      <path d="M9 3h6l-1 7 4 3v2H6v-2l4-3z" />
    </svg>
  );
}

function TrashIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function SessionRow({
  rowId,
  session,
  status,
  busy,
  pending,
  planning,
  selected,
  open,
  onSelect,
  onRename,
  onDelete,
  onPin,
  startedByTitle,
}: {
  session: SessionMeta;
  /** §17 round 30: pin (true) or unpin (false). */
  onPin: (pinned: boolean) => void;
  /** §17 round 30: the starter's title when a session tool started this one; null once it is gone. */
  startedByTitle?: string | null;
  status: SessionStatus | undefined;
  /** Unanswered permission prompts (B4) — attention badge. */
  pending: number;
  /** §23: this session is in plan mode. */
  planning?: boolean;
  selected: boolean;
  /** Round 11: has an open chat tab, but is not the focused one. */
  open: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  /** A8: a turn is in flight in this session. */
  busy: boolean;
  /** C2: what the list's FLIP identifies this row by across a reorder. */
  rowId: string;
}): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const inputRef = useRef<HTMLInputElement>(null);

  const commit = (): void => {
    setEditing(false);
    // §17 round 30: an empty name is sent too — main gives the automatic one back.
    if (draft.trim() !== session.title) onRename(draft.trim());
  };

  // A8 (2026-09-10): the dot is derived in ONE place and rendered from a
  // record — "working" (a turn in flight) is now distinct from "alive" (the Pi
  // child is up), which the old ternary could not say.
  const dotState = sessionDotState(status, busy);

  // W1.3: hibernated = a subtle moon instead of a status dot; opening it just works.
  const asleep = !!session.hibernated && status === undefined;

  return (
    <div
      data-hv-session={rowId}
      className={`group flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold cursor-pointer motion-safe:starting:opacity-0 motion-safe:transition-opacity motion-safe:duration-220 motion-safe:ease-hv-out ${
        selected
          ? "bg-honey-soft border border-honey/60"
          : open
            // Open elsewhere in the layout: marked, but quieter than the focused row.
            ? "bg-card border border-line"
            : "border border-transparent hover:bg-card/70"
      } ${session.archived ? "opacity-60" : ""}`}
      onClick={onSelect}
      title={session.title}
    >
      {asleep ? (
        <span className="text-[10px] leading-none shrink-0 text-ink-soft/80" title="Sleeping — opens right where you left off">
          ☾
        </span>
      ) : (
        <span className={`shrink-0 ${SESSION_DOT[dotState]}`} title={DOT_TITLE[dotState]} />
      )}
      {pending > 0 && (
        <span
          className="min-w-4 h-4 px-1 rounded-full bg-honey text-ink border border-ink/60 text-[10px] font-black flex items-center justify-center shrink-0 animate-pulse"
          title={`${pending} permission prompt${pending === 1 ? "" : "s"} waiting`}
        >
          {pending}
        </span>
      )}
      {planning && (
        <span className="text-[10px] leading-none shrink-0" title="Plan mode — read-only" aria-label="plan mode">
          🧭
        </span>
      )}
      {/* §35: this session was opened by a schedule, not by you. */}
      {session.scheduleId && (
        <span className="text-[10px] leading-none shrink-0" title="Started by a schedule" aria-label="scheduled run">
          🕰
        </span>
      )}
      {/* §17 round 30: another session started this one. */}
      {session.startedBy && (
        <span className="text-[11px] leading-none shrink-0 text-ink-soft" title={`Started by ${startedByTitle ?? "a deleted session"}`} aria-label="started by a session">
          ↳
        </span>
      )}
      {editing ? (
        <>
        <input
          ref={inputRef}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          onClick={(e) => e.stopPropagation()}
          className="flex-1 min-w-0 bg-card border border-line rounded px-1.5 py-0.5 text-sm focus:outline-none focus:border-tangerine"
        />
        <WandButton suggest={() => window.hv.suggestSessionName(session.id)} onFill={setDraft} inputRef={inputRef} />
        </>
      ) : (
        <span
          className="flex-1 min-w-0 truncate"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setDraft(session.title);
            setEditing(true);
          }}
        >
          {session.title}
        </span>
      )}
      {!editing && (
        /**
         * Round 15 — ONE trash icon on hover, the session's AGE at rest.
         *
         * Two icons meant two one-click destinations for one decision, and the
         * archive/delete pair is exactly the choice §5 already makes the user
         * make explicitly for a workspace. So the trash opens that same two-
         * outcome dialog and the archive shortcut goes; unarchiving stays under
         * "Show archived", where the archived sessions are.
         *
         * The slot is not empty the rest of the time: a resting sidebar of ten
         * identical rows tells you nothing about which you touched this
         * morning. A WORKING session shows nothing here — its dot is already
         * pulsing, and a second moving thing in one row is noise.
         */
        <span className="flex items-center shrink-0">
          {/* §17 round 30: a pinned row shows its pin at rest, where the age would be. */}
          {session.pinnedAt ? (
            <span className="text-[10px] leading-none group-hover:hidden" title={PIN_COPY.mark} aria-label={PIN_COPY.mark}>
              📌
            </span>
          ) : !status && !busy && (
            <span className="text-[10px] tabular-nums text-ink-soft/70 group-hover:hidden" title={new Date(lastUsed(session)).toLocaleString()}>
              {timeago(Date.parse(lastUsed(session)))}
            </span>
          )}
          {/* §17 round 30: a second hover icon. Round 15 cut the row to one because archive and
              delete were ONE decision; pinning is a different one. */}
          <button
            type="button"
            title={session.pinnedAt ? PIN_COPY.unpin : PIN_COPY.pin}
            aria-label={session.pinnedAt ? PIN_COPY.unpin : PIN_COPY.pin}
            onClick={(e) => {
              e.stopPropagation();
              onPin(!session.pinnedAt);
            }}
            className={`hidden group-hover:block cursor-pointer px-0.5 ${session.pinnedAt ? "text-tangerine" : "text-ink-soft hover:text-ink"}`}
          >
            <PinIcon />
          </button>
          <button
            type="button"
            title="Archive or delete this session"
            aria-label="Archive or delete this session"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="hidden group-hover:block text-ink-soft hover:text-berry cursor-pointer px-0.5"
          >
            <TrashIcon />
          </button>
        </span>
      )}
    </div>
  );
}

/** Shown in the delete confirmation when the session is mid-turn (2026-09-27). */
export const RUNNING_DELETE_WARNING = "This session is running — deleting it stops the agent mid-task.";

export function Sidebar({
  workspaces,
  sessions,
  statuses,
  busy,
  pending,
  planning,
  selectedId,
  openSessionIds,
  view,
  onNavigate,
  feedbackAvailable,
  onFeedback,
  onAddWorkspace,
  onWorkspaceSettings,
  gitInfo,
  onBranchMenu,
  worktrees,
  onActivateRoot,
  onCleanUp,
  onNewWorktree,
  newSessionKey,
  newWorktreeKey,
  findSessionKey,
  sidebarKey,
  onNewSession,
  onSelectSession,
  onRenameSession,
  onPinSession,
  onArchiveSession,
  onDeleteSession,
  settingsOpen,
  searchNonce,
  scheduleSubtitle,
  openGroups,
  onToggleGroup,
  onToggleSettingsOpen,
  activeWs,
  railCollapsed,
  onToggleCollapsed,
}: {
  workspaces: string[];
  sessions: SessionMeta[];
  statuses: Record<string, SessionStatus>;
  /**
   * A8: which sessions have a turn in flight. Distinct from `statuses` — that
   * one says the Pi child is ALIVE, which every open session's is.
   */
  busy: Record<string, boolean>;
  /** Pending permission prompts per session (B4). */
  pending: Record<string, number>;
  /** §23: sessions currently in plan mode → a 🧭 badge. */
  planning?: Record<string, boolean>;
  selectedId: string | null;
  /**
   * Round 11: every session with an open chat tab. `selectedId` is the FOCUSED
   * one — with tabs, "which sessions are on screen" and "which one am I in" are
   * two different facts, and the row has to show both.
   */
  openSessionIds: ReadonlySet<string>;
  view: View;
  onNavigate: (v: View) => void;
  /** §34: false when the channel has no publishable key — then there is no icon at all. */
  feedbackAvailable: boolean;
  onFeedback: () => void;
  /** Round 8: the Settings group's open/closed state (persisted in App). */
  settingsOpen: boolean;
  onToggleSettingsOpen: () => void;
  /** §7 round 18: bumped by ⌘K to open and focus the session filter. */
  searchNonce: number;
  /** §35: the row's live subtitle, computed by App from the same list the page reads. */
  scheduleSubtitle?: string | null;
  /** §16 round 18: which settings groups are open. Owned by App for the same
      reason `settingsOpen` is — `navigate()` has to open the group holding its
      destination, and a second mechanism would be a second thing to sync. */
  openGroups: ReadonlySet<string>;
  onToggleGroup: (g: string) => void;
  /** F6: slim icon-rail mode + its toggle (⌘\); state persisted in App. */
  /**
   * The workspace whose tabs the centre area is showing.
   *
   * Tabs are per workspace (round 11), so a switch changes the whole strip —
   * and the sidebar marked the selected SESSION but never the selected
   * WORKSPACE. Reported as tabs vanishing: a new session started in another
   * workspace swapped the strip with nothing on screen saying so.
   */
  activeWs: string | null;
  railCollapsed: boolean;
  onToggleCollapsed: () => void;
  onAddWorkspace: () => void;
  /** W1.4: open the workspace-settings surface (model override, rules, prompt additions). */
  onWorkspaceSettings: (ws: string) => void;
  /**
   * §29 1b: the branch under each workspace. A MISSING entry (or a null branch)
   * means "not a repo" and the line is ABSENT, never greyed — don't show what
   * cannot work. `changes` is null for every workspace but the active one: the
   * branch name is cheap (a .git watch), a count costs a `git status`, and
   * sweeping every repo at boot is a cost nobody asked for.
   */
  gitInfo?: Record<string, { branch: string | null; changes: number | null; tint: "green" | "amber" }>;
  onBranchMenu?: (ws: string) => void;
  /**
   * §29: the linked worktrees of each project, keyed by the project's path.
   * The sidebar NAVIGATES between them — every verb (new, merge, remove) lives
   * in the Changes panel, where git's words already belong.
   */
  worktrees?: Record<string, HvWorktreeInfo[]>;
  onActivateRoot?: (path: string) => void;
  onCleanUp?: (parent: string) => void;
  /** §29: open the New worktree dialog for this project (the panel owns it). */
  onNewWorktree?: (ws: string) => void;
  /** §29: the two shortcuts shown in the project `+` menu, ALREADY formatted —
   *  `formatBinding` stays in App, because tests/mod-key-copy.test.ts allows a
   *  literal ⌘ in exactly three files and pins that allowlist at three. */
  newSessionKey?: string;
  newWorktreeKey?: string;
  /** docs-round #28: the Find-a-session and sidebar-toggle hints, formatted in App like the two above. */
  findSessionKey: string;
  sidebarKey: string;
  onNewSession: (ws: string) => void;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  /** §17 round 30: pin a session to the top of its project, or unpin it. */
  onPinSession: (id: string, pinned: boolean) => void;
  onArchiveSession: (id: string, archived: boolean) => void;
  /** V2.C2: permanent delete (confirmed in-sidebar before this fires). */
  onDeleteSession: (id: string) => void;
}): React.JSX.Element {
  const [filter, setFilter] = useState("");
  // §7 round 18: the field was 44px of permanent chrome, empty at rest, with no
  // keyboard route at all. It renders only while `searching`.
  const [searching, setSearching] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  /**
   * Focus is `autoFocus` on the input plus a direct `.focus()` here, and
   * deliberately NOT a `requestAnimationFrame` callback. Two reasons, one
   * measured. rAF is PAUSED while the window is occluded (the same trap §28's
   * coverage check already pays for), so a scheduled focus can simply never
   * run; and a single rAF can fire BEFORE React has committed the input, in
   * which case the ref is still null and the focus silently does nothing.
   * `autoFocus` covers the mount case with no clock at all, and the call below
   * covers the one case it cannot — ⌘K pressed while the field is already
   * open, where there is no mount and the ref is already populated.
   */
  const openSearch = (): void => {
    setSearching(true);
    searchRef.current?.focus();
  };
  // A COUNTER, not a boolean: ⌘K pressed twice must re-focus the field, and a
  // boolean already true fires no effect. App owns it because ⌘K must expand
  // the rail first, which is App's state.
  useEffect(() => {
    if (searchNonce === 0) return;
    openSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchNonce]);
  const [confirmDelete, setConfirmDelete] = useState<SessionMeta | null>(null);
  /** The session order held while the pointer is over the sidebar (sessionOrder.ts `holdOrder`). */
  const [heldOrder, setHeldOrder] = useState<string[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  // Round 8: which workspaces are collapsed, remembered across restarts —
  // several workspaces of many sessions each is exactly when it matters.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(uiGet("hv:ws-collapsed") ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    uiSet("hv:ws-collapsed", JSON.stringify([...collapsed]));
  }, [collapsed]);

  // Round 11: the workspace-tree / Settings split, dragged by the handle below.
  // §7 round 12: stored as a FRACTION of the sidebar, not a pixel height — a px
  // value means something different at a different window size, so the split
  // the user chose was not the split they got back. `AUTO` (0) is the original
  // flex behaviour, which double-clicking the handle restores. Persisted like
  // the other sidebar state — per WINDOW since §7 round 23, because
  // localStorage is shared by every renderer of one origin and a second window
  // would otherwise have mirrored this one's split.
  const asideRef = useRef<HTMLElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const [treeFrac, setTreeFrac] = useState(() => readSplit(uiGet("hv:sidebar-split")));
  useEffect(() => {
    uiSet("hv:sidebar-split", writeSplit(treeFrac));
  }, [treeFrac]);

  // The split only exists while the group is open: a dragged height with the
  // group collapsed is a division of nothing. §16 round 18 put four groups
  // inside that group, so `isSized` applies the same rule one level down.
  const sized = isSized(settingsOpen, treeFrac, openGroups.size);

  /**
   * C2 (Animations round, 2026-09-10) — the session lists reorder in place.
   *
   * `bySidebarOrder` moves a session to the top when you use it (§17), and a
   * row teleporting past its neighbours is the one motion a static list cannot
   * explain. One list per workspace, so the rects are held per workspace too —
   * a shared map would make a row in one list appear to fly from another.
   */
  const listRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const listRects = useRef<Record<string, Map<string, DOMRect>>>({});
  const sessionListRef = (ws: string) => (el: HTMLDivElement | null): void => {
    listRefs.current[ws] = el;
  };
  const sessionOrderKey = workspaces
    .map((ws) => sessions.filter((x) => x.workspaceId === ws).map((x) => x.id).join(","))
    .join("|");
  useLayoutEffect(() => {
    for (const [ws, el] of Object.entries(listRefs.current)) {
      if (!el) continue;
      flipChildren(el, "data-hv-session", listRects.current[ws] ?? new Map());
      listRects.current[ws] = snapshotRects(el, "data-hv-session");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the order, not the array identity
  }, [sessionOrderKey]);

  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault(); // else the drag selects sidebar text
    const startY = e.clientY;
    const startH = treeRef.current?.getBoundingClientRect().height ?? 0;
    const sidebarPx = asideRef.current?.getBoundingClientRect().height ?? window.innerHeight;
    const onMove = (ev: MouseEvent): void => {
      setTreeFrac(fractionFor(startH + ev.clientY - startY, sidebarPx));
    };
    const onUp = (): void => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  const q = filter.trim().toLowerCase();
  const visible = (s: SessionMeta): boolean =>
    (showArchived || !s.archived) && (!q || s.title.toLowerCase().includes(q));

  const toggle = (ws: string): void =>
    setCollapsed((p) => {
      const next = new Set(p);
      if (next.has(ws)) next.delete(ws);
      else next.add(ws);
      return next;
    });

  /** §29: which project's `+ ▾` menu is open, by path. One at a time. */
  const [startMenu, setStartMenu] = useState<string | null>(null);

  // docs-round #27: only sessions this list can show. A forgotten workspace's
  // sessions stay in the index, archived or not, and never render here.
  const listed = new Set(workspaces.flatMap((ws) => [ws, ...(worktrees?.[ws] ?? []).map((w) => w.path)]));
  const archivedCount = sessions.filter((s) => s.archived && listed.has(s.workspaceId)).length;

  /**
   * Sessions whose agent process is LIVE — pinned to the top of their
   * workspace. `statuses` is the process lifecycle, deliberately not App's
   * `busy` flag: see bySidebarOrder for why pinning on the turn would jitter.
   */
  const live = new Set(
    Object.entries(statuses)
      .filter(([, st]) => st === "running" || st === "waking")
      .map(([id]) => id),
  );

  /**
   * One session row, used by a project and by each of its worktrees (§29). The
   * two lists are the same list at different depths — a second copy of these
   * eleven props is a second place to forget one.
   */
  const renderSession = (s: SessionMeta): React.JSX.Element => (
    <SessionRow
      key={s.id}
      rowId={s.id}
      session={s}
      status={statuses[s.id]}
      busy={!!busy[s.id]}
      pending={pending[s.id] ?? 0}
      planning={planning?.[s.id] ?? false}
      selected={view === "chat" && s.id === selectedId}
      open={openSessionIds.has(s.id)}
      onSelect={() => onSelectSession(s.id)}
      onRename={(title) => onRenameSession(s.id, title)}
      onDelete={() => setConfirmDelete(s)}
      onPin={(pinned) => onPinSession(s.id, pinned)}
      startedByTitle={s.startedBy ? (sessions.find((x) => x.id === s.startedBy)?.title ?? null) : undefined}
    />
  );

  // F6: collapsed icon rail — brand, workspace initials (click expands), and the
  // MCP/Settings/Help nav at the bottom. ⌘\ (App) and the chevron toggle it.
  // (§28 round 1 swapped the keys: ⌘B opens a BROWSER, the sidebar moved to ⌘\.)
  /**
   * A5 (Animations round, 2026-09-10) — ONE aside element, so its width
   * can transition.
   *
   * This used to be two different subtrees behind an early return, which meant
   * ⌘\\ replaced the whole element and nothing could animate: there was no
   * shared node whose width could change. The two contents now stack in the
   * SAME grid cell and crossfade while the width animates.
   *
   * `col-start-1 row-start-1` rather than `absolute inset-0`: an absolutely
   * positioned overlay is a candidate for §28's coverage check, which judges
   * by bounding box — a full-height one beside a browser pane would blank it.
   * Grid stacking costs nothing and is invisible to that check.
   *
   * The hidden half is `inert` as well as `aria-hidden` and
   * `pointer-events-none`: it is still in the DOM at full size, so without
   * `inert` every one of its buttons stays in the tab order and ⌘K could focus
   * a search box nobody can see.
   */
  /**
   * A8: is any session in this workspace mid-turn? Derived from the same `busy`
   * map the rows read — one source, so the rail and the list can never disagree
   * about what is happening.
   */
  const wsBusy = (ws: string): boolean => sessions.some((s) => s.workspaceId === ws && busy[s.id]);

  const railBtn = (active: boolean): string =>
      `size-9 flex items-center justify-center rounded-xl border-2 cursor-pointer transition-colors ${
        active ? "bg-card border-line shadow-sticker" : "border-transparent hover:bg-card/70 text-ink-soft hover:text-ink"
      }`;

  return (
    <aside
      ref={asideRef}
      className={`${railCollapsed ? "w-12" : "w-72"} shrink-0 bg-paper-deep pegboard border-r-2 border-line grid overflow-hidden motion-safe:transition-[width] motion-safe:duration-270 motion-safe:ease-hv-out`}
      // A row must not move under the pointer: selecting re-sorts, and the next click
      // landed on the row that slid into its place (holdOrder). Released on leave.
      onMouseEnter={() => setHeldOrder([...sessions].sort(bySidebarOrder(live)).map((x) => x.id))}
      onMouseLeave={() => setHeldOrder(null)}
    >
      {/* The collapsed rail. */}
      <div
        inert={!railCollapsed || undefined}
        aria-hidden={!railCollapsed || undefined}
        className={`col-start-1 row-start-1 w-12 flex flex-col items-center py-3 gap-2 motion-safe:transition-opacity motion-safe:duration-150 ${railCollapsed ? "opacity-100" : "opacity-0 pointer-events-none"}`}
      >
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={`Expand sidebar (${sidebarKey})`}
            aria-label="Expand sidebar"
            className="cursor-pointer hover:brightness-105 transition-all"
          >
            <BrandLogo size="sm" className="hover:rotate-6 transition-transform" />
          </button>
          {/* §34: reachable in BOTH sidebar states. A feedback affordance that
              disappears when the sidebar does is the one nobody finds when
              something is wrong. */}
          {feedbackAvailable && <FeedbackButton onClick={onFeedback} className={railBtn(false)} />}
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center gap-1.5 w-full pt-2">
            {workspaces.map((ws) => (
              <button
                key={ws}
                type="button"
                onClick={onToggleCollapsed}
                title={ws === activeWs ? `${basename(ws)} — showing` : basename(ws)}
                aria-current={ws === activeWs ? "true" : undefined}
                /* The BORDER carries "showing", not the size or shape: this is a
                   column of tiles, and one of them growing would read as a
                   different kind of thing. (`railBtn` above is size-9/rounded-xl
                   and would do exactly that, so it is deliberately not reused.) */
                className={`relative size-8 shrink-0 flex items-center justify-center rounded-lg border-2 bg-card text-base cursor-pointer ${
                  ws === activeWs ? "border-honey shadow-sticker" : "border-line hover:border-honey"
                }`}
              >
                {/* Round 11: the emoji replaces two-letter initials — a column of
                    `HA`/`FL`/`DE` was unreadable at 48px. */}
                <span aria-hidden>{workspaceEmoji(ws)}</span>
                {/* A8 (2026-09-10): the rail shows no sessions, so without this
                    badge collapsing the sidebar hides "working" outright — the
                    one state the user most wants to see from across the room.
                    It is the same spinner the row uses, so there is one visual
                    word for it. This `absolute` sits INSIDE the sidebar, which
                    is left of the centre grid, so it can never overlap a
                    browser pane and §28's coverage check never sees it. */}
                {wsBusy(ws) && (
                  <span
                    aria-hidden
                    title="An agent is working in this workspace"
                    className={`absolute -top-1 -right-1 ${SESSION_DOT.working}`}
                  />
                )}
              </button>
            ))}
          </div>
          {/* Round 8: ten destinations would be a wall in a 48px rail — one gear
              expands the sidebar, exactly as the workspace initials above do. */}
          {/* §35: the rail gets Schedules too — collapsing the sidebar must not
              hide the one destination that is not a workspace. */}
          <button
            type="button"
            data-hv-schedules-rail
            onClick={() => onNavigate("schedules")}
            title={scheduleSubtitle ? `Schedules — ${scheduleSubtitle}` : "Schedules"}
            aria-label="Schedules"
            className={`relative ${railBtn(view === "schedules")}`}
          >
            <ClockIcon />
            {scheduleSubtitle?.includes("missed") && (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-honey border border-ink/60" />
            )}
          </button>
          <button type="button" onClick={onToggleCollapsed} title="Settings" aria-label="Settings" className={railBtn(false)}>
            <GearIcon />
          </button>
      </div>
      {/* The expanded sidebar. `min-w-72` keeps its contents from reflowing
          while the aside animates through the narrow widths between. */}
      <div
        inert={railCollapsed || undefined}
        aria-hidden={railCollapsed || undefined}
        className={`col-start-1 row-start-1 w-72 min-w-72 flex flex-col min-h-0 motion-safe:transition-opacity motion-safe:duration-150 ${railCollapsed ? "opacity-0 pointer-events-none" : "opacity-100"}`}
      >
        {/* Brand */}
        {/* §34: `gap-1`, not `gap-2`. Measured — with three icon buttons the row
            needs exactly the width it has, and the 8px gaps were the 5px that
            truncated the wordmark to "HappyV…". The name never truncates: it is
            nine fixed characters, so it is `shrink-0` below and the row is sized
            to fit it rather than the other way round. */}
        <div className="px-5 pt-5 pb-4 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => onNavigate("chat")}
            className="flex items-center gap-2.5 cursor-pointer group min-w-0"
          >
            <BrandLogo size="sm" className="group-hover:rotate-6 transition-transform" />
            <div className="font-black text-lg tracking-tight leading-none shrink-0">
              Happy<span className="text-tangerine">Vibe</span>
            </div>
          </button>
          {feedbackAvailable && (
            <FeedbackButton onClick={onFeedback} className="shrink-0 text-ink-soft hover:text-ink cursor-pointer px-1" />
          )}
          {/* §7 round 18: the affordance stays, the input does not. Same idiom
              as the collapse control beside it — icon button, shortcut in the
              tooltip. */}
          <button
            type="button"
            onClick={openSearch}
            title={`Find a session (${findSessionKey})`}
            aria-label="Find a session"
            className="shrink-0 text-ink-soft hover:text-ink cursor-pointer px-1"
          >
            <SearchIcon />
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={`Collapse sidebar (${sidebarKey})`}
            aria-label="Collapse sidebar"
            className="shrink-0 text-ink-soft hover:text-ink cursor-pointer text-lg leading-none px-1"
          >
            «
          </button>
        </div>

        {/* §7 round 18: hidden at rest, expanding IN PLACE — exactly where it
            used to live, so nothing moves but its existence. Blur while the
            filter is non-empty KEEPS it open (losing an active filter because
            you clicked a result would be hostile), while Esc collapses AND
            clears. That last clause is what removes a piece of state instead of
            adding one: the only route to "collapsed with a live filter" is Esc
            with text in the field, so clearing there makes "a collapsed search
            can never mean a filtered list" true by construction, where the
            alternative was a permanent filter-active dot on the icon. */}
        {searching && (
          <div className="px-4 pb-2">
            <input
              ref={searchRef}
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onBlur={() => { if (!filter) setSearching(false); }}
              onKeyDown={(e) => {
                if (e.key === "Escape") { setFilter(""); setSearching(false); }
              }}
              placeholder="Filter sessions…"
              className="w-full rounded-lg bg-card border-2 border-line px-2.5 py-1.5 text-sm focus:outline-none focus:border-tangerine placeholder:text-ink-soft/60"
            />
          </div>
        )}

        {/* Workspace tree. An explicit height ONLY while the Settings group is open
            and the user has dragged the handle. Collapsed, the split has nothing to
            divide — keeping the dragged height there left the session list clipped
            mid-row with dead pegboard beneath it, which is the whole reason to
            collapse the group in the first place. */}
        <div
          ref={treeRef}
          style={sized ? { flex: "0 0 auto", height: `${treeFrac * 100}%` } : undefined}
          className="flex-1 min-h-32 overflow-y-auto px-4 pb-2"
        >
          {/* §35 — the app's first non-workspace top-level entry, and the
              justification is specific: Schedules is the only thing in HappyVibe
              that runs across workspaces on its own. It is NOT a NAV entry (a
              test says so), because NAV lives under the collapsible Settings
              toggle at the bottom, and a row hidden inside a shut group fails
              discovery for exactly the person who has never made a schedule.

              It sits INSIDE the scroll region rather than in the fixed header
              above it: the header is chrome you act with (the wordmark, search,
              collapse) and this is a destination you go to, so it belongs with
              the other destinations and scrolls away with them. */}
          <button
            type="button"
            data-hv-schedules-row
            onClick={() => onNavigate("schedules")}
            className={`w-full mt-2 flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-sm font-semibold cursor-pointer border ${
              view === "schedules" ? "bg-honey-soft border-honey/60" : "border-transparent hover:bg-card/70"
            }`}
          >
            <ClockIcon />
            <span className="flex-1 text-left">Schedules</span>
            {scheduleSubtitle && <span className="text-[10px] font-medium text-ink-soft truncate">{scheduleSubtitle}</span>}
          </button>

          <div className="flex items-center justify-between px-1.5 pt-2 pb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-ink-soft">workspaces</span>
            <button
              type="button"
              onClick={onAddWorkspace}
              title="Add workspace folder"
              className="text-xs font-bold text-tangerine hover:text-tangerine-deep cursor-pointer"
            >
              + add
            </button>
          </div>
          {workspaces.length === 0 && (
            <div className="text-xs text-ink-soft px-1.5 py-1">Add a project folder to start.</div>
          )}
          {workspaces.map((ws) => {
            const wsSessions = holdOrder(sessions
              .filter((s) => s.workspaceId === ws && visible(s))
              .sort(bySidebarOrder(live)), heldOrder);
            const isCollapsed = collapsed.has(ws) && !q; // filtering expands everything
            return (
              <div key={ws} className="mb-1.5">
                <div className="group flex items-center gap-1.5 px-1.5 pt-1">
                  {/* Round 8: the name itself toggles the session list, and the
                      arrow moved right with the other icons — but stays VISIBLE,
                      since it reports state rather than offering an action. */}
                  <button
                    type="button"
                    onClick={() => toggle(ws)}
                    aria-expanded={!isCollapsed}
                    aria-current={ws === activeWs ? "true" : undefined}
                    className="flex-1 min-w-0 flex items-center gap-1 font-bold text-sm text-left cursor-pointer"
                    title={ws === activeWs ? `${ws} — showing` : ws}
                  >
                    {/* Round 11: derived from the path — decoration, not data.
                        §7 round 23: the honey chip marks the workspace on screen,
                        the same mark the collapsed rail uses, so the two modes
                        say "showing" the same way. Deliberately NOT the selected
                        session's full honey row — that sits directly beneath this
                        one, and two stacked honey blocks read as one region
                        instead of group > item. */}
                    <span className={`shrink-0 ${ws === activeWs ? "rounded bg-honey-soft px-0.5" : ""}`} aria-hidden>
                      {workspaceEmoji(ws)}
                    </span>
                    {/* And the inactive ones recede, so the live one is the one
                        your eye lands on without anything having to shout. */}
                    <span className={`truncate ${ws === activeWs ? "" : "text-ink-soft"}`}>{basename(ws)}</span>
                    <Chevron open={!isCollapsed} />
                  </button>
                  {/* V2.C2: hover icons live in reserved slots (invisible, not
                      removed) LEFT of an always-visible, always-LAST "+" — zero
                      layout shift, "+" position stable. */}
                  <button
                    type="button"
                    title="Workspace settings"
                    onClick={() => onWorkspaceSettings(ws)}
                    className="invisible group-hover:visible text-ink-soft hover:text-tangerine cursor-pointer shrink-0"
                  >
                    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" />
                    </svg>
                  </button>
                  {/* Round 11: the "×" is gone. An unconfirmed one-click remove sat
                      next to "New session"; removal now lives in a confirmed danger
                      zone at the bottom of the workspace settings page (the gear).

                      §29 (2026-09-21): on a git project the `+` OPENS A MENU
                      rather than acting — the same control as the tab strip's
                      pane `+`, down to the shared row and the shortcut printed
                      beside each label. A split `+ ▾` was tried first and was
                      two controls where one was asked for.

                      On a folder that is not a repository it stays a plain
                      button: a `+` with one action is a button, not a menu. That
                      is `gitInfo…branch` again, the condition that already hides
                      the branch line, so the row learns nothing new. */}
                  {gitInfo?.[ws]?.branch ? (
                    <div
                      className="relative shrink-0"
                      /* Blur with a containment guard, NOT a `fixed inset-0`
                         click-catcher. The catcher is this app's majority idiom
                         and it is wrong HERE: browserCoverage judges candidates
                         by BOX, so a full-viewport catcher reads as covering
                         every embedded browser pane and blanks them for as long
                         as the menu is open. The tab strip's `+` avoids a
                         backdrop for exactly this reason, and it is safe because
                         the rows act on mousedown. */
                      onBlur={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setStartMenu(null);
                      }}
                    >
                      <button
                        type="button"
                        title="New session or worktree"
                        aria-haspopup="menu"
                        aria-expanded={startMenu === ws}
                        onClick={() => setStartMenu((m) => (m === ws ? null : ws))}
                        className="text-tangerine hover:text-tangerine-deep cursor-pointer font-black text-sm w-3 shrink-0"
                      >
                        +
                      </button>
                      {startMenu === ws && (
                        <div className="absolute hv-menu-in origin-top-right right-0 top-full z-50 mt-0.5 w-52 rounded-xl border-2 border-line bg-card shadow-sticker-lg p-1 flex flex-col">
                          <MenuItem
                            compact
                            label="New session"
                            hint={newSessionKey}
                            onPick={() => { setStartMenu(null); onNewSession(ws); }}
                          />
                          <MenuItem
                            compact
                            label="New worktree…"
                            hint={newWorktreeKey}
                            onPick={() => { setStartMenu(null); onNewWorktree?.(ws); }}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      title="New session"
                      onClick={() => onNewSession(ws)}
                      className="text-tangerine hover:text-tangerine-deep cursor-pointer font-black text-sm w-3 shrink-0"
                    >
                      +
                    </button>
                  )}
                </div>
                {/* §29 1b: the branch, on its own line under the name. Absent —
                    not greyed — when this folder is not a repository. */}
                {gitInfo?.[ws]?.branch && (
                  <button
                    type="button"
                    onClick={() => onBranchMenu?.(ws)}
                    className="ml-6 mb-0.5 flex items-center gap-1 text-[10px] text-ink-soft hover:text-ink cursor-pointer max-w-full"
                    title={`On branch ${gitInfo[ws].branch}${gitInfo[ws].changes !== null ? ` · ${gitInfo[ws].changes} changed` : ""}`}
                  >
                    <span aria-hidden>⎇</span>
                    <span className="truncate font-mono">{gitInfo[ws].branch}</span>
                    {gitInfo[ws].changes !== null && gitInfo[ws].changes! > 0 && (
                      <span className={gitInfo[ws].tint === "amber" ? "text-honey font-bold" : "text-leaf font-bold"}>
                        · {gitInfo[ws].changes} {gitInfo[ws].changes === 1 ? "change" : "changes"}
                      </span>
                    )}
                  </button>
                )}
                {!isCollapsed && (
                  // C2 (2026-09-10): the list reorders itself (a session moves
                  // to the top when you use it, §17), and a row teleporting
                  // past its neighbours is the one motion a static list cannot
                  // explain. FLIP moves each row from where it WAS.
                  <div ref={sessionListRef(ws)} className="ml-3 flex flex-col gap-0.5">
                    {wsSessions.length === 0 && (
                      <div className="text-xs text-ink-soft/70 px-2 py-0.5">
                        {q ? "No matching sessions." : "No sessions yet — hit + next to a workspace."}
                      </div>
                    )}
                    {wsSessions.map(renderSession)}
                  </div>
                )}
                {/* §17 round 30: a folded project still shows its pinned sessions — its
                    own and its worktrees' — so folding never hides the ones you chose. */}
                {isCollapsed && (() => {
                  const roots = new Set([ws, ...(worktrees?.[ws] ?? []).map((w) => w.path)]);
                  const pinned = visibleWhenFolded(holdOrder(sessions
                    .filter((s) => roots.has(s.workspaceId) && visible(s))
                    .sort(bySidebarOrder(live)), heldOrder));
                  return pinned.length > 0 && (
                    <div ref={sessionListRef(ws)} className="ml-3 flex flex-col gap-0.5">{pinned.map(renderSession)}</div>
                  );
                })()}
                {/* §29 worktrees — a second copy of this project on its own
                    branch. Absent entirely when there are none (§20: nothing
                    empty is drawn), and shown even while the project row is
                    collapsed would be wrong: these ARE part of the project. */}
                {!isCollapsed && (worktrees?.[ws]?.length ?? 0) > 0 && (
                  <div className="ml-3 mt-1.5">
                    <div className="px-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-soft">
                      Worktrees
                    </div>
                    {worktrees![ws].map((w) => {
                      const wtSessions = holdOrder(sessions
                        .filter((s) => s.workspaceId === w.path && visible(s))
                        .sort(bySidebarOrder(live)), heldOrder);
                      const wtCollapsed = collapsed.has(w.path) && !q;
                      return (
                        <div key={w.path} className={w.prunable ? "opacity-60" : undefined}>
                          <div className="group flex items-center gap-1 px-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => toggle(w.path)}
                              aria-expanded={!wtCollapsed}
                              title={wtCollapsed ? "Show its sessions" : "Hide its sessions"}
                              className="shrink-0 cursor-pointer text-ink-soft"
                            >
                              <Chevron open={!wtCollapsed} />
                            </button>
                            {/* A prunable row is the ONE row that cannot be
                                activated: its folder is gone, so making it the
                                active root would point every panel at nothing.
                                It offers the only thing that helps instead. */}
                            <button
                              type="button"
                              onClick={() => (w.prunable ? onCleanUp?.(ws) : onActivateRoot?.(w.path))}
                              aria-current={w.path === activeWs ? "true" : undefined}
                              title={
                                w.prunable
                                  ? `${w.path} — this folder is gone. Click to clean up.`
                                  : w.path === activeWs
                                    ? `${w.path} — showing`
                                    : w.path
                              }
                              className="flex-1 min-w-0 flex flex-col items-start text-left cursor-pointer"
                            >
                              <span
                                className={`truncate max-w-full text-xs font-bold ${
                                  w.path === activeWs ? "rounded bg-honey-soft px-0.5" : "text-ink-soft"
                                }`}
                              >
                                {basename(w.path)}
                              </span>
                              <span className="flex items-center gap-1 max-w-full text-[10px] text-ink-soft">
                                <span aria-hidden>⎇</span>
                                <span className="truncate font-mono">
                                  {w.branch ?? `(detached) ${w.head.slice(0, 7)}`}
                                </span>
                                {gitInfo?.[w.path]?.changes != null && gitInfo[w.path].changes! > 0 && (
                                  <span
                                    className={
                                      gitInfo[w.path].tint === "amber"
                                        ? "text-honey font-bold"
                                        : "text-leaf font-bold"
                                    }
                                  >
                                    · {gitInfo[w.path].changes}{" "}
                                    {gitInfo[w.path].changes === 1 ? "change" : "changes"}
                                  </span>
                                )}
                              </span>
                            </button>
                            {!w.prunable && (
                              <button
                                type="button"
                                title="New session"
                                onClick={() => onNewSession(w.path)}
                                className="text-tangerine hover:text-tangerine-deep cursor-pointer font-black text-sm w-3 shrink-0"
                              >
                                +
                              </button>
                            )}
                          </div>
                          {!wtCollapsed && wtSessions.length > 0 && (
                            <div className="ml-5 flex flex-col gap-0.5">{wtSessions.map(renderSession)}</div>
                          )}
                        </div>
                      );
                    })}
                    <div className="px-1.5 [&>details]:mt-1">
                      <HowItWorks copy="worktrees" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="text-xs font-bold text-ink-soft hover:text-ink cursor-pointer px-1.5 py-1.5"
            >
              {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
            </button>
          )}
        </div>

        {/* Round 11: the drag handle. It sits ON the border the user pointed at, and
            it is the only resizer in the app — hence hand-rolled rather than a dep.
            §7 round 12: only while the group is OPEN. Collapsed, there is nothing
            to size — a resize cursor on the edge of a single row is a control that
            promises something it cannot do. */}
        {/* Round 15: the app's two draggable dividers are now ONE control by feel —
            a 10px hit strip you grab, with a 5px tint centred in it that you see.
            Two jobs, two widths (App.tsx PaneDividers carries the same pair). The
            old 6px bar painted its whole height, which read as a fat bar and was
            still fiddly to catch.

            `-mb-1.5` is what puts it ON the line rather than above it. The strip
            is the last child of the TREE, and the visible rule is the footer's
            own `border-t-2` — so at rest the band ended exactly where the border
            began, and the hover tint appeared a clear 6px high, pointing at
            nothing. The negative margin pulls the footer up by 6px so the strip's
            centre and the border's centre coincide; `relative z-10` keeps the
            footer, which comes later in the DOM, from painting over it. */}
        {settingsOpen && (
          <div
            role="separator"
            aria-orientation="horizontal"
            title="Drag to resize"
            onMouseDown={startResize}
            onDoubleClick={() => setTreeFrac(AUTO)}
            className="group relative z-10 mt-auto -mb-1.5 h-2.5 shrink-0 cursor-row-resize flex items-center"
          >
            <div className="h-[5px] w-full bg-transparent group-hover:bg-tangerine/40 transition-colors" />
          </div>
        )}

        {/* Round 11 bounded this so ten nav rows could not squeeze the tree to its
            floor. §7 round 12: it now TAKES the leftover space (flex-1) instead of
            being content-sized. That is the reported "weird margin at the bottom":
            once the handle gave the tree an explicit height, nothing claimed the
            remainder, so the footer floated up and left dead space beneath it.
            The same rule is what pins the collapsed `Settings ›` row to the very
            bottom, with no extra case. */}
        <div
          className={`px-4 py-4 border-t-2 border-line min-h-0 flex flex-col ${
            sized ? "flex-1" : "max-h-[60%] mt-auto"
          }`}
        >
          <button
            type="button"
            onClick={onToggleSettingsOpen}
            aria-expanded={settingsOpen}
            className="w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-bold border-2 border-transparent hover:bg-card/70 cursor-pointer transition-colors"
          >
            <GearIcon />
            <span className="text-left">Settings</span>
            <Chevron open={settingsOpen} />
            <span className="flex-1" />
          </button>
          {settingsOpen && (
            <div className="mt-1 flex flex-col min-h-0 overflow-y-auto">
              {/* Pinned rows sit ABOVE every header, at the headers' own indent
                  so they read as top-level rather than as a group's first item.
                  Their font is the item font, so they are never mistaken for a
                  header either. */}
              {PINNED.map((n) => (
                <button
                  key={n.view}
                  type="button"
                  onClick={() => onNavigate(n.view)}
                  className={`w-full flex items-center gap-2.5 rounded-xl pl-5 pr-3.5 py-2 text-sm font-bold border-2 cursor-pointer transition-colors ${
                    view === n.view ? "bg-card border-line shadow-sticker" : "border-transparent hover:bg-card/70"
                  }`}
                >
                  <n.Icon />
                  <span className="flex-1 text-left">{n.label}</span>
                </button>
              ))}
              {GROUPS.map((g) => {
                const open = openGroups.has(g.id);
                return (
                  <div key={g.id}>
                    {/* A header TOGGLES. There is no page behind it — the human
                        altitude sits above the real names, never instead of
                        them, so a header is not a destination. */}
                    <button
                      type="button"
                      onClick={() => onToggleGroup(g.id)}
                      aria-expanded={open}
                      className="w-full flex items-center gap-2 rounded-xl pl-5 pr-3.5 py-2 text-[11px] font-bold uppercase tracking-widest text-ink-soft border-2 border-transparent hover:bg-card/70 cursor-pointer transition-colors"
                    >
                      <span className="flex-1 text-left">{g.label}</span>
                      <Chevron open={open} />
                    </button>
                    {/* C4 (2026-09-10): a group unfolds rather than snapping.
                        The four groups sit in a scroll region that is already
                        tight (§20 round 18 measured it), so a group opening
                        moves everything below it — which is exactly the case a
                        height reveal exists for. */}
                    <Unfold open={open}>
                      <div>
                    {NAV.filter((n) => n.group === g.id).map((n) => (
                        <button
                          key={n.view}
                          type="button"
                          onClick={() => onNavigate(n.view)}
                          className={`w-full flex items-center gap-2.5 rounded-xl pl-8 pr-3.5 py-2 text-sm font-bold border-2 cursor-pointer transition-colors ${
                            view === n.view ? "bg-card border-line shadow-sticker" : "border-transparent hover:bg-card/70"
                          }`}
                        >
                          <n.Icon />
                          <span className="flex-1 text-left">{n.label}</span>
                        </button>
                      ))}
                      </div>
                    </Unfold>
                  </div>
                );
              })}
              {/* Docs in the app: below the last group, at a group item's indent. Not a NAV screen. */}
              <button
                type="button"
                data-hv-guide-row
                onClick={() => onNavigate("guide")}
                className={`w-full flex items-center gap-2.5 rounded-xl pl-5 pr-3.5 py-2 mt-1 text-sm font-bold border-2 cursor-pointer transition-colors ${
                  view === "guide" ? "bg-card border-line shadow-sticker" : "border-transparent hover:bg-card/70"
                }`}
              >
                <GuideIcon />
                <span className="flex-1 text-left">{GUIDE_COPY.title}</span>
              </button>
            </div>
          )}
        </div>

        {/**
          * V2.C2: same warm dialog pattern as CompactDialog.
          *
          * Round 15: it asks the two-outcome question rather than only the
          * destructive one — the same shape §5 uses for removing a workspace,
          * because "get this out of my list" and "destroy this conversation" are
          * different wishes and the trash icon cannot tell which one you meant.
          * Archive leads: it is the reversible one.
          */}
        {confirmDelete && (
          <div className="hv-overlay fixed inset-0 flex items-center justify-center bg-scrim/40 px-6" onMouseDown={() => setConfirmDelete(null)}>
            <div
              className="hv-dialog-flow w-full max-w-md rounded-2xl bg-paper border-2 border-line-strong shadow-pop p-6"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {/* 2026-09-27: the SESSION is the headline, not the question — a user deleted the
                  running session believing it was the one below, and a small quoted title under
                  "Archive or delete?" was the only thing that could have told them. */}
              <h2 className="font-black text-xl break-words">&ldquo;{confirmDelete.title}&rdquo;</h2>
              <p className="text-sm text-ink-soft mt-1">
                {confirmDelete.archived ? "Restore or delete this session?" : "Archive or delete this session?"}
              </p>
              {busy[confirmDelete.id] && (
                <p className="mt-3 rounded-xl border-2 border-berry/60 bg-berry/10 text-berry font-bold text-sm px-3 py-2">
                  {RUNNING_DELETE_WARNING}
                </p>
              )}
              <ul className="mt-3 text-sm text-ink-soft space-y-1.5">
                <li>
                  <b className="text-ink">{confirmDelete.archived ? "Unarchive" : "Archive"}</b> —{" "}
                  {confirmDelete.archived
                    ? "put it back in the list. Nothing is lost."
                    : "hide it from the list. You can bring it back from “Show archived”."}
                </li>
                <li>
                  <b className="text-ink">Delete permanently</b> — the conversation, its session file and its sub-agent transcripts are gone for good.
                </li>
              </ul>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="rounded-xl border-2 border-line-strong text-ink-soft font-bold text-sm px-4 py-2 hover:bg-paper-deep/40 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onArchiveSession(confirmDelete.id, !confirmDelete.archived);
                    setConfirmDelete(null);
                  }}
                  className="rounded-xl border-2 border-line-strong bg-card text-ink font-bold text-sm px-4 py-2 shadow-sticker hover:bg-paper-deep/40 cursor-pointer"
                >
                  {confirmDelete.archived ? "Unarchive" : "Archive"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteSession(confirmDelete.id);
                    setConfirmDelete(null);
                  }}
                  className="rounded-xl bg-berry text-paper font-bold text-sm px-5 py-2 border-2 border-berry shadow-sticker hover:brightness-105 cursor-pointer"
                >
                  Delete permanently
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
