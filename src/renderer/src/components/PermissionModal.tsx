import React, { useEffect, useState } from "react";
import { SESSION_WRITERS } from "../../../../pi-runtime/extensions/hv-sessions";
import * as Dialog from "@radix-ui/react-dialog";
import { SCOPED_CONTENT, SCOPED_OVERLAY, VIEWPORT_CONTENT, VIEWPORT_OVERLAY } from "../paneDialog";
import { commandGrantLine, EXPANDED_CHOICES, persistentChoices, SERVER_HINT_COPY, type PermissionChoice, type PermissionInfo, type UiRequest } from "../permission";

export { EXPANDED_CHOICES };
import type { BoundarySummary } from "../../../../pi-runtime/extensions/hv-subagent-boundary";
import { toolLabel } from "../toolLabel";
import { ToolIcon } from "./ToolCard";
import { SkillDiff } from "./SkillsSection";
import { memoryFactFrom, memoryFactRows, memoryPromptTitle } from "../memoryFact";
import { imagePromptLines } from "../imagePrompt";

/**
 * W1.1: rebuild enough args from the bridge's summary to feed toolLabel — the
 * wire shape ({tool, summary}) is unchanged. bash summaries ARE the command;
 * other summaries are JSON.stringify(input) (may be truncated → parse fails →
 * toolLabel falls back to a derived/prettified label).
 */
function argsFromSummary(tool: string, summary: string): unknown {
  // §26: the bridge summarises terminal_run AS its command, exactly like bash,
  // so the modal shows what will RUN rather than the model's own description of
  // it. Rebuilding {command} here (and not {intent}) is what keeps that true.
  if (tool === "bash" || tool === "terminal_run") return { command: summary };
  try {
    return JSON.parse(summary);
  } catch {
    return undefined;
  }
}

const CHOICE_STYLE: Record<string, string> = {
  Allow: "bg-leaf text-paper border-ink/80 hover:brightness-105",
  "Allow for session": "bg-honey text-ink border-ink/80 hover:brightness-105",
  "Allow for workspace": "bg-card text-ink border-ink/80 hover:bg-paper-deep",
  "Always allow": "bg-card text-ink border-ink/80 hover:bg-paper-deep",
  Deny: "bg-card text-berry border-berry hover:bg-berry-soft",
};

/* Round 3 #13: the bridge only offers Allow / Allow for session / Deny. The
   renderer adds two persistent-grant choices (workspace / global) that write a
   rule; App maps them to a bridge "Allow". EXPANDED_CHOICES lives in permission.ts. */

/**
 * §12 FR1 — the delegation boundary, as sentences a person can act on.
 *
 * Exported as DATA because the renderer suite has no DOM: the wording is pinned
 * in tests/permission-boundary-render.test.ts, including the absences (no model
 * is ever named; "read-only" never appears on a boundary that can write).
 *
 * Two wordings are load-bearing rather than cosmetic:
 *
 *  - An UNDECLARED agent is described as clamped BY HappyVibe, not as having
 *    asked for read-only. It declared nothing and would otherwise have received
 *    Pi's entire builtin set, so "read-only" alone would credit the agent for a
 *    restriction we imposed.
 *  - Write-capable tools are always NAMED. A count ("2 write tools") is the kind
 *    of summary a user approves without reading, and §13's rule is that a person
 *    approves against facts.
 */
export function boundaryLines(b: BoundarySummary): string[] {
  const lines: string[] = [];
  lines.push(
    b.declared
      ? `${b.agent} may use: ${b.tools.join(", ")}`
      : `${b.agent} declares no tools, so HappyVibe limits it to: ${b.tools.join(", ")}`,
  );
  if (b.writeCapable.length > 0) {
    lines.push(`It can change things with: ${b.writeCapable.join(", ")}`);
  } else {
    lines.push("Read-only — it cannot change anything.");
  }
  if (b.fanout) lines.push("It can delegate to other sub-agents.");
  if (b.skills.length > 0) lines.push(`Skills: ${b.skills.join(", ")}`);
  lines.push(
    b.context === "fork"
      ? "It forks this session, so it sees this conversation."
      : "It runs in its own context and does not see this conversation.",
  );
  if (b.declarations.length > 0) lines.push(`Also declared: ${b.declarations.join(", ")}`);
  return lines;
}

