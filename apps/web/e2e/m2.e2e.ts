import { createApiClient, type ApiClient } from "@duckbot/data";
import type { McpServerInfo, TurnState } from "@duckbot/domain";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { changeD1, startServers, type Servers } from "./servers";

/**
 * Turn loop, Permissions, Vault v2, Tools, and Desktop auth, headless. The Echo Model
 * (`duckbot-echo`) drives tools from probes (`/send`, `/fail`, ...); every external service is
 * a local fake (`@duckbot/harness/testing`). No live paid API is called.
 */

const BOT = "chief-of-staff";
let servers: Servers;
let api: ApiClient;
let socket: WebSocket;
const frames: Array<{ type: string; name?: string; value?: unknown; delta?: string }> = [];

beforeAll(async () => {
  servers = await startServers({ webPort: 3101, emulatePort: 4115, fakePort: 4199 });
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "E2E", email: `m2-${crypto.randomUUID()}@example.test`, password: "password-e2e-1" });
  // Echo Model: no BYOK Key, no network.
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: null,
    backup: null,
  });
  // New Bots start read-only (first look). Leave it for "Ask for changes".
  await api.updatePolicy(BOT, { preset: "ask-for-changes" });

  const { ticket } = await api.wsTicket(BOT);
  socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  socket.on("message", (data) => frames.push(JSON.parse((data as Buffer).toString("utf8")) as (typeof frames)[number]));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
});

afterAll(() => {
  socket?.close();
  servers?.stop();
});

function send(text: string, runId = `run_${crypto.randomUUID()}`): string {
  const id = crypto.randomUUID();
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [{ id: `msg_${id}`, role: "user", content: text, parts: [{ type: "text", content: text }] }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  return runId;
}

async function until<T>(fn: () => Promise<T | undefined>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 200));
  }
}

const FINAL = new Set(["done", "failed", "stopped"]);

async function turn(runId: string, statuses: ReadonlySet<string> = FINAL): Promise<TurnState> {
  try {
    return await until(async () => (await api.listTurns(BOT)).find((t) => t.runId === runId && statuses.has(t.status)));
  } catch {
    const turns = (await api.listTurns(BOT)).slice(-3).map((t) => ({
      runId: t.runId,
      status: t.status,
      startedAt: t.startedAt,
      endedAt: t.endedAt,
      steps: t.steps.map((x) => [x.toolName, x.status, x.startedAt, x.endedAt]),
    }));
    const messages = (await api.listMessages(BOT))
      .slice(-3)
      .map((m) => ({ role: m.role, runId: m.runId, delivery: m.delivery }));
    const logs = servers
      .logs()
      .split("\n")
      .filter((l) => l.includes(runId) || /error|crash/i.test(l))
      .slice(-15);
    throw new Error(`turn ${runId} not ${[...statuses].join("/")}: ${JSON.stringify({ turns, messages, logs })}`);
  }
}

async function lastAssistantText(): Promise<string> {
  const messages = await api.listMessages(BOT);
  const last = [...messages].reverse().find((m) => m.role === "assistant");
  return (last?.parts ?? []).map((p) => (p.type === "text" ? p.content : "")).join("");
}

