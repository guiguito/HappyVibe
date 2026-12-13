import { memo, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { docUrl, ERROR_GUIDE_LABEL } from "../docsLinks";
import { ToolCard, ToolIcon, type SessionLink, type ToolCardData } from "./ToolCard";
import { SESSION_TOOLS } from "../../../../pi-runtime/extensions/hv-sessions";
import { PlanCard, type PlanCardData } from "./PlanCard";
import { parseDocumentChips, splitMentionSegments, stripInjectedBlocks } from "../mentions";
import { documentFamily } from "../../../../pi-runtime/extensions/hv-document";
import { basename } from "../tabs";
import { ZoomableImage } from "./ZoomableImage";
import { BrandLogo } from "./BrandLogo";
import { formatDuration, timeagoLong } from "../timeago";
import { thinkingLabel } from "../thinkingLabel";
import { busyStatus, type Activity, type ToolDraft } from "../busyStatus";
import { toolLabel } from "../toolLabel";
import { FORK_MARKER_PREFIX, STARTED_MARKER_PREFIX, forkMarkerCopy, startedMarkerCopy } from "../fork";
import { GoTo } from "./GoTo";
import { railInset, railLeft } from "../runRail";
import { quotableSelection, toQuote } from "../quoteSelection";
import type { View } from "./Sidebar";

// Feedback round 3 #4: user messages longer than this render collapsed with a
// "Show more" toggle. ponytail: single char threshold ~ "10 pages"; tune if needed.
const LONG_MESSAGE_CHARS = 3000;

/** px-6, the chat column's own side padding — kept between text and the run rail. */
const GUTTER = 24;

/** Copy-to-clipboard button (feedback round 3 #9). Brief "Copied" ack. */
function CopyButton({ text, label }: { text: string; label: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      className="rounded-lg border-2 border-line bg-card p-1 text-ink-soft hover:text-ink hover:bg-paper-deep cursor-pointer shadow-sticker"
    >
      <ToolIcon kind={done ? "check" : "copy"} className="size-3.5" />
    </button>
  );
}

/** Rewind button (feedback round 3 #11) — only rendered when onRewind is wired. */
function RewindButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label="Rewind to this message"
      title="Rewind to this message — you choose whether files roll back too"
      onClick={onClick}
      className="rounded-lg border-2 border-line bg-card p-1 text-ink-soft hover:text-ink hover:bg-paper-deep cursor-pointer shadow-sticker"
    >
      <ToolIcon kind="rewind" className="size-3.5" />
    </button>
  );
}

/** §17 round 28: Fork from a message — only rendered on a bubble Pi has confirmed (`piTs`). */
function ForkButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label="Fork from here"
      title="Fork from here — a new session with everything before this message"
      onClick={onClick}
      className="rounded-lg border-2 border-line bg-card p-1 text-ink-soft hover:text-ink hover:bg-paper-deep cursor-pointer shadow-sticker"
    >
      <ToolIcon kind="fork" className="size-3.5" />
    </button>
  );
}

// Perf: `id` is a stable key assigned at append time (see App.appendItem). Keying
// on it instead of the array index lets React.memo skip re-parsing committed
// markdown when new items arrive or the live streaming bubble updates.
// A7 (Animations round, 2026-09-10): `live` is stamped by App's `appendItem`
// and by nothing else — restore and "Show earlier messages" leave it absent, so
// reopening a session and expanding a compaction boundary both paint at once
// instead of animating hundreds of nodes.
export type TranscriptItem = { id?: number; live?: true } & (
  // W2.1: `images` = data URLs of attached images (user bubbles only).
  // §9 round 9: `outOfContext` marks an item loaded from BELOW the compaction
  // boundary — visible, but not something the agent can still see.
  // §24: `promptTemplate` marks a user message that Pi produced by expanding a prompt
  // template. `text` is the EXPANSION (it is what the model received and what
  // the session file stores); `promptTemplate.typed` is the `/review src/foo.ts` the
  // user actually wrote, which Pi keeps nowhere — the bridge pairs the two off
  // its input/before_agent_start hooks. Present → the bubble leads with the
  // typed form and discloses the expansion; absent → today's plain bubble.
  | {
      kind: "user" | "assistant";
      text: string;
      images?: string[];
      /** §7 round 12: images existed but exceeded the restore payload budget. */
      imagesDropped?: boolean;
      outOfContext?: boolean;
      promptTemplate?: { typed: string };
      /** Round 27: the send that drew this bubble, so a queued or refused send can take it back. */
      sendId?: number;
      /** Round 15: epoch ms. Live items are stamped at commit, restored ones
          come from the session file. Absent on pre-round-15 live items, which
          simply render no time rather than a guess. */
      ts?: number;
      /** Round 15: assistant only, and only on a turn's LAST bubble — how long
          the turn took, from the user message that started it. */
      turnMs?: number;
      /** §17 round 28: Pi's own `message.timestamp` for this user message — from the
          user-role `message_end` live, from the session file on restore. Main finds a
          fork's entry by it, so Fork is offered only once it is known. */
      piTs?: number;
      /** §17 round 28: a bubble the app drew that is not a Pi user message (the askUser
          answers summary) — never stamped, so never forkable. */
      synthetic?: boolean;
      /**
       * §31: documents attached to THIS message, for the live path only.
       *
       * The bubble is appended from the text the user TYPED, while the
       * `<document>` blocks are assembled main-side — so live there is nothing
       * in `text` to parse, and a restored message has only the file. The chip
       * therefore reads this when present and falls back to the block headers,
       * which is what makes both paths show the same thing.
       */
      documents?: Array<{ path: string; format: string }>;
    }
  | { kind: "tool"; card: ToolCardData; outOfContext?: boolean }
  // §23: the plan-ready card (read from the workspace plan file).
  | { kind: "plan"; card: PlanCardData }
  // B2: provider errors / session crashes as first-class transcript items.
  // `detail` is verbatim machine output (a dead child's stderr tail) — shown
  // monospace with its newlines, where `hint` is prose we wrote.
  | { kind: "error"; text: string; retriable?: boolean; hint?: string; retryLabel?: string; detail?: string; doc?: { slug: string; anchor?: string }; action?: "compact" }
  // A neutral, warm status line (not an error). `pending` shows an ongoing
  // spinner (e.g. "Compacting context…") that resolves in place on completion.
  // `title` is hover-only detail that must NOT widen the pill — round 16: the
  // provider's error message lives here, not in `text`.
  | { kind: "notice"; text: string; pending?: boolean; title?: string; goTo?: View }
  // §7 round 16: the agent's own reasoning. Collapsed by default and
  // re-collapsed on every send — the flow still reads as high-level working
  // state, and the reasoning is one click away for the turn you care about.
  | { kind: "thinking"; text: string; ts?: number; ms?: number }
  // §9 round 9: the compaction boundary. Everything ABOVE it is out of the
  // agent's context; `loaded` flips once the user pulls that history in.
  | { kind: "boundary"; compactions: number; reason: string | null; loaded: boolean }
  // §17 round 28: where a forked or duplicated session's own history starts. Built on
  // reopen from `meta.forkedFrom`; the original's title is resolved at render (it can be
  // renamed or deleted after the fork).
  // §17 round 30: `started` = the same marker on a session a session tool started ("Started from").
  | { kind: "forkMarker"; fromId: string; started?: true }
);