export function PermissionModal({
  req,
  info,
  onChoice,
  workspaceId,
  container,
}: {
  req: UiRequest;
  info: PermissionInfo;
  onChoice: (c: PermissionChoice) => void;
  /**
   * §33: the workspace this session belongs to, so a workspace-scoped memory can be looked up
   * to show what a save is about to REPLACE. Null is fine — the diff is then simply not shown.
   */
  workspaceId?: string | null;
  /**
   * §7 round 21: the pane of the session that raised this, or null for the
   * viewport. Null is the honest fallback whenever that pane is hidden (the
   * user is on a settings page) — a prompt that never times out must never be
   * invisible.
   */
  container?: HTMLElement | null;
}): React.JSX.Element {
  const args = argsFromSummary(info.tool, info.summary);
  // §13 (2026-10-05): an MCP call is headed by the bridge's FACTUAL display ("MCP → server:
  // tool: key arg") — toolLabel only knows the rule name, and never the model's intent.
  const { icon, label } = info.tool.startsWith("mcp:") ? { icon: "wrench" as const, label: info.summary } : toolLabel(info.tool, args);
  // §33: a memory is approved as the FACT it is — scope, kind, name, summary and the body —
  // never as raw JSON. The user is agreeing to change what every future session is told.
  const fact = memoryFactFrom(info.tool, args);
  // §17 round 30: starting or messaging a session is approved as the NEW SESSION'S TITLE AND WHOLE
  // TASK (or the target and the whole message) — above details, the memory rule: a user does not
  // open a disclosure before clicking Allow.
  const sessionAsk = (SESSION_WRITERS as readonly string[]).includes(info.tool) ? info.summary : null;
  // …and when the name already exists, they see WHAT CHANGES rather than a wall of text that
  // differs somewhere. `previous` stays null until the lookup answers, so the prompt renders
  // immediately and gains the diff a moment later — a permission prompt must never wait on IO.
  const [previous, setPrevious] = useState<string | null>(null);
  useEffect(() => {
    if (!fact || info.tool !== "memory_save") return;
    let live = true;
    void window.hv
      .memoryRead(fact.scope, fact.scope === "workspace" ? (workspaceId ?? null) : null, fact.name)
      .then((d) => {
        if (live) setPrevious(d?.body ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- fact is rebuilt every render; keyed on its name and scope on purpose
  }, [fact?.name, fact?.scope, info.tool, workspaceId]);
  // §13 round 27: an image costs money — the model and the new file are the question.
  const imageArgs = info.tool === "generate_image" ? (argsFromSummary(info.tool, info.summary) as { model?: string; path?: string } | undefined) : undefined;
  const [imageModels, setImageModels] = useState<{ id: string; name: string; perImage: number }[]>([]);
  useEffect(() => {
    if (info.tool !== "generate_image") return;
    let live = true;
    void window.hv.imageSettings().then((s) => { if (live) setImageModels(s.models); }).catch(() => undefined);
    return () => { live = false; };
  }, [info.tool]);
  // Standard allow/deny prompt → offer the expanded persistent-grant choices (#13);
  // any non-standard option set from the bridge is shown verbatim.
  const wire = req.options ?? ["Allow", "Allow for session", "Deny"];
  // §12/§10 (2026-09-26): a workflow (code) and a sub-agent's own ask are offered EXACTLY
  // the bridge's choices — never the persistent grants, which would outlive what was approved.
  const shown = info.workflow || info.child ? (wire as PermissionChoice[])
    : wire.includes("Allow") && wire.includes("Deny") ? persistentChoices(info) : (wire as PermissionChoice[]);
  return (
    <Dialog.Root open>
      <Dialog.Portal container={container ?? undefined}>
        <Dialog.Overlay className={container ? SCOPED_OVERLAY : VIEWPORT_OVERLAY} />
        <Dialog.Content
          className={`${container ? SCOPED_CONTENT : VIEWPORT_CONTENT} w-[min(30rem,calc(100vw-3rem))] rounded-2xl bg-card border-2 border-ink/80 shadow-pop p-6 focus:outline-none`}
          // Prompts never auto-allow and never time out: the only way out is a button.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="size-10 rounded-xl bg-honey border-2 border-ink/80 flex items-center justify-center -rotate-3 shrink-0">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="10" width="16" height="10" rx="2.5" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
            </div>
            <div className="min-w-0">
              <Dialog.Title className="font-bold text-lg leading-tight">
                {fact ? memoryPromptTitle(info.tool, previous !== null)
                  : info.workflow ? "The agent wants to run a workflow"
                  : info.child ? `Sub-agent ${info.child.agent} wants to run something`
                  : "The agent wants to run something"}
              </Dialog.Title>
              {/* W1.1: human summary line (same toolLabel as the tool cards). */}
              <Dialog.Description className="text-sm text-ink flex items-center gap-1.5">
                <ToolIcon kind={icon} className="size-4 shrink-0 text-ink-soft" />
                <span className="font-bold break-words">{label}</span>
              </Dialog.Description>
              {info.serverHint && <p className="text-xs text-ink-soft mt-0.5">{SERVER_HINT_COPY[info.serverHint]}</p>}
            </div>
          </div>
          {sessionAsk && (
            <pre className="mb-4 rounded-xl border-2 border-line bg-paper px-3 py-2 text-sm whitespace-pre-wrap break-words max-h-60 overflow-y-auto font-sans">
              {sessionAsk}
            </pre>
          )}
          {/* §33: the memory itself. Above `details`, never inside it — a user does not open a
              disclosure before clicking Allow, and this IS the question being asked. */}
          {fact && (
            <div className="mb-4 rounded-xl border-2 border-line bg-paper px-3 py-2 text-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {memoryFactRows(fact).map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-soft pt-0.5">{k}</dt>
                    <dd className="font-semibold break-words">{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
              {fact.content && previous === null && (
                <pre className="mt-2 rounded-lg border-2 border-line bg-card px-3 py-2 text-xs whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                  {fact.content}
                </pre>
              )}
              {fact.content && previous !== null && (
                <div className="mt-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-soft mb-1">what changes</p>
                  <SkillDiff before={previous} after={fact.content} />
                </div>
              )}
            </div>
          )}
          {/* §12 (2026-09-26, decision 7): a workflow is CODE that runs inside HappyVibe, so the
              script itself is the question — shown in full, above the buttons, never behind
              `details`. The agents it names are listed with what each may use. */}
          {info.workflow && (
            <div className="mb-4 rounded-xl border-2 border-berry/50 bg-berry-soft px-3 py-2 text-xs font-semibold text-berry">
              <div className="mb-1">
                This runs a script inside HappyVibe{info.workflow.origin === "path" ? " (from a file)" : info.workflow.origin === "saved" ? " (a saved workflow)" : ""}.
                It can start several sub-agents.
              </div>
              {info.workflow.agents.map((a) => (
                <div key={a.type} className="break-words">
                  {a.type}: {a.known ? (a.tools.join(", ") || "no tools") : "unknown agent — it will be refused"}
                  {a.writeCapable.length > 0 ? ` (can change things with: ${a.writeCapable.join(", ")})` : ""}
                </div>
              ))}
              {info.workflow.unparsed && <div className="break-words">Some agents are chosen while it runs; they get read-only tools.</div>}
              <pre className="mt-2 rounded-lg border-2 border-line bg-card text-ink px-3 py-2 font-mono whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                {info.workflow.script}
              </pre>
            </div>
          )}
          {/* v5: the call reaches outside the workspace — surface the factual path. */}
          {info.reason === "outside-workspace" && (
            <div className="mb-4 rounded-xl border-2 border-berry/50 bg-berry-soft px-3 py-2 text-xs font-semibold text-berry break-all">
              This is outside your workspace{info.path ? ": " : "."}
              {info.path && <span className="font-mono">{info.path}</span>}
            </div>
          )}
          {/* §12: a delegation is approved as a BOUNDARY, so the child's whole
              reach is shown before launch — never behind the details toggle,
              which is where a user would not look before clicking Allow. */}
          {imageArgs?.model && imageArgs.path && (
            <div className="mb-4 rounded-xl border-2 border-honey bg-honey-soft px-3 py-2 text-xs font-semibold text-ink">
              {imagePromptLines({ model: imageArgs.model, path: imageArgs.path }, imageModels).map((l) => (
                <div key={l} className="break-words">{l}</div>
              ))}
            </div>
          )}
          {info.boundary && (
            <div className={`mb-4 rounded-xl border-2 px-3 py-2 text-xs font-semibold ${
              info.boundary.writeCapable.length > 0
                ? "border-berry/50 bg-berry-soft text-berry"
                : "border-ink/20 bg-ink/5 text-ink"
            }`}>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide opacity-70">
                sub-agent boundary
              </div>
              {boundaryLines(info.boundary).map((line) => (
                <div key={line} className="break-words">{line}</div>
              ))}
            </div>
          )}
          {/* Raw tool name + summary stay available behind a collapsed toggle. */}
          <details className="mb-5">
            <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-ink-soft">
              details
            </summary>
            <pre className="mt-2 font-mono text-xs bg-code text-code-ink rounded-xl px-4 py-3 overflow-x-auto whitespace-pre-wrap break-all max-h-48">
              <span className="font-bold">{info.tool || "unknown"}</span>
              {"\n"}
              {info.summary}
            </pre>
          </details>
          {/* Round 29: what the two persistent grants will save on a shell prompt. */}
          {info.commandGrant && info.commandGrant.length > 0 && !info.child && (
            <p className="text-xs text-ink-soft mb-3">{commandGrantLine(info.commandGrant)}</p>
          )}
          <div className="flex flex-col gap-2">
            {shown.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => onChoice(o)}
                className={`rounded-xl border-2 px-4 py-2.5 font-bold text-sm shadow-sticker transition-all active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer ${
                  CHOICE_STYLE[o] ?? CHOICE_STYLE.Allow
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