describe("turn loop and permissions", () => {
  it("answers with the Echo Model", async () => {
    const runId = send("hello echo");
    expect((await turn(runId)).status).toBe("done");
    expect(await lastAssistantText()).toContain("Echo: hello echo");
  });

  it("asks before a send, runs it exactly once after Approve, and refuses a second answer", async () => {
    const runId = send("/send sam@example.com lunch?");
    expect((await turn(runId, new Set(["waiting"]))).status).toBe("waiting");
    const [approval] = await api.listApprovals(BOT, "pending");
    expect(approval?.actionClass).toBe("send");

    const approved = await api.resolveApproval(BOT, approval!.id, { approved: true });
    expect(approved.status).toBe("approved");
    await expect(api.resolveApproval(BOT, approval!.id, { approved: true })).rejects.toMatchObject({ status: 409 });

    await until(async () => ((await lastAssistantText()).includes("Done:") ? true : undefined));
    const turns = await api.listTurns(BOT);
    const sendSteps = turns.flatMap((t) => t.steps).filter((s) => s.toolName === "echo_send" && s.status === "done");
    expect(sendSteps).toHaveLength(1);
  });

  it("never allows destructive actions permanently (server rule)", async () => {
    await expect(api.updatePolicy(BOT, { levels: { destructive: "allow" } })).rejects.toMatchObject({ status: 409 });
    await expect(api.updatePolicy(BOT, { levels: { spend: "allow" } })).rejects.toMatchObject({ status: 409 });
  });

  it("shows a failed step as an error badge", async () => {
    const runId = send("/fail");
    const t = await turn(runId);
    expect(t.failedSteps).toBeGreaterThanOrEqual(1);
  });

  it("reads a steer message before the next step", async () => {
    const runId = send("/slowstep 2");
    await turn(runId, new Set(["working"]));
    send("also check Friday");
    await turn(runId);
    await until(async () => ((await lastAssistantText()).includes("also check Friday") ? true : undefined));
  });

  it("stops a turn", async () => {
    const runId = send("/slowstep 20");
    await turn(runId, new Set(["working"]));
    expect((await api.stopRun(BOT, runId)).stopped).toBe(true);
    expect((await turn(runId)).status).toBe("stopped");
  });

  it("pauses all active turns (kill switch)", async () => {
    const runId = send("/slowstep 20");
    await turn(runId, new Set(["working"]));
    expect((await api.pauseAll()).stopped).toBeGreaterThanOrEqual(1);
    expect((await turn(runId)).status).toBe("stopped");
  });

  it("redacts a Secret from tool output, messages, and logs (canary)", async () => {
    const canary = `canary-${crypto.randomUUID()}`;
    await api.saveSecret({
      name: "E2E_CANARY",
      kind: "tool",
      vendor: null,
      binding: { host: "canary.example.com", header: "x-canary", scheme: "" },
      value: canary,
    });
    const runId = send("/canary E2E_CANARY canary.example.com");
    await turn(runId);
    const messages = JSON.stringify(await api.listMessages(BOT));
    expect(messages).not.toContain(canary);
    expect(JSON.stringify(await api.listTurns(BOT))).not.toContain(canary);
    expect(JSON.stringify(frames)).not.toContain(canary);
    expect(servers.logs()).not.toContain(canary);
  });

  it("reports usage with Coding Agent limits unavailable (M3)", async () => {
    const usage = await api.getUsage(7);
    expect(usage.codingAgents.status).toBe("unavailable");
    expect(usage.bots.days).toHaveLength(7);
  });
});