/** §17 round 28: the original of a forked session — its CURRENT title (null = deleted) and how to open it. */
export type ForkOrigin = { title: string | null; onOpen?: () => void };

/**
 * What the boundary bubble says. The reason matters because Pi's
 * auto-compaction is ON by default: a compaction the user never asked for has
 * to read as not-their-doing. An unknown reason (any session compacted before we
 * started logging it) states the plain fact instead of inventing one.
 */
export function boundaryLabel(compactions: number, reason: string | null): string {
  const base = "Earlier messages were compacted into a summary";
  const why =
    reason === "manual" ? `${base} — you asked for this one.`
    : reason === "threshold" ? `${base} — automatically, when the context filled up.`
    : reason === "overflow" ? `${base} — automatically, when the context overflowed.`
    : `${base}.`;
  return compactions > 1 ? `${why} ${compactions} compactions in this session.` : why;
}

/**
 * Round 15 — when a message was sent, and how long its turn took.
 *
 * Relative on the face, exact in the tooltip: "3h ago" is what you want while
 * scanning, the wall-clock time is what you want when you are reconciling a
 * transcript against something else. Rendered ALWAYS (not on hover) — a
 * timestamp you have to hover for is one you cannot scan, which is the whole
 * point of having it. It sits in the same row as the hover controls, so it
 * costs no extra vertical space.
 */
function Stamp({ ts, turnMs, tone }: { ts?: number; turnMs?: number; tone: string }): React.JSX.Element | null {
  if (ts == null && turnMs == null) return null;
  return (
    <span className={`text-[10px] tabular-nums ${tone}`} title={ts != null ? new Date(ts).toLocaleString() : undefined}>
      {ts != null && timeagoLong(ts)}
      {ts != null && turnMs != null && " · "}
      {turnMs != null && (
        <span title={`This turn took ${formatDuration(turnMs)}`}>{formatDuration(turnMs)}</span>
      )}
    </span>
  );
}

/**
 * §7 round 16 — a thinking item's key carries the send counter, so sending
 * remounts it and any block the user opened closes again.
 *
 * ONLY thinking items: folding the nonce into every key would remount the
 * whole transcript on every send, throwing away each card's own open/closed
 * state and re-parsing every message's markdown.
 */
function thinkingKey(it: TranscriptItem, i: number, nonce?: number): string | number {
  return it.kind === "thinking" ? `${it.id ?? i}-${nonce ?? 0}` : (it.id ?? i);
}

/**
 * §7 round 16 — the agent's reasoning. §7 round 24 corrected two things.
 *
 * 1. It renders MARKDOWN. The model writes `**Recommending X**` and the plain
 *    `whitespace-pre-wrap` showed the asterisks. Same ReactMarkdown + remarkGfm
 *    + MD_COMPONENTS as the answer bubble, so the two cannot drift.
 * 2. The label is quiet and subordinate to the answer, never in the agent
 *    label's own uppercase treatment.
 * 3. Round 24: it starts CLOSED even while live. Round 16's decision always
 *    said "collapsed by default … live text is streamed only into an expanded
 *    block"; `useState(!!live)` quietly did the opposite for a whole round, and
 *    the flow stopped reading as high-level working state — which was the
 *    entire safety of showing reasoning at all.
 * 4. Round 24: the label says what is happening instead of showing it —
 *    "Thinking" plus three dots while it streams, "Thought for 12s" after. A
 *    RESTORED block has no measurable duration and says a bare "Thought"
 *    rather than inventing one.
 *
 * Expanding mid-stream still streams into the open block: `text` keeps
 * arriving either way, the block simply does not open itself.
 */
function ThinkingBlock({ text, live, ms }: { text: string; live?: boolean; ms?: number }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className="self-start max-w-chat w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={open ? "Hide the agent's reasoning" : "Show the agent's reasoning for this turn"}
        className="flex items-center gap-1.5 text-[11px] font-medium text-ink-soft/60 hover:text-ink-soft cursor-pointer"
      >
        <span className={`transition-transform ${open ? "rotate-90" : ""}`}>›</span>
        {/* ONE flex item, so the button's `gap-1.5` cannot open a space between
            the word and its own ellipsis — "Thinking…", not "Thinking  …". */}
        <span>
          {thinkingLabel({ live, ms })}
          {live && (
            // Real period characters, inheriting the label's own font and size
            // — not drawn circles, which read as a status light rather than as
            // a sentence still being written.
            <span className="hv-dots" aria-hidden>
              <span>.</span>
              <span>.</span>
              <span>.</span>
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="md md-quiet mt-1 text-ink-soft break-words max-h-64 overflow-y-auto">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{text}</ReactMarkdown>
        </div>
      )}
    </div>
  );
}

