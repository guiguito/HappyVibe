import { afterEach, expect, test } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { PiClient } from "../src/main/pi/PiClient";
import { askUntil } from "./reask";
import { KEY, MODEL, PROVIDER_ENV } from "./liveModel";
import { PI_CLI_RELPATH } from "../src/main/pi/spawn";
import { parseSessionEnvelope } from "../src/main/sessionTools";
import { SESSION_TOOLS } from "../pi-runtime/extensions/hv-sessions";

/**
 * PRD §17 round 30 — the session tools over real RPC. What no unit test can pin: a real model
 * finds and fills these schemas, the envelopes main parses are the ones the bridge sends,
 * the reads raise no prompt, start_session DOES raise one (naming its title), and the switch
 * really removes all eight.
 */
const runtime = path.join(process.cwd(), "pi-runtime");
let client: PiClient | undefined;
afterEach(() => client?.stop());

type UiReq = { id: string; method?: string; title?: string; message?: string };
const payloadOf = (r: UiReq): Record<string, unknown> => {
  try {
    return JSON.parse((r.method === "notify" ? r.message : r.title) ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
};

interface Harness {
  client: PiClient;
  notifies: Record<string, unknown>[];
  envelopes: UiReq[];
  permissions: Array<{ tool: string; summary: string }>;
}

async function start(env: Record<string, string>, answer: (kind: string) => string): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hv-sess-"));
  const c = new PiClient({
    execPath: process.execPath,
    args: [
      path.join(runtime, PI_CLI_RELPATH),
      "--mode", "rpc", "--no-session",
      "-e", path.join(runtime, "extensions/happyvibe-bridge.ts"),
      "--provider", MODEL.provider, "--model", MODEL.modelId,
    ],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...PROVIDER_ENV, ...env } as Record<string, string>,
    cwd: dir,
  });
  client = c;
  const h: Harness = { client: c, notifies: [], envelopes: [], permissions: [] };
  c.on("ui-request", (m) => {
    const r = m as UiReq;
    if (r.method === "notify") {
      h.notifies.push(payloadOf(r));
      return;
    }
    const p = payloadOf(r);
    if (p.kind === "hv.permission") {
      h.permissions.push({ tool: String(p.tool ?? ""), summary: String(p.summary ?? "") });
      c.respondUi(r.id, { value: "Allow" });
      return;
    }
    if (typeof p.kind === "string" && p.kind.startsWith("hv.session-")) {
      h.envelopes.push(r);
      c.respondUi(r.id, { value: answer(p.kind) });
      return;
    }
    c.respondUi(r.id, { cancelled: true });
  });
  await c.start();
  return h;
}

test.skipIf(!KEY)("find_sessions reaches main as its envelope, with the query, and raises no prompt", async () => {
  const h = await start({}, () => "abcd1234 · Dice audit · last used 2026-12-12 10:00 · idle");
  const found = (): ReturnType<typeof parseSessionEnvelope> =>
    h.envelopes.map(parseSessionEnvelope).find((e) => e?.kind === "hv.session-find") ?? null;
  await askUntil(
    () => h.client.send({ type: "prompt", message: "Use the find_sessions tool to look for my session about dice." }),
    () => found() !== null,
  );
  const env = found();
  expect(env, `saw ${JSON.stringify(h.envelopes.map((e) => e.title?.slice(0, 100)))}`).toBeTruthy();
  expect(((env as { query?: string }).query ?? "").toLowerCase()).toContain("dice");
  expect(h.permissions.map((p) => p.tool)).not.toContain("find_sessions");
}, 180_000);

test.skipIf(!KEY)("start_session asks first, naming the title, then sends main a parseable envelope", async () => {
  const h = await start({}, () => "Started “Bee haiku” (id abcd1234). It runs on its own and does not see this conversation. Check on it with session_status when the user asks.");
  const started = (): ReturnType<typeof parseSessionEnvelope> =>
    h.envelopes.map(parseSessionEnvelope).find((e) => e?.kind === "hv.session-start") ?? null;
  await askUntil(
    () =>
      h.client.send({
        type: "prompt",
        message: "Use the start_session tool to start a new session titled 'Bee haiku' with the prompt 'Write a haiku about bees into haiku.md'.",
      }),
    () => started() !== null,
  );
  const env = started() as { title: string; prompt: string } | null;
  expect(env, `saw ${JSON.stringify(h.envelopes.map((e) => e.title?.slice(0, 100)))}`).toBeTruthy();
  expect(env!.title).toBeTruthy();
  expect(env!.prompt).toBeTruthy();
  const ask = h.permissions.find((p) => p.tool === "start_session");
  expect(ask, "start_session must raise a permission prompt").toBeTruthy();
  expect(ask!.summary).toContain(env!.title);
}, 240_000);

test.skipIf(!KEY)("with the Sessions built-in off, none of the eight tools exists", async () => {
  const h = await start({ HV_BUILTINS: JSON.stringify({ sessions: false }) }, () => "");
  await askUntil(
    () => h.client.send({ type: "prompt", message: "/hv-tools" }),
    () => h.notifies.some((n) => n.kind === "hv.tools"),
  );
  const tools = h.notifies.find((n) => n.kind === "hv.tools") as { tools?: Array<{ name: string }> } | undefined;
  expect(tools?.tools, "expected the hv.tools inventory").toBeTruthy();
  expect(tools!.tools!.map((t) => t.name).filter((n) => SESSION_TOOLS.includes(n))).toEqual([]);
}, 120_000);