describe("tools", () => {
  it("connects an App through Composio and calls it without leaking the key", async () => {
    const key = `ck-e2e-${crypto.randomUUID()}`;
    await api.saveSecret({
      name: "COMPOSIO_API_KEY",
      kind: "composio-key",
      vendor: null,
      binding: { host: new URL(servers.fakeUrl).host, header: "x-api-key", scheme: "" },
      value: key,
    });
    expect((await api.listApps()).configured).toBe(true);
    const link = await api.connectApp("gmail");
    expect(link.redirectUrl).toContain("gmail");
    await fetch(`${servers.fakeUrl}/__fake/composio/connect`, {
      method: "POST",
      body: JSON.stringify({ toolkit: "gmail", identity: "sam@example.com" }),
    });
    const apps = await api.refreshApps();
    expect(apps.connections.find((c) => c.toolkit === "gmail")).toMatchObject({
      status: "connected",
      accountLabel: "sam@example.com",
    });
    await expect(api.connectApp("gmail")).rejects.toThrow("Gmail is already connected.");
    const suggestions = await api.suggestions(BOT, "@", "gm");
    expect(suggestions.find((s) => s.id === "gmail")?.available).toBe(true);

    // The Bot runs an App tool without a question only after a search gives it the class `read`.
    await turn(send("/app read email"));
    const runId = send("/useapp GMAIL_FETCH_EMAILS {}");
    await turn(runId);
    const text = await lastAssistantText();
    expect(text).toContain("Lunch on Friday?");
    expect(text).not.toContain(key);
    expect(servers.logs()).not.toContain(key);

    const webhook = await api.getAppsWebhook();
    expect(webhook.url).toMatch(/\/api\/webhooks\/composio\/[a-f0-9]{64}$/);
    const unsigned = await fetch(webhook.url, { method: "POST", body: "{}" });
    expect(unsigned.status).toBe(401);
  });

  it("adds custom MCP servers with one name, confirms classes, and finds and runs each tool through the gate", async () => {
    await api.saveSecret({
      name: "FAKE_MCP_TOKEN",
      kind: "tool",
      vendor: null,
      binding: { host: new URL(servers.fakeUrl).host, header: "authorization", scheme: "Bearer " },
      value: "mcp-e2e-token-0001",
    });
    // JSON answers, streamed answers, and a redirect at the same origin.
    for (const path of ["/mcp", "/mcp/stream", "/mcp/moved"]) {
      const server = (await api.addMcpServer({
        name: "Fake",
        url: `${servers.fakeUrl}${path}`,
        authSecretName: "FAKE_MCP_TOKEN",
      })) as McpServerInfo;
      expect(server.tools.map((t) => t.name).sort()).toEqual(["delete_record", "lookup"]);
      await api.confirmMcpTools(server.id, { tools: [{ name: "lookup", actionClass: "read" }] });
    }
    const added = await api.listMcpServers();
    expect(added).toHaveLength(3);
    const mcpTool = (server: { id: string }, name: string) => `mcp_fake_${server.id.slice(4, 12)}_${name}`;
    await turn(send('/tool find_mcp_tools {"query":"record"}'));
    const found = await lastAssistantText();
    for (const server of added) expect(found).toContain(mcpTool(server, "lookup"));
    // The User did not confirm this tool: the search does not show it, and its exact name runs nothing.
    expect(found).not.toContain("delete_record");
    await turn(send(`/tool use_mcp_tool {"tool":"${mcpTool(added[0]!, "delete_record")}","arguments":{}}`));
    expect(await lastAssistantText()).toContain("not available");
    for (const server of added) {
      const input = { tool: mcpTool(server, "lookup"), arguments: { id: server.id } };
      const runId = send(`/tool use_mcp_tool ${JSON.stringify(input)}`);
      await turn(runId);
      const text = await lastAssistantText();
      expect(text).toContain("record ok");
      expect(text).not.toContain("mcp-e2e-token-0001");
    }
    const calls = async () => {
      const state = (await (await fetch(`${servers.fakeUrl}/__fake/state`)).json()) as {
        mcpCalls: Array<{ path: string; name: string; arguments: { id?: string } }>;
      };
      return state.mcpCalls;
    };
    expect((await calls()).map((c) => [c.path, c.arguments.id])).toEqual(
      added.map((s) => [new URL(s.url).pathname.replace("/moved", ""), s.id]),
    );

    // A confirmed `Delete` tool asks first, and the Approval shows the server, the tool and its input.
    await api.confirmMcpTools(added[0]!.id, { tools: [{ name: "delete_record", actionClass: "destructive" }] });
    const input = { tool: mcpTool(added[0]!, "delete_record"), arguments: { id: "r1" } };
    const asked = send(`/tool use_mcp_tool ${JSON.stringify(input)}`);
    expect((await turn(asked, new Set(["waiting"]))).status).toBe("waiting");
    const [approval] = await api.listApprovals(BOT, "pending");
    expect(approval).toMatchObject({
      actionClass: "destructive",
      summary: "Fake: delete_record",
      input: { server: "Fake", name: "delete_record", arguments: { id: "r1" } },
    });
    expect((await calls()).filter((c) => c.name === "delete_record")).toEqual([]);
    await api.resolveApproval(BOT, approval!.id, { approved: true });
    const deletes = await until(async () => {
      const done = (await calls()).filter((c) => c.name === "delete_record");
      return done.length > 0 && (await lastAssistantText()).includes("record ok") ? done : undefined;
    });
    expect(deletes).toMatchObject([{ arguments: { id: "r1" } }]);

    for (const server of added) await api.removeMcpServer(server.id);
    expect(await api.listMcpServers()).toHaveLength(0);
  });

  it("connects Infisical (fake) and keeps the client secret write-only", async () => {
    const status = await api.connectInfisical({
      siteUrl: servers.fakeUrl,
      clientId: "fake-client-id",
      clientSecret: "fake-client-secret-123",
      projectId: "proj_1",
      environment: "prod",
      secretPath: "/duckbot",
      agentVaultProjectId: null,
    });
    expect(status.infisical?.clientId).toBe("fake-client-id");
    expect(JSON.stringify(status)).not.toContain("fake-client-secret-123");
    expect((await api.setVaultDefault({ backend: "infisical" })).defaultBackend).toBe("infisical");
    await api.setVaultDefault({ backend: "built-in" });
    expect((await api.disconnectInfisical()).infisical).toBeNull();
  });

  it("reviews, installs, suggests, and removes a Skill pinned to a commit", async () => {
    await expect(api.reviewSkill({ source: "github", repo: "acme/skills", path: "" })).rejects.toMatchObject({
      status: 400,
      message: "This repository has multiple Skills. Paste the GitHub folder link for one Skill.",
    });
    const review = await api.reviewSkill({ source: "github", repo: "acme/skills", path: "skills/weekly-review" });
    expect(review.files.find((f) => f.path === "scripts/collect.sh")?.isScript).toBe(true);
    expect(review.actionClasses).toContain("execute");
    const skill = await api.installSkill({ reviewId: review.reviewId });
    expect(skill.commitSha).toBe(review.commitSha);
    await expect(api.installSkill({ reviewId: review.reviewId })).rejects.toMatchObject({ status: 404 });
    expect((await api.suggestions(BOT, "/")).map((s) => s.id)).toContain(skill.slug);
    expect(await api.readSkillFile(skill.slug, "scripts/collect.sh")).toEqual({
      path: "scripts/collect.sh",
      content: "#!/bin/sh\necho collect\n",
      truncated: false,
    });
    await expect(api.readSkillFile(skill.slug, "../other/SKILL.md")).rejects.toMatchObject({ status: 404 });
    expect(await api.checkSkills()).toEqual({ updates: [], missing: [] });
    await api.removeSkill(skill.slug);
    expect(await api.listSkills()).toHaveLength(0);
    // The Bot continues to work, also when the User still calls the removed Skill.
    expect((await turn(send("/weekly-review plan"))).status).toBe("done");
  });

  it("keeps the tag of a Skill, asks before its source changes, and removes a Skill named `review`", async () => {
    const link = { source: "github" as const, repo: "acme/skills", path: "skills/review" };
    await expect(api.reviewSkill({ ...link, ref: "gone" })).rejects.toMatchObject({ status: 404 });
    const first = await api.reviewSkill({ ...link, ref: "v1" });
    expect(await api.installSkill({ reviewId: first.reviewId })).toMatchObject({ slug: "review", ref: "v1" });
    expect(await api.reviewSkillUpdate("review")).toMatchObject({ ref: "v1", replacesSource: null });
    expect((await api.readSkillFile("review", "SKILL.md")).content).toContain("# Review");

    const other = { ...link, repo: "fork/skills" };
    const refused = await api.reviewSkill(other);
    expect(refused.replacesSource).toEqual({ ...link, ref: "v1" });
    await expect(api.installSkill({ reviewId: refused.reviewId })).rejects.toMatchObject({ status: 400 });
    expect(await api.listSkills()).toMatchObject([{ repo: "acme/skills", ref: "v1" }]);
    const { reviewId } = await api.reviewSkill(other);
    expect(await api.installSkill({ reviewId, confirmSourceChange: true })).toMatchObject({
      repo: "fork/skills",
      ref: null,
    });
    await api.removeSkill("review");
    expect(await api.listSkills()).toHaveLength(0);
  });
});