// Perf: memoized so a committed assistant message only re-parses markdown when
// its own props change — not on every delta of the live streaming bubble.
const MessageItem = memo(function MessageItem({
  it,
  onRetry,
  onOpenDoc,
  onCompactAction,
  workspace,
  sessionId,
  onOpenFile,
  onRewind,
  onFork,
  onLoadEarlier,
  forkOrigin,
  sessionLink,
}: {
  it: TranscriptItem;
  onRetry?: () => void;
  /** Docs in the app (2026-09-29): opens a guide page from an error card that carries a `doc`. */
  onOpenDoc?: (url: string) => void;
  /** An error card's "Compact now…" — opens the same confirm the context panel uses. */
  onCompactAction?: () => void;
  /** W2.2: session workspace + open-in-editor for clickable card paths. */
  workspace?: string | null;
  /** §12 (2026-08-30): the session a card belongs to. Only the subagent card
      uses it — it inspects a finished child by asyncId, and inspection is
      session-scoped. Threaded exactly like `workspace`. */
  sessionId?: string | null;
  onOpenFile?: (relPath: string) => void;
  /** Round 3 #11: rewind to a user message (only wired for user items). */
  onRewind?: (it: TranscriptItem) => void;
  /** §17 round 28: fork from a user message. */
  onFork?: (it: TranscriptItem) => void;
  /** §9 round 9: pull in the pre-compaction history (display only). */
  onLoadEarlier?: () => void;
  forkOrigin?: ForkOrigin;
  /** §17 round 30: the Open ‹title› button on session-tool cards. */
  sessionLink?: SessionLink;
}): React.JSX.Element {
  if (it.kind === "forkMarker") {
    // Same pill as the compaction boundary: both say "the history above came from elsewhere".
    const title = forkOrigin?.title ?? null;
    return (
      <div className="flex items-center gap-2.5 self-center rounded-full border-2 border-plum/50 bg-plum-soft px-3.5 py-1.5 text-xs font-semibold text-ink-soft shadow-sticker">
        <span className="size-2 rounded-full bg-plum shrink-0" />
        {title != null && forkOrigin?.onOpen ? (
          <span className="text-center">
            {it.started ? STARTED_MARKER_PREFIX : FORK_MARKER_PREFIX}{" "}
            <button type="button" onClick={forkOrigin.onOpen} className="underline underline-offset-2 hover:text-ink cursor-pointer">
              {title}
            </button>
          </span>
        ) : (
          <span className="text-center">{it.started ? startedMarkerCopy(title) : forkMarkerCopy(title)}</span>
        )}
      </div>
    );
  }
  if (it.kind === "boundary") {
    return (
      <div className="flex flex-col items-center gap-2 self-center">
        <div className="flex items-center gap-2.5 rounded-full border-2 border-plum/50 bg-plum-soft px-3.5 py-1.5 text-xs font-semibold text-ink-soft shadow-sticker">
          <span className="size-2 rounded-full bg-plum shrink-0" />
          <span className="text-center">{boundaryLabel(it.compactions, it.reason)}</span>
        </div>
        {/* Display only: this never re-enters the model's context, so it needs
            no warning and nothing about it is irreversible. */}
        {!it.loaded && onLoadEarlier && (
          <button
            type="button"
            onClick={onLoadEarlier}
            title="Show the messages from before this compaction. They stay out of the agent's context."
            className="rounded-lg border-2 border-line bg-card px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:text-ink hover:bg-paper-deep cursor-pointer shadow-sticker"
          >
            Load earlier messages
          </button>
        )}
      </div>
    );
  }
  if (it.kind === "tool")
    return <ToolCard card={it.card} workspace={workspace} sessionId={sessionId} onOpenFile={onOpenFile} onOpenOriginal={forkOrigin?.onOpen} sessionLink={sessionLink} />;
  if (it.kind === "plan") return <PlanCard card={it.card} onOpenFile={onOpenFile} />;
  if (it.kind === "error") {
    return (
      <div className="flex items-start gap-3 rounded-xl border-2 border-berry/50 bg-berry-soft px-3.5 py-2.5 shadow-sticker">
        <span className="size-2.5 rounded-full bg-berry shrink-0 mt-1.5" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-berry break-words">{it.text}</div>
          {/* The hint says what to DO; the raw provider text stays visible above
              it so a bug report is still actionable. */}
          {it.hint && <div className="text-xs text-berry/80 mt-0.5 break-words">{it.hint}</div>}
          {/* Docs in the app: only where a guide page explains the fix (providerError.ts decides). */}
          {it.doc && onOpenDoc && (
            <button
              type="button"
              onClick={() => onOpenDoc(docUrl(it.doc!.slug, it.doc!.anchor))}
              className="mt-1 text-xs font-bold text-berry underline underline-offset-2 hover:brightness-110 cursor-pointer"
            >
              {ERROR_GUIDE_LABEL}
            </button>
          )}
          {/* Round 12: the child's own last words. A code-1 banner with the
              explanation sitting in a console nobody is watching is the same
              class of dishonesty as an unlabelled token estimate. */}
          {it.detail && (
            <pre className="mt-1.5 max-h-40 overflow-auto rounded-lg bg-berry/10 px-2 py-1.5 text-[11px] leading-snug font-mono text-berry/90 whitespace-pre-wrap break-words">
              {it.detail}
            </pre>
          )}
        </div>
        {it.action === "compact" && onCompactAction && (
          <button
            type="button"
            onClick={onCompactAction}
            className="shrink-0 rounded-lg bg-berry text-paper font-bold text-xs px-3 py-1.5 border-2 border-berry hover:brightness-110 cursor-pointer"
          >
            Compact now…
          </button>
        )}
        {it.retriable && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded-lg bg-berry text-paper font-bold text-xs px-3 py-1.5 border-2 border-berry hover:brightness-110 cursor-pointer"
          >
            {it.retryLabel ?? "Restart & resend"}
          </button>
        )}
      </div>
    );
  }
  if (it.kind === "thinking") return <ThinkingBlock text={it.text} ms={it.ms} />;
  if (it.kind === "notice") {
    return (
      <div
        title={it.title}
        // Round 16: max-w + truncate is the STRUCTURAL guard — the text is
        // already short, and this is what stops a future notice re-exploding it.
        // A linked notice (§22's third) is a sentence plus a page: it wraps instead of truncating.
        className={`flex items-center gap-2.5 self-center max-w-md ${it.goTo ? "rounded-2xl" : "rounded-full"} border-2 border-line bg-card px-3.5 py-1.5 text-xs font-semibold text-ink-soft shadow-sticker`}
      >
        {it.pending ? (
          <span className="size-2 rounded-full bg-honey animate-pulse shrink-0" />
        ) : (
          <span className="size-2 rounded-full bg-leaf shrink-0" />
        )}
        {it.goTo ? (
          <span>
            {it.text} <GoTo view={it.goTo} />
          </span>
        ) : (
          <span className="truncate">{it.text}</span>
        )}
      </div>
    );
  }
  if (it.kind === "assistant") {
    return (
      <div className="group">
        <AssistantBubble text={it.text} />
        <div className="flex items-center gap-2 mt-1">
          {/* The duration lives on the turn's LAST bubble (main decides which),
              so a multi-bubble answer shows one number, not a running total. */}
          <Stamp turnMs={it.turnMs} tone="text-ink-soft/70" />
          <span className="opacity-0 group-hover:opacity-100 transition-opacity">
            <CopyButton text={it.text} label="Copy answer" />
          </span>
        </div>
      </div>
    );
  }
  // Out-of-context items get no rewind: rewind truncates Pi's LIVE context, and
  // these are already outside it — the button would promise something it cannot do.
  // Fork follows the same rule: its entry would sit above the compaction boundary.
  return (
    <UserBubble
      it={it}
      onRewind={it.outOfContext ? undefined : onRewind}
      onFork={it.outOfContext ? undefined : onFork}
    />
  );
});

/** User message bubble: zoomable images, long-message collapse (#4),
    per-message copy (#9) and optional rewind (#11). */
