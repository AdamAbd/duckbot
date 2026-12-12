import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import type { CodingRun } from "@duckbot/domain";
import { FakeDaemon, makeGitRepo } from "@duckbot/harness/testing";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startM3Servers, type M3Servers } from "./m3-servers";

/**
 * M3 exit criteria end to end against fakes: a fake Desktop daemon (Node WS client, real
 * Ed25519 handshake), fake vendor CLIs, and a fake Instabox API. Real workerd + Durable Objects.
 * No real Desktop, no real Instabox machine, no real `claude`/`codex`/`agy`, no paid API.
 */

const BOT = "chief-of-staff";
const ANTHROPIC_KEY = `sk-ant-e2e-${crypto.randomUUID()}`;
const INSTABOX_KEY = "ibk_e2e_0001";
let servers: M3Servers;
let api: ApiClient;
let socket: WebSocket;
let daemon: FakeDaemon;
let repo: string;
let bearer: string | null = null;
const frames: Array<{ type: string; name?: string; value?: Record<string, unknown> }> = [];

async function until<T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out\n${servers.logs().split("\n").slice(-30).join("\n")}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

function send(text: string): string {
  const runId = `run_${crypto.randomUUID()}`;
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [{ id: `msg_${runId}`, role: "user", content: text, parts: [{ type: "text", content: text }] }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  return runId;
}

/** HTTP status of a refused relay WebSocket upgrade (or 101 when accepted). */
function relayStatus(desktopId: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${servers.webUrl.replace(/^http/, "ws")}/api/desktops/${desktopId}/relay`);
    ws.on("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.on("open", () => {
      resolve(101);
      ws.close();
    });
    ws.on("error", (e) => reject(e));
  });
}

const ENDED = new Set(["succeeded", "failed", "cancelled", "timed_out"]);
async function ended(id: string, timeoutMs = 20_000): Promise<CodingRun> {
  return until(async () => {
    const { run } = await api.getCodingRun(BOT, id);
    return ENDED.has(run.status) ? run : undefined;
  }, timeoutMs);
}

beforeAll(async () => {
  servers = await startM3Servers({ instaboxKey: INSTABOX_KEY });
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => bearer, onToken: (t) => void (bearer = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "E2E", email: `m3-${crypto.randomUUID()}@example.test`, password: "password-e2e-1" });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: null,
    backup: null,
  });
  await api.updatePolicy(BOT, { preset: "act-freely" });
  // BYOK key for Claude Code on the Desktop, bound to the Anthropic API host.
  await api.saveSecret({
    name: "ANTHROPIC_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
    value: ANTHROPIC_KEY,
  });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "tool",
    vendor: null,
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: `sk-openai-e2e-${crypto.randomUUID()}`,
  });

  const { ticket } = await api.wsTicket(BOT);
  socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  socket.on("message", (data) => frames.push(JSON.parse((data as Buffer).toString("utf8")) as (typeof frames)[number]));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });

  repo = makeGitRepo(mkdtempSync(join(tmpdir(), "m3-e2e-repo-")));
  daemon = new FakeDaemon({
    folders: [{ path: repo, name: "app" }],
    childEnv: { FAKE_CLI_DELAY_MS: "20" },
    pingMs: 5000,
  });
});

afterAll(() => {
  daemon?.close();
  socket?.close();
  servers?.stop();
});

describe("M3 Desktop Pairing and relay", () => {
  it("pairs with a code, refuses a wrong code, and shows the Desktop online with read-only folders", async () => {
    const start = await daemon.startPairing(servers.webUrl);
    expect(start.code).toMatch(/^[23456789A-HJKMNP-Z]{8}$/);
    await expect(api.confirmDesktopPairing("ZZZZ-ZZZZ")).rejects.toMatchObject({ status: 400, code: "invalid_code" });
    const confirmed = await api.confirmDesktopPairing(`${start.code.slice(0, 4)}-${start.code.slice(4)}`);
    const desktopId = await daemon.pollPairing(servers.webUrl, start.pairingId);
    expect(confirmed.desktop.id).toBe(desktopId);
    // A code works once.
    await expect(api.confirmDesktopPairing(start.code)).rejects.toMatchObject({ status: 400 });

    await daemon.connect(servers.webUrl);
    const view = await until(async () => {
      const v = await api.getComputers();
      const d = v.desktops.find((x) => x.id === desktopId);
      return d?.presence === "online" && d.folders.length === 1 ? v : undefined;
    });
    expect(view.desktops[0]!.folders[0]!.path).toBe(repo);
    expect(view.computer).toMatchObject({ hasKey: false, status: "none" });

    const detected = await api.detectDesktopAgents(desktopId);
    expect(detected.agents.find((a) => a.agent === "claude-code")).toMatchObject({
      installed: true,
      login: "signed_in",
    });
  });

  it("refuses a relay socket for an unknown Desktop", async () => {
    expect(await relayStatus(`dsk_${"0".repeat(26)}`)).toBe(404);
  });
});

describe("M3 Coding Agents on a paired Desktop", () => {
  it("runs Claude Code as a tool with live output on the Thread WS and outputs a branch", async () => {
    const before = frames.length;
    send(`/tool coding_agent {"agent":"claude-code","task":"Add a fake file [leak]"}`);
    const runFrame = await until(async () =>
      frames
        .slice(before)
        .find(
          (f) => f.name === "duckbot.coding-run" && ENDED.has(String((f.value?.run as CodingRun | undefined)?.status)),
        ),
    );
    const run = runFrame.value!.run as CodingRun;
    expect(run).toMatchObject({
      status: "succeeded",
      executor: "desktop",
      authSource: "api_key",
      agent: "claude-code",
      branch: `duckbot/${run.id}`,
    });
    expect(run.commit).toMatch(/^[0-9a-f]{6,}$/);
    expect(run.worktree).toContain(run.id);
    expect(readFileSync(join(run.worktree!, "DUCKBOT_FAKE.md"), "utf8")).toContain("Add a fake file");

    const output = frames.slice(before).filter((f) => f.name === "duckbot.coding-output" && f.value?.runId === run.id);
    expect(output.length).toBeGreaterThan(2);
    // The key reached the Coding Agent only as per-Run env on the Desktop. Never on a Surface.
    expect(daemon.sessionEnvNames.at(-1)).toContain("ANTHROPIC_API_KEY");
    expect(JSON.stringify(frames)).not.toContain(ANTHROPIC_KEY);
    expect(JSON.stringify(await api.getCodingRun(BOT, run.id))).not.toContain(ANTHROPIC_KEY);
    expect(JSON.stringify(await api.listMessages(BOT))).not.toContain(ANTHROPIC_KEY);
    expect(servers.logs()).not.toContain(ANTHROPIC_KEY);
  });

  it("Stop ends a Run within 5 seconds", async () => {
    const run = await api.startCodingRun(BOT, { agent: "codex", prompt: "Long job [slow]" });
    expect(run.executor).toBe("desktop");
    await until(async () => ((await api.getCodingRun(BOT, run.id)).output.length > 1 ? true : undefined));
    const started = Date.now();
    expect((await api.stopCodingRun(BOT, run.id)).stopped).toBe(true);
    expect((await ended(run.id, 6000)).status).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("the kill switch (Pause all) stops every active Run within 5 seconds", async () => {
    const a = await api.startCodingRun(BOT, { agent: "claude-code", prompt: "A [slow]" });
    const b = await api.startCodingRun(BOT, { agent: "codex", prompt: "B [slow]" });
    await until(async () => ((await api.getCodingRun(BOT, b.id)).output.length > 1 ? true : undefined));
    const started = Date.now();
    const { stopped } = await api.pauseAll();
    expect(stopped).toBeGreaterThanOrEqual(2);
    const [ra, rb] = await Promise.all([ended(a.id, 6000), ended(b.id, 6000)]);
    expect(Date.now() - started).toBeLessThan(5000);
    expect([ra.status, rb.status]).toEqual(["cancelled", "cancelled"]);
  });

  it("a KV `blocked` flag stops new Runs without a deploy", async () => {
    const put = (blocked: boolean) =>
      fetch(`${servers.webUrl}/api/dev/vendor-policy/claude-code`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: servers.webUrl,
          authorization: `Bearer ${bearer ?? ""}`,
        },
        body: JSON.stringify({ blocked }),
      });
    expect((await put(true)).status).toBe(200);
    await expect(api.startCodingRun(BOT, { agent: "claude-code", prompt: "x" })).rejects.toMatchObject({ status: 409 });
    expect((await put(false)).status).toBe(200);
    const run = await api.startCodingRun(BOT, { agent: "claude-code", prompt: "Allowed again" });
    expect((await ended(run.id)).status).toBe("succeeded");
  });
});

describe("M3 Computer (Instabox, BYOK) fallback", () => {
  it("creates the Computer and runs on it when the Desktop is offline", async () => {
    await expect(api.computerAction("create")).rejects.toMatchObject({ status: 409 });
    await api.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "tool",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    const created = await api.computerAction("create");
    expect(created).toMatchObject({ hasKey: true, status: "running" });
    expect(servers.instabox.state.creates.at(-1)).toMatchObject({ autoSuspendAfterSeconds: 1800 });

    const paused = await api.computerAction("pause");
    expect(paused.status).toBe("paused");

    daemon.close();
    await until(async () => {
      const v = await api.getComputers();
      return v.desktops.every((d) => d.presence !== "online") ? true : undefined;
    });

    const run = await api.startCodingRun(BOT, { agent: "claude-code", prompt: "Nightly cleanup" });
    expect(run).toMatchObject({ executor: "computer", authSource: "instabox_secret" });
    const done = await ended(run.id, 30_000);
    expect(done.status).toBe("succeeded");
    expect(done.branch).toBe(`duckbot/${run.id}`);
    expect(done.commit).toMatch(/^[0-9a-f]{6,}$/);
    // Woken from pause for the Run. Placeholders only: no Secret value reached the Computer.
    expect((await api.getComputers()).computer.status).toBe("running");
    expect(servers.instabox.state.execEnvNames.flat()).not.toContain("ANTHROPIC_API_KEY");
    expect(servers.logs()).not.toContain(INSTABOX_KEY);
  });

  it("links a paused Computer by name without creating or waking a machine", async () => {
    const existing = [...servers.instabox.state.machines.values()][0]!;
    servers.instabox.setState(existing.id, "suspended");
    const count = servers.instabox.state.creates.length;
    let token: string | null = null;
    const other = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    await other.signUpEmail({
      name: "Link",
      email: `link-${crypto.randomUUID()}@example.test`,
      password: "password-e2e-1",
    });
    await other.saveSecret({
      name: "INSTABOX_API_KEY",
      kind: "instabox-key",
      vendor: null,
      binding: { host: new URL(servers.instaboxUrl).host, header: "x-api-key", scheme: "" },
      value: INSTABOX_KEY,
    });
    await expect(other.computerAction({ action: "attach", machine: "missing" })).rejects.toMatchObject({ status: 409 });
    expect(await other.computerAction({ action: "attach", machine: existing.name })).toMatchObject({
      status: "paused",
      computer: { name: existing.name },
    });
    expect((await other.getComputers(true)).computer.status).toBe("paused");
    expect(servers.instabox.state.creates).toHaveLength(count);
    await expect(other.computerAction({ action: "attach", machine: existing.id })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("unpair closes the relay socket and refuses a reconnect", async () => {
    const desktops = (await api.listDesktops()).desktops;
    const id = desktops[0]!.id;
    await api.revokeDesktop(id);
    expect((await api.listDesktops()).desktops.find((d) => d.id === id)).toBeUndefined();
    expect(await relayStatus(id)).toBe(403);
  });
});