describe("Desktop auth", () => {
  it("lists only real Desktop sign-in providers without a session", async () => {
    const response = await fetch(`${servers.webUrl}/api/auth/desktop/providers`, {
      headers: { origin: "tauri://localhost" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const providers = await response.json();
    expect(Array.isArray(providers)).toBe(true);
    expect(providers).toEqual(["google", "github"].filter((name) => (providers as string[]).includes(name)));
  });

  it("opens the same account and Bots after Desktop signs in with a web account", async () => {
    const credentials = { email: `web-${crypto.randomUUID()}@example.test`, password: "password-e2e-1" };
    const web = await fetch(`${servers.webUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: servers.webUrl, "content-type": "application/json" },
      body: JSON.stringify({ ...credentials, name: "Web" }),
    });
    expect(web.status).toBe(200);
    const cookie = web.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const browser = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "cookie" },
      fetch: (input, init) => fetch(input, { ...init, headers: { cookie } }),
    });
    let token: string | null = null;
    const desktop = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (value) => void (token = value) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", "tauri://localhost");
        return fetch(input, { ...init, headers });
      },
    });
    await desktop.signInEmail(credentials);
    expect((await desktop.me()).user.id).toBe((await browser.me()).user.id);
    const bots = await browser.listBots();
    expect(bots).toHaveLength(1);
    expect((await desktop.listBots()).map((bot) => bot.id)).toEqual(bots.map((bot) => bot.id));
  });

  it("trusts the Tauri origin for sign-up and bearer calls", async () => {
    const origin = "tauri://localhost";
    const preflight = await fetch(`${servers.webUrl}/api/me`, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" },
    });
    expect(preflight.status).toBeLessThan(300);
    expect(preflight.headers.get("access-control-allow-origin")).toMatch(/tauri:\/\/localhost|\*/);

    const signUp = await fetch(`${servers.webUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Tauri",
        email: `tauri-${crypto.randomUUID()}@example.test`,
        password: "password-e2e-1",
      }),
    });
    expect(signUp.status).toBe(200);
    const token = signUp.headers.get("set-auth-token");
    expect(token).toBeTruthy();
    const me = await fetch(`${servers.webUrl}/api/me`, { headers: { origin, authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
  });

  async function browserReturn(desktop: boolean) {
    const jar = new Map<string, string>();
    const keep = (res: Response) => {
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const [name, ...rest] = (pair ?? "").split("=");
        if (name) jar.set(name.trim(), rest.join("="));
      }
    };
    const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const state = "0123456789abcdef0123456789abcdef";

    const start = await fetch(
      `${servers.webUrl}/api/auth/desktop/start?provider=fake${desktop ? "&surface=desktop" : ""}&state=${state}`,
      {
        redirect: "manual",
      },
    );
    expect(start.status).toBe(302);
    keep(start);
    const authorize = await fetch(start.headers.get("location")!, { redirect: "manual" });
    const callback = await fetch(authorize.headers.get("location")!, {
      redirect: "manual",
      headers: { cookie: cookie() },
    });
    keep(callback);
    return { callback, cookie, jar, state };
  }

  async function checkExchange(
    deepLink: URL,
    { state, jar }: { state: string; jar: Map<string, string> },
    origin: Record<string, string>,
  ) {
    expect(deepLink.protocol).toBe("duckbot:");
    expect(deepLink.searchParams.get("state")).toBe(state);
    const code = deepLink.searchParams.get("code")!;
    expect(code).toMatch(/^[A-Za-z0-9_-]{16,256}$/);
    expect(deepLink.toString()).not.toContain(jar.get("better-auth.session_token") ?? "no-token");

    const exchange = await fetch(`${servers.webUrl}/api/auth/desktop/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json", ...origin },
      body: JSON.stringify({ code }),
    });
    expect(exchange.status).toBe(200);
    const token = exchange.headers.get("set-auth-token");
    expect(token).toBeTruthy();
    const me = await fetch(`${servers.webUrl}/api/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe("desktop.user@example.com");
    // The app has its own session: its log out does not log out the browser.
    const browserToken = decodeURIComponent(jar.get("better-auth.session_token")!);
    expect(browserToken.split(".")[0]).not.toBe(token!.split(".")[0]);
    const signOut = await fetch(`${servers.webUrl}/api/auth/sign-out`, {
      method: "POST",
      headers: { "content-type": "application/json", ...origin, authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(signOut.status).toBe(200);
    const status = async (headers: Record<string, string>) =>
      (await fetch(`${servers.webUrl}/api/me`, { headers })).status;
    expect(await status({ authorization: `Bearer ${token}` })).toBe(401);
    expect(await status({ cookie: `better-auth.session_token=${jar.get("better-auth.session_token")}` })).toBe(200);

    const again = await fetch(`${servers.webUrl}/api/auth/desktop/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(again.status).toBe(401);
  }
  it("returns directly to mobile and exchanges the fake provider code once", async () => {
    const { callback, cookie, jar, state } = await browserReturn(false);
    const finishUrl = new URL(callback.headers.get("location")!, servers.webUrl);
    expect(finishUrl.pathname).toBe("/api/auth/desktop/finish");
    const finish = await fetch(finishUrl, { redirect: "manual", headers: { cookie: cookie() } });
    const deepLink = new URL(finish.headers.get("location")!, servers.webUrl);
    expect(deepLink.host).toBe("auth");
    expect(deepLink.pathname).toBe("/callback");
    await checkExchange(deepLink, { state, jar }, { "expo-origin": "duckbot://" });
  });
  it("signs in through the system browser and exchanges a single-use code (fake provider)", async () => {
    const { callback, cookie, jar, state } = await browserReturn(true);
    const headers = { cookie: cookie(), origin: servers.webUrl, "content-type": "application/json" };
    const setPassword = () =>
      fetch(servers.webUrl + "/api/settings/password", {
        method: "POST",
        headers,
        body: JSON.stringify({ newPassword: "new-e2e-password" }),
      });
    expect((await setPassword()).status).toBe(200);
    expect((await setPassword()).status).toBe(400);
    const accounts = await fetch(servers.webUrl + "/api/auth/list-accounts", { headers });
    const linked = (await accounts.json()) as { id: string; providerId: string }[];
    expect(linked.map((a) => a.providerId)).toEqual(expect.arrayContaining(["fake", "credential"]));
    const signIn = await fetch(servers.webUrl + "/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: servers.webUrl },
      body: JSON.stringify({ email: "desktop.user@example.com", password: "new-e2e-password" }),
    });
    expect(signIn.status).toBe(200);
    const unlink = (provider: string) =>
      fetch(servers.webUrl + "/api/auth/unlink-account", {
        method: "POST",
        headers,
        body: JSON.stringify({ accountId: linked.find((a) => a.providerId === provider)!.id }),
      });
    expect((await unlink("credential")).status).toBe(200);
    expect((await unlink("fake")).status).toBe(400);
    const finishUrl = new URL(callback.headers.get("location")!, servers.webUrl);
    expect(finishUrl.pathname).toBe("/api/auth/desktop/finish");
    const finish = await fetch(finishUrl, { redirect: "manual", headers: { cookie: cookie() } });
    const success = new URL(finish.headers.get("location")!, servers.webUrl);
    expect(success.pathname).toBe("/desktop/signed-in");
    expect(success.search).toBe("");
    expect(finish.headers.get("cache-control")).toBe("no-store");
    expect((await fetch(success)).status).toBe(200);
    const deepLink = new URL("duckbot://auth/callback?" + success.hash.slice(1));
    await checkExchange(deepLink, { state, jar }, { origin: "tauri://localhost" });
  });

  describe("sign-in methods (#217)", () => {
    const PASSWORD = "password-e2e-1";
    const AT = "/chat/chief-of-staff?settings=account&show=sign-in";
    const atProvider = (user: object) =>
      fetch(`${servers.fakeUrl}/__fake/sign-in`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(user),
      });
    afterAll(() => atProvider({ sub: "fake-user-1", email: "desktop.user@example.com", deny: false }));

    async function newUser() {
      const email = `methods-${crypto.randomUUID()}@example.test`;
      const jar = new Map<string, string>();
      const send = async (url: string, body?: unknown) => {
        const res = await fetch(new URL(url, servers.webUrl), {
          method: body === undefined ? "GET" : "POST",
          redirect: "manual",
          headers: {
            origin: servers.webUrl,
            cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        for (const cookie of res.headers.getSetCookie()) {
          const [name, ...value] = cookie.split(";")[0]!.split("=");
          jar.set(name!, value.join("="));
        }
        return res;
      };
      expect((await send("/api/auth/sign-up/email", { name: "Alex", email, password: PASSWORD })).status).toBe(200);
      const methods = async () =>
        (await (await send("/api/auth/list-accounts")).json()) as { id: string; providerId: string }[];
      /** The full way through the provider. Returns the page of Duck Bot that opens at the end. */
      const link = async () => {
        const start = await send("/api/auth/link-social", {
          provider: "fake",
          callbackURL: AT,
          errorCallbackURL: `${AT}&linkFailed=fake`,
          disableRedirect: true,
        });
        expect(start.status).toBe(200);
        const provider = await fetch(((await start.json()) as { url: string }).url, { redirect: "manual" });
        const callback = await send(provider.headers.get("location")!);
        return new URL(callback.headers.get("location")!, servers.webUrl).searchParams;
      };
      const unlink = (accountId: string) => send("/api/auth/unlink-account", { accountId });
      return { email, methods, link, unlink, send, jar };
    }

    it("links a provider with the same email, and keeps one method when two requests unlink both", async () => {
      const user = await newUser();
      await atProvider({ sub: `sub-${user.email}`, email: user.email, deny: false });
      expect((await user.link()).get("linkFailed")).toBeNull();
      const linked = await user.methods();
      expect(linked.map((m) => m.providerId).sort((a, b) => a.localeCompare(b))).toEqual(["credential", "fake"]);
      const answers = await Promise.all(linked.map((m) => user.unlink(m.id)));
      expect(answers.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 400]);
      const left = await user.methods();
      expect(left).toHaveLength(1);
      expect((await user.unlink(left[0]!.id)).status).toBe(400);
      expect(await user.methods()).toEqual(left);
    });

    it("does not link another email, an account of another User, or a sign-in that the User cancels", async () => {
      const user = await newUser();
      await atProvider({ sub: `sub-${user.email}`, email: "someone.else@example.com", deny: false });
      const other = await user.link();
      expect([other.get("linkFailed"), other.get("error")]).toEqual(["fake", "email_does_not_match"]);

      const owner = await newUser();
      await atProvider({ sub: `sub-${owner.email}`, email: owner.email });
      expect((await owner.link()).get("linkFailed")).toBeNull();
      await atProvider({ email: user.email });
      expect((await user.link()).get("linkFailed")).toBe("fake");

      await atProvider({ deny: true });
      expect((await user.link()).get("error")).toBe("access_denied");
      expect((await user.methods()).map((m) => m.providerId)).toEqual(["credential"]);
      // A method of another User.
      expect((await user.unlink((await owner.methods())[0]!.id)).status).toBe(400);
      expect(await owner.methods()).toHaveLength(2);
    });

    describe("Confirm it's you (#221)", () => {
      const NEXT = "password-e2e-2";
      const confirmPage = `${AT}&confirm=yes`;
      type NewUser = Awaited<ReturnType<typeof newUser>>;

      /** All sign-ins of this User are now older than one day. */
      const age = (email: string) =>
        changeD1(
          servers.stateDir,
          "UPDATE session SET created_at = created_at - 172800000 WHERE user_id = (SELECT id FROM user WHERE email = ?)",
          email,
        );
      const stale = async (user: NewUser) => (await user.send("/api/settings/confirm")).status === 403;
      /** `PATCH`, which `send` does not have. */
      const change = (user: NewUser, currentPassword: string) =>
        fetch(`${servers.webUrl}/api/settings/password`, {
          method: "PATCH",
          headers: {
            origin: servers.webUrl,
            "content-type": "application/json",
            cookie: [...user.jar].map(([k, v]) => `${k}=${v}`).join("; "),
          },
          body: JSON.stringify({ currentPassword, newPassword: NEXT }),
        });
      const signIn = (email: string, password: string) =>
        fetch(`${servers.webUrl}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { origin: "tauri://localhost", "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
      /** The way through the provider. Returns the page of Duck Bot that opens at the end. */
      const confirmAt = async (user: NewUser, browser: NewUser = user) => {
        const start = await user.send("/api/settings/confirm/provider", { provider: "fake", returnTo: confirmPage });
        expect(start.status).toBe(200);
        const { url } = (await start.json()) as { url: string };
        const token = decodeURIComponent(user.jar.get("better-auth.session_token")!);
        expect(decodeURIComponent(url)).not.toContain(token.split(".")[0]);
        const provider = await fetch(url, { redirect: "manual" });
        const callback = await browser.send(provider.headers.get("location")!);
        return new URL(callback.headers.get("location")!, servers.webUrl).searchParams;
      };

      it("refuses an old sign-in, and changes the password after the confirmation", async () => {
        const user = await newUser();
        const token = (await signIn(user.email, PASSWORD)).headers.get("set-auth-token")!;
        const phone = (path: string, method = "GET") =>
          fetch(servers.webUrl + path, { method, headers: { authorization: `Bearer ${token}` } });
        const { ticket } = (await (await phone(`/api/bots/${BOT}/ws-ticket`, "POST")).json()) as { ticket: string };
        age(user.email);
        const refused = await change(user, PASSWORD);
        expect(refused.status).toBe(403);
        expect(await refused.json()).toMatchObject({ error: { reason: "confirm_sign_in" } });
        expect((await user.unlink((await user.methods())[0]!.id)).status).toBe(403);
        expect((await user.send("/api/settings/password", { newPassword: NEXT })).status).toBe(403);

        expect((await user.send("/api/settings/confirm", { password: "wrong-password" })).status).toBe(400);
        expect(await stale(user)).toBe(true);
        expect((await user.send("/api/settings/confirm", { password: PASSWORD })).status).toBe(200);
        expect(await stale(user)).toBe(false);
        // The confirmation is for this session only.
        expect((await phone("/api/settings/confirm")).status).toBe(403);

        expect((await change(user, "wrong-password")).status).toBe(400);
        expect((await phone("/api/me")).status).toBe(200);
        expect((await change(user, PASSWORD)).status).toBe(200);
        expect((await phone("/api/me")).status).toBe(401);
        expect((await user.send("/api/me")).status).toBe(200);
        // A ticket from before the log out opens no chat.
        const opened = await new Promise<boolean>((resolve) => {
          const late = new WebSocket(api.chatSocketUrl(BOT, ticket));
          late.on("open", () => (late.close(), resolve(true)));
          late.on("error", () => resolve(false));
        });
        expect(opened).toBe(false);
        expect((await signIn(user.email, PASSWORD)).status).toBe(401);
        expect((await signIn(user.email, NEXT)).status).toBe(200);
      });

      it("confirms with a linked method, and then sets a first password", async () => {
        const user = await newUser();
        await atProvider({ sub: `sub-${user.email}`, email: user.email, deny: false });
        expect((await user.link()).get("linkFailed")).toBeNull();
        const password = (await user.methods()).find((m) => m.providerId === "credential")!;
        expect((await user.unlink(password.id)).status).toBe(200);
        age(user.email);
        expect((await user.send("/api/settings/password", { newPassword: NEXT })).status).toBe(403);
        const page = await confirmAt(user);
        expect([page.get("confirmed"), page.get("show"), page.get("confirm")]).toEqual(["1", "sign-in", "yes"]);
        expect((await user.methods()).map((m) => m.providerId)).toEqual(["fake"]);
        expect(await stale(user)).toBe(false);
        // Only a verified email can get a password.
        expect((await user.send("/api/settings/password", { newPassword: NEXT })).status).toBe(403);
        changeD1(servers.stateDir, "UPDATE user SET email_verified = 1 WHERE email = ?", user.email);
        expect((await user.send("/api/settings/password", { newPassword: NEXT })).status).toBe(200);
        expect((await signIn(user.email, NEXT)).status).toBe(200);
      });

      it("does not confirm with another account, a canceled sign-in, or in another browser", async () => {
        const user = await newUser();
        await atProvider({ sub: `sub-${user.email}`, email: user.email, deny: false });
        await user.link();
        const other = await newUser();
        await atProvider({ sub: `sub-${other.email}`, email: other.email });
        await other.link();
        age(user.email);
        const before = await user.methods();
        const who = async () => ((await (await user.send("/api/me")).json()) as { user: { email: string } }).user.email;
        const failsWith = async () => {
          const page = await confirmAt(user);
          expect(page.get("confirmFailed")).toBe("fake");
          expect(page.get("confirmed")).toBeNull();
          expect(await stale(user)).toBe(true);
          expect(await user.methods()).toEqual(before);
          expect(await who()).toBe(user.email);
        };
        // The account of another User, also with the email of this User.
        await failsWith();
        await atProvider({ email: user.email });
        await failsWith();
        // An account that nobody linked, with the same email.
        await atProvider({ sub: "sub-nobody", email: user.email });
        await failsWith();
        await atProvider({ sub: "sub-nobody", email: "someone.else@example.com" });
        await failsWith();
        await atProvider({ sub: `sub-${user.email}`, email: user.email, deny: true });
        await failsWith();
        // The answer of the provider goes to another browser: the state cookie is not there.
        await atProvider({ deny: false });
        expect((await confirmAt(user, other)).get("confirmed")).toBeNull();
        expect(await stale(user)).toBe(true);

        const start = (body: object, origin = servers.webUrl) =>
          fetch(`${servers.webUrl}/api/settings/confirm/provider`, {
            method: "POST",
            headers: {
              origin,
              "content-type": "application/json",
              cookie: [...user.jar].map(([k, v]) => `${k}=${v}`).join("; "),
            },
            body: JSON.stringify(body),
          });
        const good = { provider: "fake", returnTo: AT };
        expect((await start(good, "https://evil.example")).status).toBe(403);
        expect((await start({ ...good, returnTo: "//evil.example/" })).status).toBe(400);
        expect((await start({ ...good, provider: "google" })).status).toBe(400);
        // The mark of a confirmation cannot come from a client.
        const forged = await user.send("/api/auth/link-social", {
          provider: "fake",
          callbackURL: AT,
          additionalData: { serverContext: { confirmSessionId: "x" } },
        });
        expect(forged.status).toBe(403);
      });
    });
  });
});