function UserBubble({
  it,
  onRewind,
  onFork,
}: {
  it: TranscriptItem;
  onRewind?: (it: TranscriptItem) => void;
  onFork?: (it: TranscriptItem) => void;
}): React.JSX.Element {
  // F3: strip the hidden @file context blocks so the bubble (and copy/search)
  // shows only what the user wrote; @tokens render as chips.
  const raw = "text" in it ? it.text : "";
  const text = stripInjectedBlocks(raw);
  // §31: the documents this message carried, read back off the block headers.
  // ONE path for live and restored: live, the renderer never saw the chips main
  // built; restored, only the session file exists. The header answers both.
  const docChips = ("documents" in it && it.documents?.length ? it.documents : parseDocumentChips(raw));
  const images = "images" in it ? it.images : undefined;
  const [expanded, setExpanded] = useState(false);
  // §24: a promptTemplate invocation is exactly the disclosure this bubble already
  // implements — lead with the short form, reveal the long one — so it reuses
  // the collapse rather than adding a second widget. The only differences are
  // that the trigger is the invocation rather than a length threshold, and that
  // the expansion starts hidden however short it is (the user typed six
  // characters; a wall of generated prompt is never the honest default).
  const promptTemplate = "promptTemplate" in it ? it.promptTemplate : undefined;
  const long = promptTemplate ? true : text.length > LONG_MESSAGE_CHARS;
  const collapsed = long && !expanded;
  return (
    <div className="self-end max-w-[85%] group">
      <div className="bg-tangerine-soft text-ink rounded-2xl rounded-br-md px-4 py-2.5 shadow-sticker border-2 border-tangerine whitespace-pre-wrap text-[0.95rem]">
        {/* W2.1: attached images ride the same bubble; click to zoom (#6). */}
        {images && images.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {images.map((src, i) => (
              <ZoomableImage key={i} src={src} />
            ))}
          </div>
        )}
        {/* §31: a document rides as a chip, never as its Markdown. The user
            attached a file; the wall of converted text is for the model. */}
        {docChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {docChips.map((d, i) => (
              <span
                key={`${d.path}-${i}`}
                className="rounded-md bg-tangerine/15 px-1.5 py-0.5 text-xs font-semibold"
                title={d.path}
              >
                {basename(d.path)} · {documentFamily(d.format)}
              </span>
            ))}
          </div>
        )}
        {/* §7 round 12: the restore budget is a NAMED ceiling, not a silent
            truncation — a picture the user sent must not just be missing. */}
        {"imagesDropped" in it && it.imagesDropped && (
          <div className="mb-2 text-[11px] font-semibold text-ink/70">image not shown (too large to restore)</div>
        )}
        {/* §24: the promptTemplate header. Monospace because it is something the user
            typed verbatim, and it stays visible whether or not the expansion is. */}
        {promptTemplate && (
          <div className="flex items-center gap-2 font-mono text-sm font-bold">
            {/* Stripped again here because a RESTORED item carries main's raw
                `typed`, which still holds the appended @file blocks. */}
            <span className="rounded-md bg-tangerine/15 px-1.5 py-0.5">{stripInjectedBlocks(promptTemplate.typed).trim()}</span>
          </div>
        )}
        <div
          className={
            collapsed
              ? promptTemplate ? "hidden" : "relative max-h-64 overflow-hidden"
              : promptTemplate ? "mt-2 border-t-2 border-paper/25 pt-2 text-[0.85rem] text-paper/90" : undefined
          }
        >
          {splitMentionSegments(text).map((seg, i) =>
            seg.kind === "mention" ? (
              <span key={i} className="rounded-md bg-tangerine/15 px-1 font-semibold">{seg.value}</span>
            ) : (
              <span key={i}>{seg.value}</span>
            ),
          )}
          {collapsed && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-tangerine-soft" />
          )}
        </div>
        {long && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 text-[11px] font-bold text-ink hover:text-tangerine-deep underline cursor-pointer"
          >
            {/* §24: name what is hidden. "Show more" would imply the rest of
                something the user wrote — this is a prompt they never saw. */}
            {promptTemplate
              ? expanded ? "Hide the expanded prompt" : "Show the expanded prompt"
              : expanded ? "Show less" : "Show more"}
          </button>
        )}
      </div>
      {/* The stamp sits at the bubble's OUTER edge, controls inboard — so it
          lines up with the right edge of the bubble above it rather than
          floating in the middle of the row. The assistant side already reads
          this way for free: its row is left-aligned, so its outer edge is the
          left one and the stamp is already first there. */}
      <div className="flex items-center justify-end gap-1.5 mt-1">
        <span className="flex gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <CopyButton text={text} label="Copy message" />
          {onRewind && <RewindButton onClick={() => onRewind(it)} />}
          {"piTs" in it && onFork && it.piTs != null && <ForkButton onClick={() => onFork(it)} />}
        </span>
        {/* Same `in` narrowing the rest of this component uses — `it` is the
            whole union here, and only the message member carries a stamp. */}
        <Stamp ts={"ts" in it ? it.ts : undefined} tone="text-ink-soft/70" />
      </div>
    </div>
  );
}

// The assistant bubble is shared by committed messages and the live streaming
// bubble so their rendering (and markdown) stays byte-identical.
/** Code-block wrapper with a hover copy button (feedback round 3 #12).
    Overrides react-markdown's `pre` renderer; reads the rendered text so we
    don't have to walk the markdown children. */
function PreBlock(props: React.HTMLAttributes<HTMLPreElement>): React.JSX.Element {
  const ref = useRef<HTMLPreElement>(null);
  const [done, setDone] = useState(false);
  return (
    <div className="relative group/code">
      <pre ref={ref} {...props} />
      <button
        type="button"
        aria-label="Copy code"
        title="Copy code"
        onClick={() => {
          void navigator.clipboard.writeText(ref.current?.innerText ?? "");
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }}
        className="absolute top-2 right-2 rounded-md border border-line bg-card p-1 text-ink-soft hover:text-ink opacity-0 group-hover/code:opacity-100 transition-opacity cursor-pointer"
      >
        <ToolIcon kind={done ? "check" : "copy"} className="size-3.5" />
      </button>
    </div>
  );
}

const MD_COMPONENTS = { pre: PreBlock };

/**
 * True when the viewport sits within `slack` px of the bottom. Streaming follows
 * the transcript only while this holds, so scrolling up during a response is not
 * undone on the next animation frame.
 */
export function isNearBottom(
  el: { scrollTop: number; scrollHeight: number; clientHeight: number },
  slack = 120,
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= slack;
}

/** Overlay scrollbars take no layout width, so the strip is measured inward from the right edge. */
const SCROLLBAR_ZONE = 16;
export function isScrollbarHit(offsetX: number, clientWidth: number): boolean {
  return offsetX >= clientWidth - SCROLLBAR_ZONE;
}

