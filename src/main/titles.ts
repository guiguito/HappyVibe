import { spawn } from "node:child_process";
import path from "node:path";
import { PI_CLI_RELPATH, nodeExecPath } from "./pi/spawn";

/**
 * Model-generated session title via a one-shot `pi -p` (print mode) call.
 *
 * Why this path: Pi's RPC exposes no side-channel model call (a `prompt` on the
 * live session would pollute its context), and calling the provider HTTP API
 * directly would mean re-implementing Pi's provider/model resolution. Print
 * mode reuses the exact same provider stack for one cheap flash-model call.
 * `--no-tools --no-extensions --no-session` keeps it pure text and leaves no
 * session file behind. stdin is "ignore" — README gotcha: one-shot Pi calls
 * hang if stdin stays open.
 *
 * Fire-and-forget: resolves null on any failure; the truncated-first-message
 * fallback title stays in place. Never blocks the chat.
 */
/**
 * Pure: the prompt, exported so §19's "AI autofill" page can show it
 * VERBATIM. A page that rendered its own paraphrase of the prompt would be the
 * one thing this feature exists to prevent.
 *
 * The append is added AFTER the instruction, never replacing it — PRD §13
 * round 6, and for a concrete reason here: the caller below parses the output
 * (last non-empty line, decoration stripped), so a rewritten prompt breaks the
 * parse silently and the user just sees "it stopped working".
 */
export function buildTitlePrompt(firstUserMessage: string, append = ""): string {
  const base =
    "Write a short title (3 to 6 words, in the language of the request, no emoji, no quotes, " +
    "no trailing period) for a coding session " +
    `that starts with this request:\n\n${firstUserMessage.slice(0, 500)}\n\nReply with ONLY the title.`;
  return append.trim() ? `${base}\n\n${append.trim()}` : base;
}

/**
 * §17 round 30 — the wand's prompt: a name for what the session is about NOW, from its first
 * request plus its latest turns. Exported for the same verbatim-display reason as
 * buildTitlePrompt, and parsed by the same runner, so the append goes AFTER the instruction.
 */
export function buildSuggestPrompt(digest: string, append = ""): string {
  const base =
    "Write a short title (3 to 7 words, in the language of the session, no emoji, no quotes, " +
    "no trailing period) for this coding session, saying what it is about now — not only how it started:" +
    `\n\n${digest}\n\nReply with ONLY the title.`;
  return append.trim() ? `${base}\n\n${append.trim()}` : base;
}

type TitleOpts = {
  model?: { provider: string; modelId: string } | null;
  /** §19: the user's own addition to the prompt, appended never substituted. */
  append?: string;
  env?: Record<string, string>;
  /** Round 15: where to record that this call happened. Optional — a caller
      without a log still gets its title, it just goes unrecorded. */
  onDone?: (o: { model: { provider: string; modelId: string }; promptChars: number; outputChars: number; ok: boolean; appended: boolean }) => void;
};

export function generateTitle(runtimeDir: string, workspace: string, firstUserMessage: string, opts: TitleOpts = {}): Promise<string | null> {
  return runTitleCall(runtimeDir, workspace, buildTitlePrompt(firstUserMessage, opts.append ?? ""), opts);
}

/** §17 round 30: the wand — same one-shot, same model, same clean-up, a different prompt. */
export function suggestTitle(runtimeDir: string, workspace: string, digest: string, opts: TitleOpts = {}): Promise<string | null> {
  return runTitleCall(runtimeDir, workspace, buildSuggestPrompt(digest, opts.append ?? ""), opts);
}

function runTitleCall(runtimeDir: string, workspace: string, prompt: string, opts: TitleOpts): Promise<string | null> {
  // §16 finding 7 (2026-08-29): no configured model means NO call. This used
  // to fall back to a hardcoded deepseek/deepseek-v4-flash, so a user with no
  // DeepSeek key got a silent failure — and one WITH a key was billed for a
  // provider they had not chosen for this. Callers already treat null as
  // "no title", which is the honest answer when nothing is set up.
  const model = opts.model;
  if (!model) return Promise.resolve(null);
  const append = opts.append ?? "";
  if (!prompt) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn(
      nodeExecPath(),
      [
        path.join(runtimeDir, PI_CLI_RELPATH),
        "-p", "--no-session", "--no-tools", "--no-extensions",
        "--provider", model.provider,
        "--model", model.modelId,
        prompt,
      ],
      {
        cwd: workspace,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...opts.env },
        // Windows: a one-shot child must not flash a console window.
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 60_000,
      }
    );
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => (out += d));
    const done = (ok: boolean): void =>
      opts.onDone?.({ model, promptChars: prompt.length, outputChars: out.length, ok, appended: !!append.trim() });
    child.on("error", () => {
      done(false);
      resolve(null);
    });
    child.on("exit", (code) => {
      if (code !== 0) {
        done(false);
        return resolve(null);
      }
      const title = out.trim().split("\n").pop()?.trim().replace(/^["'\s]+|["'\s.]+$/g, "") ?? "";
      const ok = !!title && title.length <= 80;
      done(ok);
      resolve(ok ? title : null);
    });
  });
}