/** Round 31: the only signals that stop the follow — real user input, never a scroll event. */
export function isUnfollowIntent(e: {
  type: string;
  deltaY?: number;
  ctrlKey?: boolean;
  /** wheel: a card's own scroller between the target and the transcript can still scroll up. */
  nestedScrollsUp?: boolean;
  key?: string;
  targetIsEditable?: boolean;
  /** pointerdown: on the scroll box's scrollbar strip, not its content or margin. */
  onScrollbar?: boolean;
  /** scroll: scrollTop went down (towards the top of the transcript). */
  movedUp?: boolean;
  /** scroll: a primary-button or touch pointer is held down inside the box. */
  pointerHeld?: boolean;
}): boolean {
  // A scroll is the browser's unless a pointer is held in the box: then an upward
  // one is drag-select autoscroll or a touch pan — the user reading back.
  if (e.type === "scroll") return !!e.movedUp && !!e.pointerHeld;
  if (e.type === "wheel") return (e.deltaY ?? 0) < 0 && !e.ctrlKey && !e.nestedScrollsUp;
  if (e.type === "keydown") return !e.targetIsEditable && (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Home");
  if (e.type === "pointerdown") return !!e.onScrollbar;
  return false;
}

/**
 * Round 31: how long after a pointerdown in the column growth counts as the user's
 * (a card they clicked open) and is not re-pinned — a click-to-expand that lands
 * the view on the diff's tail hides what was just opened. 400 ms covers a click
 * plus the card's expand render; agent growth outside that window still pins.
 */
export const USER_GROWTH_MS = 400;
export function shouldPin(follow: boolean, now: number, lastUserPointer: number): boolean {
  return follow && now - lastUserPointer >= USER_GROWTH_MS;
}

/** Round 31: the scroll box the user last pressed in. All chat tabs stay mounted, so
 *  a key with focus on the body belongs to this one transcript, not to every one. */
let lastPointerBox: HTMLElement | null = null;

/**
 * Round 31 — the whole follow decision. Intent clears it; a scroll event re-latches
 * only when it moved DOWN to near the bottom (anchoring phantoms and wheel-ups move
 * up), and clears it only when it moved UP under a held pointer; growth ("resize")
 * never changes it.
 */
export function followAfter(
  follow: boolean,
  e: Parameters<typeof isUnfollowIntent>[0] & { movedDown?: boolean; nearBottom?: boolean },
): boolean {
  if (isUnfollowIntent(e)) return false;
  if (e.type === "scroll" && e.movedDown && e.nearBottom) return true;
  return follow;
}

/**
 * Round 15 — how many trailing items a long transcript renders at rest.
 *
 * 50 is roughly two screens on a tall window, so the disclosure is never the
 * first thing you see, and it is far below the ~300-item sessions that made
 * reopening feel heavy.
 */
export const TAIL_SIZE = 50;

/**
 * The items to mount, plus how many are being held back.
 *
 * `searching` MUST win: in-conversation search walks the rendered DOM, so an
 * unmounted item is an item search cannot find — a collapsed tail would make
 * the `n / total` counter quietly wrong rather than merely incomplete.
 * `expanded` is the user having asked for the rest.
 */
export function visibleTail(
  items: TranscriptItem[],
  expanded: boolean,
  searching: boolean,
  tail = TAIL_SIZE,
): { shown: TranscriptItem[]; hiddenCount: number } {
  if (expanded || searching || items.length <= tail) return { shown: items, hiddenCount: 0 };
  return { shown: items.slice(items.length - tail), hiddenCount: items.length - tail };
}

export function AssistantBubble({ text }: { text: string }): React.JSX.Element {
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-widest text-tangerine mb-1">agent</div>
      <div className="md">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{text}</ReactMarkdown>
      </div>
    </div>
  );
}

export function Transcript({
  items,
  busy,
  streaming,
  header,
  rail,
  onRetry,
  onOpenDoc,
  onCompactAction,
  workspace,
  sessionId,
  onOpenFile,
  onRewind,
  onFork,
  onQuote,
  searchQuery,
  searchActiveIndex,
  onSearchTotal,
  onLoadEarlier,
  forkOrigin,
  sessionLink,
  startedFrom,
  scrollNonce,
  collapseNonce,
  thinking,
  toolDraft,
  activity,
  promptWaiting,
}: {
  items: TranscriptItem[];
  busy: boolean;
  /** Perf: in-progress assistant text, rendered as one live bubble outside `items`. */
  streaming?: string;
  /** V2.C1: what pins at the top of the chat, above the column — the runs that
      need attention (§12). Wrapped here in a sticky box padded like the column. */
  header?: React.ReactNode;
  /** Round 31 (§12): the run rail — a column of circles pinned at the scroll
      box's left edge, outside the chat column. Present only while runs exist. */
  rail?: React.ReactNode;
  onRetry?: () => void;
  /** Docs in the app (2026-09-29): opens a guide page from an error card that carries a `doc`. */
  onOpenDoc?: (url: string) => void;
  /** An error card's "Compact now…" — opens the same confirm the context panel uses. */
  onCompactAction?: () => void;
  /** W2.2: session workspace + open-in-editor for clickable card paths. */
  workspace?: string | null;
  /** §12 (2026-08-30): the session a card belongs to. Only the subagent card
      uses it — it inspects a finished child by asyncId, and inspection is
      session-scoped. Threaded exactly like `workspace`. */
  sessionId?: string | null;
  onOpenFile?: (relPath: string) => void;
  /** Round 3 #11: rewind a user message (removes everything after + re-edits). */
  onRewind?: (it: TranscriptItem) => void;
  /** §17 round 28: fork from a user message into a new session. */
  onFork?: (it: TranscriptItem) => void;
  /** Round 31: the "Add to message" bubble over a selection — receives the Markdown quote. */
  onQuote?: (quote: string) => void;
  /** Round 4 #1: in-conversation search — highlight matches (not filter). */
  searchQuery?: string;
  searchActiveIndex?: number;
  onSearchTotal?: (n: number) => void;
  /** §9 round 9: pull in the pre-compaction history (display only). */
  onLoadEarlier?: () => void;
  /** §17 round 28: what the "Forked from" marker names and opens. */
  forkOrigin?: ForkOrigin;
  /** §17 round 30: resolves a session-tool card's target for its Open button. */
  sessionLink?: SessionLink;
  /** §17 round 30: the session that started this one — the "Started from" marker at the very top.
   *  A prop, not an item: a session the app followed live was never rebuilt from its file. */
  startedFrom?: ForkOrigin;
  /**
   * Round 15: bumped by the composer on send. A send is the user SAYING they
   * are at the end, so it scrolls unconditionally — unlike the stream, which
   * must not yank a reader who has scrolled up.
   */
  scrollNonce?: number;
  /** §7 round 16: bumped on send; folded into a thinking item's key so an
      expanded block closes again. Nothing else remounts. */
  collapseNonce?: number;
  /** §7 round 16: the LIVE reasoning, outside `items` for the same perf reason
      the streaming answer is — see App's thinkRef. Rendered expanded above the
      answer bubble; App commits it into `items` at the next action. */
  thinking?: string;
  /** §7 round 25: the busy status line's inputs (App's toolDraftRef / activityRef / pending count). */
  toolDraft?: ToolDraft;
  activity?: Activity;
  promptWaiting?: boolean;
}): React.JSX.Element {
  const bottom = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /**
   * Whether to keep following the transcript. Only the USER clears it
   * (`isUnfollowIntent`: wheel up, a reading-back key, the scrollbar); any
   * near-bottom scroll re-latches it, and while it is on a ResizeObserver keeps
   * the bottom in view as the column grows.
   *
   * Never from a scroll EVENT or from geometry: the browser fires scroll events
   * nobody made (scroll anchoring when the 50-item tail drops an item), and
   * measured after a commit the card just appended reads like a scroll-up.
   */
  const follow = useRef(true);

  /**
   * §7 round 24 — the same flag, mirrored into state so the view can say so.
   *
   * The ref stays the source of truth: the scroll effect below reads it
   * synchronously on every commit, and a state read there would be a frame
   * stale — which is the exact bug round 11 spent a round removing. This only
   * ever renders on a CHANGE, so a scroll-event storm costs nothing.
   */
  const [following, setFollowing] = useState(true);
  const setFollow = (v: boolean): void => {
    follow.current = v;
    setFollowing((p) => (p === v ? p : v));
  };
  const jumpToLatest = (): void => {
    setFollow(true);
    bottom.current?.scrollIntoView({ block: "end" });
  };

  // A scroll event may be the browser's (anchoring), so on its own it only
  // re-latches; it stops the follow only when it moved up under a held pointer.
  const lastTop = useRef(0);
  const pointerHeld = useRef(false);
  const lastUserPointer = useRef(-Infinity);
  const onScroll = (): void => {
    const box = scrollRef.current;
    if (!box) return;
    const movedDown = box.scrollTop > lastTop.current;
    const movedUp = box.scrollTop < lastTop.current;
    lastTop.current = box.scrollTop;
    setFollow(followAfter(follow.current, { type: "scroll", movedDown, movedUp, pointerHeld: pointerHeld.current, nearBottom: isNearBottom(box) }));
    setQuote((q) => (q ? locateQuote() : q));
  };

  useEffect(() => {
    if (!follow.current) return;
    bottom.current?.scrollIntoView({ block: "end" });
    // §7 round 16: `thinking` belongs here for the same reason `streaming` does
    // — the live reasoning renders OUTSIDE `items`, so without it the effect
    // never re-runs while a long think grows the container, and the view stops
    // following until the block commits. Reported as "autoscroll does not work
    // anymore after a thinking block collapses".
  }, [items, busy, streaming, thinking]);

  // Growth the items effect cannot see (images loading, a card expanding, code
  // highlighting) still keeps the bottom in view while following — except growth
  // just after a click in the column, which is the user opening a card. A callback ref:
  // the column is absent in an empty session and mounts later.
  const ro = useRef<ResizeObserver | null>(null);
  const colEl = useRef<HTMLDivElement | null>(null);
  const column = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    colEl.current = el;
    if (!el) return;
    ro.current = new ResizeObserver(() => {
      if (shouldPin(follow.current, performance.now(), lastUserPointer.current)) bottom.current?.scrollIntoView({ block: "end" });
      // Density changes the column's width without touching the pane's.
      measureRail();
    });
    ro.current.observe(el);
    measureRail();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- measureRail reads refs only
  }, []);

  // Round 31 (§12): the rail sits right beside the centred column (`railLeft`); a
  // margin too narrow for it pads the column (and the header) by what it lacks
  // (`railInset`), on top of px-6's own gutter, so text stays 24px clear of a
  // circle. `--hv-pane-w` is the width from the rail's left edge to the pane's
  // right edge: it caps the card a circle opens, so the card can't spill out.
  const railBox = useRef<HTMLDivElement | null>(null);
  const [railGeom, setRailGeom] = useState({ inset: 0, left: 0, paneW: 0 });
  const measureRail = (): void => {
    const box = scrollRef.current;
    const col = colEl.current;
    if (!box || !col) return;
    if (!box.clientWidth) return; // a hidden tab (display:none) measures 0 — keep the last geometry
    const railW = railBox.current?.offsetWidth ?? 0;
    const inset = railInset(box.clientWidth, col.offsetWidth, railW, railBox.current !== null);
    const left = railBox.current ? railLeft(box.clientWidth, col.offsetWidth, railW) : 0;
    const paneW = box.clientWidth - left;
    setRailGeom((g) => (g.inset === inset && g.left === left && g.paneW === paneW ? g : { inset, left, paneW }));
  };
  const hasRail = rail != null;
  // The pane and the rail slot are watched from callback refs: either can mount
  // late (the scroll box after an empty state, the slot with the first run), and
  // the circles column grows from 0 to its width as its first circle lands.
  const sizeRo = useRef<ResizeObserver | null>(null);
  const watch = (prev: Element | null, el: Element | null): void => {
    sizeRo.current ??= new ResizeObserver(() => measureRail());
    if (prev) sizeRo.current.unobserve(prev);
    if (el) sizeRo.current.observe(el);
  };
  const scrollBox = useCallback((el: HTMLDivElement | null) => {
    watch(scrollRef.current, el);
    scrollRef.current = el;
    measureRail();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- watch and measureRail read refs only
  }, []);
  const railSlot = useCallback((el: HTMLDivElement | null) => {
    watch(railBox.current, el);
    railBox.current = el;
    measureRail();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- watch and measureRail read refs only
  }, []);
  const insetStyle = railGeom.inset ? { paddingLeft: GUTTER + railGeom.inset } : undefined;

  // Round 31: a selection inside the transcript offers "Add to message". Shown on
  // mouseup (not mid-drag, when it would sit under the pointer). The USER's own
  // scroll (wheel, scrollbar, scrolling keys), Escape and a click elsewhere
  // dismiss it; a programmatic scroll (the follow, anchoring) re-places it from
  // the live selection, so quoting the agent mid-turn works.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState<{ text: string; left: number; top: number } | null>(null);
  const locateQuote = (): { text: string; left: number; top: number } | null => {
    const sel = window.getSelection();
    const box = scrollRef.current;
    const wrap = wrapRef.current;
    if (!onQuote || !sel || !box || !wrap || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const text = quotableSelection({
      text: sel.toString(),
      anchorInside: !!sel.anchorNode && box.contains(sel.anchorNode),
      focusInside: !!sel.focusNode && box.contains(sel.focusNode),
    });
    if (!text) return null;
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects();
    const r = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.bottom < b.top || r.bottom > b.bottom) return null; // scrolled out of view
    const w = wrap.getBoundingClientRect();
    return {
      text,
      left: Math.max(0, Math.min(r.right - w.left, w.width - 140)),
      top: Math.min(r.bottom - w.top + 6, w.height - 32),
    };
  };
  const showQuote = (): void => setQuote(locateQuote());
  useEffect(() => {
    const hide = (): void => setQuote((q) => (q ? locateQuote() : q));
    const onEsc = (e: KeyboardEvent): void => { if (e.key === "Escape") setQuote(null); };
    const onDown = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement | null)?.closest?.("[data-quote-bubble]")) setQuote(null);
    };
    document.addEventListener("selectionchange", hide);
    window.addEventListener("keydown", onEsc);
    window.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("selectionchange", hide);
      window.removeEventListener("keydown", onEsc);
      window.removeEventListener("mousedown", onDown);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- locateQuote reads refs and the window selection only
  }, []);

  // Keys: Chromium scrolls the transcript on PageUp/↑ while focus stays on the
  // body, so listen on window — inside the box counts, the body only for the
  // transcript last pressed in (every chat tab stays mounted), a hidden tab and
  // a composer never.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement;
      if (scrollRef.current?.offsetParent === null) return;
      if (t === document.body && lastPointerBox !== scrollRef.current) return;
      if (t !== document.body && !scrollRef.current?.contains(t)) return;
      const targetIsEditable = t.isContentEditable || /^(TEXTAREA|INPUT|SELECT)$/.test(t.tagName);
      if (!targetIsEditable && /^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown| )$/.test(e.key)) setQuote(null);
      setFollow(followAfter(follow.current, { type: "keydown", key: e.key, targetIsEditable }));
    };
    window.addEventListener("keydown", onKey);
    // pointerup never comes after a native drag (dragend) or a touch pan (the
    // browser cancels the pointer, then touchend), so all three release it.
    const release = (): void => { pointerHeld.current = false; };
    const ends = ["pointerup", "touchend", "touchcancel", "dragend"] as const;
    for (const ev of ends) window.addEventListener(ev, release);
    return () => {
      window.removeEventListener("keydown", onKey);
      for (const ev of ends) window.removeEventListener(ev, release);
      if (lastPointerBox === scrollRef.current) lastPointerBox = null;
    };
  }, []);

  // Round 15: land at the bottom when a session's history first arrives.
  //
  // NOT on mount: restore is async, so at mount `items` is empty and there is
  // nothing to scroll past. The effect above cannot do it either — once a long
  // transcript paints, the view sits at scrollTop 0 and `isNearBottom` is
  // false, which is precisely why reopening used to land at the top. So this
  // fires once, on the first non-empty render, and then never again.
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || items.length === 0) return;
    landed.current = true;
    setFollow(true);
    bottom.current?.scrollIntoView({ block: "end" });
  }, [items]);

  // …and unconditionally whenever the composer bumps the nonce (a send). Skips
  // its own initial run — the landing above owns that.
  useEffect(() => {
    if (!scrollNonce) return;
    // A send re-latches the follow: having scrolled up to read something is not a
    // decision to stop watching the NEXT answer.
    setFollow(true);
    bottom.current?.scrollIntoView({ block: "end" });
  }, [scrollNonce]);

  // Round 15: a long conversation renders its tail. `searchQuery` forces the
  // whole thing to mount — search walks the DOM, so hidden items are invisible
  // to it (see visibleTail).
  // No reset on session change: App mounts one ChatView (and so one Transcript)
  // per chat tab and keeps it mounted, so this instance IS one session.
  const [tailExpanded, setTailExpanded] = useState(false);
  const { shown, hiddenCount } = visibleTail(items, tailExpanded, !!(searchQuery ?? "").trim());

  // Round 4 #1: highlight search matches in-place via the CSS Custom Highlight
  // API — no DOM mutation, works uniformly across user text, markdown, and code.
  // The active match gets its own highlight + is scrolled into view.
  const lastMatch = useRef("");
  useEffect(() => {
    const cssHighlights = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const HighlightCtor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!cssHighlights || !HighlightCtor) return; // unsupported runtime → no-op
    cssHighlights.delete("hv-search");
    cssHighlights.delete("hv-search-active");
    const q = (searchQuery ?? "").trim();
    if (!q || !scrollRef.current) {
      onSearchTotal?.(0);
      return;
    }
    const ql = q.toLowerCase();
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(scrollRef.current, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      const lower = text.toLowerCase();
      for (let idx = lower.indexOf(ql); idx !== -1; idx = lower.indexOf(ql, idx + q.length)) {
        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + q.length);
        ranges.push(r);
      }
    }
    onSearchTotal?.(ranges.length);
    if (ranges.length === 0) return;
    const active = (((searchActiveIndex ?? 0) % ranges.length) + ranges.length) % ranges.length;
    const rest = ranges.filter((_, i) => i !== active);
    if (rest.length) cssHighlights.set("hv-search", new HighlightCtor(...rest));
    cssHighlights.set("hv-search-active", new HighlightCtor(ranges[active]));
    // Round 11: re-center only when the QUERY or the active match changed. This
    // effect also re-runs on every stream frame (`streaming` is in the deps), and
    // re-centering per frame fought the user's own scrolling.
    const matchKey = `${q}\0${active}`;
    if (lastMatch.current !== matchKey) {
      lastMatch.current = matchKey;
      setFollow(false); // or the follow (whole history mounting, the next frame) pulls the view back down
      ranges[active].startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    return () => {
      cssHighlights.delete("hv-search");
      cssHighlights.delete("hv-search-active");
    };
  }, [searchQuery, searchActiveIndex, items, streaming, onSearchTotal]);

  if (items.length === 0 && !streaming) {
    return (
      <div className="flex-1 flex items-center justify-center px-8">
        <div className="text-center max-w-sm">
          {/* §20 round 12: the mark, not an `hv` stand-in. */}
          <BrandLogo size="lg" className="mx-auto mb-4" />
          <p className="font-bold text-lg">Ready when you are.</p>
          <p className="text-sm text-ink-soft mt-1">
            Ask for a change and the agent gets to work. Anything risky knocks first.
          </p>
        </div>
      </div>
    );
  }

  return (
    // §7 round 24: `relative` is the whole reason this wrapper exists — the
    // Jump-to-latest button is `absolute` and positions against the nearest
    // POSITIONED ancestor. `flex-1 min-h-0` moves up here so the parent's
    // sizing is unchanged; the scroll box keeps its own `flex-1` inside it.
    <div ref={wrapRef} className="flex-1 min-h-0 relative flex flex-col">
      {/* Scroll anchoring stays ON: with only user input able to stop the follow a phantom
          scroll is harmless, and anchoring is what keeps a scrolled-up reader's text still. */}
      <div
        ref={scrollBox} onScroll={onScroll} onMouseUp={showQuote}
        onWheel={(e) => {
          setQuote(null);
          const box = scrollRef.current;
          // A card's own scroller that can still go up takes this wheel; the transcript doesn't move.
          let nestedScrollsUp = false;
          for (let n = e.target as HTMLElement | null; n && n !== box; n = n.parentElement) {
            if (n.scrollHeight > n.clientHeight && n.scrollTop > 0) { nestedScrollsUp = true; break; }
          }
          setFollow(followAfter(follow.current, { type: "wheel", deltaY: e.deltaY, ctrlKey: e.ctrlKey, nestedScrollsUp }));
        }}
        onPointerDown={(e) => {
          const box = scrollRef.current;
          const onScrollbar = !!box && e.target === box && isScrollbarHit(e.nativeEvent.offsetX, box.clientWidth);
          lastPointerBox = box;
          pointerHeld.current = e.button === 0 || e.pointerType === "touch";
          if (!onScrollbar && colEl.current?.contains(e.target as Node)) lastUserPointer.current = performance.now();
          if (onScrollbar) setQuote(null);
          setFollow(followAfter(follow.current, { type: "pointerdown", onScrollbar }));
        }}
        className="flex-1 overflow-y-auto"
        style={{ "--hv-pane-w": `${railGeom.paneW}px` } as React.CSSProperties}
      >
        {/* Round 31 (§12): the rail is a zero-height sticky slot, so it pins at
            the left edge without pushing the transcript down; the circles hang
            out of it. It comes BEFORE the header and sits a layer above it, so
            the header's padding never paints over — or takes a click from — a circle. */}
        {hasRail && (
          <div ref={railSlot} className="sticky top-0 z-20 h-0 w-fit" style={{ marginLeft: railGeom.left }}>
            {rail}
          </div>
        )}
        {header && (
          <div className="sticky top-0 z-10 px-6 max-w-chat mx-auto w-full" style={insetStyle}>
            {header}
          </div>
        )}
        <div ref={column} className="max-w-chat mx-auto w-full px-6 py-6 flex flex-col gap-4" style={insetStyle}>
          {/* Round 15: the held-back head of a long conversation. Same disclosure
              shape as §9's compaction boundary, and deliberately a different
              sentence: that one means "the agent cannot see this", this one only
              means "not drawn yet". */}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setTailExpanded(true)}
              className="self-center rounded-full border-2 border-line bg-card px-3 py-1 text-[11px] font-bold text-ink-soft hover:border-honey hover:text-ink cursor-pointer"
            >
              Show earlier messages ({hiddenCount})
            </button>
          )}
          {startedFrom && (hiddenCount === 0) && (
            <MessageItem it={{ kind: "forkMarker", fromId: "", started: true, id: -1 }} forkOrigin={startedFrom} />
          )}
          {/* §9 round 9: the loaded pre-compaction region sits at the very top and
              is labelled once, here, rather than per item. */}
          {shown[0] && "outOfContext" in shown[0] && shown[0].outOfContext && (
            <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wide text-ink-soft/70">
              <span className="h-px flex-1 bg-line" />
              <span>earlier — not in the agent&apos;s context</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          )}
          {shown.map((it, i) => {
            const item = (
              <MessageItem
                it={it}
                onRetry={onRetry}
                onOpenDoc={onOpenDoc}
                onCompactAction={onCompactAction}
                workspace={workspace}
                sessionId={sessionId}
                onOpenFile={onOpenFile}
                onRewind={onRewind}
                onFork={onFork}
                onLoadEarlier={onLoadEarlier}
                forkOrigin={it.kind === "forkMarker" || (it.kind === "tool" && it.card.preFork) ? forkOrigin : undefined}
                sessionLink={it.kind === "tool" && SESSION_TOOLS.includes(it.card.toolName) ? sessionLink : undefined}
              />
            );
            // Dimmed items get a wrapper; everything else stays a direct flex
            // child, so `self-end` / `self-center` positioning is untouched —
            // which is why A7's enter rides a `display: contents` wrapper rather
            // than a box of its own. The animation is on the ITEM's own subtree
            // via `[data-live] > *`, since `contents` generates no box to animate.
            return "outOfContext" in it && it.outOfContext ? (
              <div key={thinkingKey(it, i, collapseNonce)} className="flex flex-col opacity-60">{item}</div>
            ) : (
              <div key={thinkingKey(it, i, collapseNonce)} className="contents" data-live={it.live || undefined}>
                {item}
              </div>
            );
          })}
          {/* Perf: the in-progress turn renders here, outside `items`, so a delta
              re-renders only this bubble — committed messages stay memoized. */}
          {thinking && <ThinkingBlock text={thinking} live />}
          {streaming && <AssistantBubble text={streaming} />}
          {busy && (
            <div className="flex items-center gap-2 text-ink-soft text-sm">
              <span className="size-2 rounded-full bg-honey animate-bounce [animation-delay:0ms]" />
              <span className="size-2 rounded-full bg-honey animate-bounce [animation-delay:120ms]" />
              <span className="size-2 rounded-full bg-honey animate-bounce [animation-delay:240ms]" />
              <BusyStatusLine items={items} toolDraft={toolDraft} activity={activity} promptWaiting={promptWaiting} />
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>
      {/* The indicator that following STOPPED, not a permanent control — so it
          is absent whenever the follow is on. Small box on purpose:
          browserCoverage judges an `absolute` candidate by its RECTANGLE, and a
          full-width strip is what blanked a browser pane in round 11. z-20 is
          the readout layer; dialogs own 100 (tests/modal-layer.test.ts). */}
      {quote && (
        // Small `absolute` box (browserCoverage judges by rectangle). Acts on
        // mousedown: a click would collapse the selection before it fires.
        <button
          type="button"
          data-quote-bubble
          onMouseDown={(e) => {
            e.preventDefault();
            onQuote?.(toQuote(quote.text));
            setQuote(null);
          }}
          style={{ left: quote.left, top: quote.top }}
          className="absolute z-20 rounded-full border-2 border-ink/80 bg-card px-3 py-1 text-xs font-bold shadow-sticker hover:bg-paper-deep cursor-pointer"
        >
          Add to message
        </button>
      )}
      {!following && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-full border-2 border-ink/80 bg-card px-3 py-1.5 text-xs font-bold shadow-sticker hover:bg-paper-deep cursor-pointer"
        >
          Jump to latest
          <span aria-hidden>↓</span>
        </button>
      )}
    </div>
  );
}

/** §7 round 25 — the dots say what is happening; ticks once a second for the wait counter. */
function BusyStatusLine({
  items,
  toolDraft,
  activity,
  promptWaiting,
}: {
  items: TranscriptItem[];
  toolDraft?: ToolDraft;
  activity?: Activity;
  promptWaiting?: boolean;
}): React.JSX.Element | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  let runningLabel: string | null = null;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "tool" && it.card.status === "running") {
      runningLabel = toolLabel(it.card.toolName, it.card.args).label;
      break;
    }
  }
  const text = busyStatus({ promptWaiting: !!promptWaiting, draft: toolDraft ?? null, runningLabel, activity: activity ?? null, now });
  return text ? <span className="ml-1 min-w-0 truncate">{text}</span> : null;
}
