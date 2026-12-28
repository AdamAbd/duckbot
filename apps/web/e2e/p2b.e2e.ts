import { createApiClient, signedOAuthQuery, type ApiClient } from "@duckbot/data";
import { CONTROL_PLANE_TOOLS, type TaskView } from "@duckbot/domain";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import WebSocket from "ws";
import { connectAgent, type ConnectedAgent } from "./p2b-mcp-client";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave B (M7 Kanban + MCP Control Plane), headless, against real workerd. The external
 * agent is the official MCP client SDK: Dynamic Client Registration, authorization code + PKCE,
 * consent, then Streamable HTTP with the bearer token. No vendor CLI and no paid API.
 */

const FORBIDDEN = /approv|secret|vault|policy|delete|remove|forget|destroy|credential/i;
let servers: Servers;
let api: ApiClient;
let token: string | null = null;
const agents: ConnectedAgent[] = [];
const ALL = "tasks:read tasks:write channels:post bots:message offline_access";

beforeAll(async () => {
  servers = await startServers({ webPort: 3117, emulatePort: 4127, fakePort: 4187 });
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({
    name: "Alex Doe",
    email: `p2b-${crypto.randomUUID()}@example.test`,
    password: "password-e2e-1",
  });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "low" },
    backup: null,
  });
  await api.createBot({ name: "Research Bot", character: "research-bot" });
  await api.createBot({ name: "Code Bot", character: "code-bot" });
}, 240_000);

afterAll(async () => {
  for (const a of agents) await a.close().catch(() => undefined);
  servers?.stop();
});

async function until<T>(
  fn: () => Promise<T | undefined | null | false>,
  timeoutMs = 30_000,
  label = "condition",
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v !== undefined && v !== null && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}\n${servers.logs().slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/**
 * The User's browser step: open the authorization URL with the signed-in session, follow the
 * redirect to the consent screen, press Allow (or Deny). Returns the redirect with the code.
 */
async function approve(authorizationUrl: URL, accept = true, scope?: string): Promise<string> {
  const res = await fetch(authorizationUrl, {
    headers: { authorization: `Bearer ${token}`, origin: servers.webUrl },
    redirect: "manual",
  });
  // A browser gets a 302; a fetch with a session gets Better Auth's `{ redirect, url }` JSON.
  const location = res.headers.get("location") ?? (res.ok ? ((await res.json()) as { url?: string }).url : undefined);
  if (!location) throw new Error(`authorize did not redirect (${res.status}): ${await res.text()}`);
  const consent = new URL(location, servers.webUrl);
  expect(consent.pathname).toBe("/oauth/consent");
  const info = await api.consentInfo({
    client_id: consent.searchParams.get("client_id")!,
    scope: consent.searchParams.get("scope") ?? undefined,
  });
  expect(info.scopes.length).toBeGreaterThan(0);
  const oauthQuery = signedOAuthQuery(consent.search);
  if (!oauthQuery) throw new Error(`no signed query in ${consent.search}`);
  const { url } = await api.decideConsent({ accept, oauthQuery, ...(scope ? { scope } : {}) });
  if (!url) throw new Error("the agent has no safe address");
  return url;
}

/** Connect an agent; `allow` narrows the scopes on the consent screen (default: all requested). */
async function agent(name: string, allow?: string): Promise<ConnectedAgent> {
  const a = await connectAgent({
    mcpUrl: `${servers.webUrl}/mcp`,
    name,
    scope: ALL,
    authorize: (u) => approve(u, true, allow),
  });
  agents.push(a);
  return a;
}

describe("M7 Kanban board", () => {
  let research: TaskView;
  let code: TaskView;

  it("lists all Bot Tasks on one board and filters by Bot, status and label", async () => {
    research = await api.createTask({ bot: "research-bot", title: "Collect competitor prices", labels: ["pricing"] });
    code = await api.createTask({ bot: "code-bot", title: "Ship the price page", labels: ["web"] });
    await api.createTask({ bot: "chief-of-staff", title: "Weekly summary", status: "blocked" });
    expect(research).toMatchObject({ status: "todo", origin: { kind: "user" }, lease: null, thread: null });

    const all = await api.listTasks();
    const titles = all.map((t) => t.title);
    expect(titles).toEqual(
      expect.arrayContaining(["Collect competitor prices", "Ship the price page", "Weekly summary"]),
    );
    expect((await api.listTasks({ bot: "code-bot" })).map((t) => t.title)).toEqual(["Ship the price page"]);
    expect((await api.listTasks({ status: "blocked" })).map((t) => t.title)).toEqual(["Weekly summary"]);
    expect((await api.listTasks({ label: "pricing" })).map((t) => t.id)).toEqual([research.id]);
    // Cards never show money: no cost field on a Task.
    expect(JSON.stringify(all)).not.toMatch(/cost|usd|price_usd|\$\d/i);
  });

  it("drags a Task between columns; a wrong move is refused", async () => {
    const moved = await api.moveTask(research.id, { status: "in_progress" });
    expect(moved).toMatchObject({ status: "in_progress", lease: null });
    expect((await api.moveTask(research.id, { status: "done" })).status).toBe("done");
    await expect(api.moveTask(research.id, { status: "in_progress" })).rejects.toMatchObject({ status: 409 });
    expect((await api.moveTask(research.id, { status: "todo" })).status).toBe("todo");
    expect((await api.getTask(research.id)).status).toBe("todo");
    await expect(api.getTask("task_missing")).rejects.toMatchObject({ status: 404 });
  });

  it("edits labels and dependencies from the Task detail", async () => {
    const updated = await api.updateTask(code.id, { labels: ["web", "launch"], dependsOn: [research.id] });
    expect(updated).toMatchObject({ labels: ["web", "launch"], dependsOn: [research.id] });
  });
});

describe("M7 MCP Control Plane (OAuth 2.1)", () => {
  let full: ConnectedAgent;
  let task: TaskView;

  it("refuses /mcp without a token and points to the resource metadata", async () => {
    const res = await fetch(`${servers.webUrl}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/resource_metadata=/);
    const meta = (await (await fetch(`${servers.webUrl}/.well-known/oauth-protected-resource/mcp`)).json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(meta.resource).toBe(`${servers.webUrl}/mcp`);
    expect(meta.authorization_servers.length).toBe(1);
  });

  it("an external agent completes OAuth 2.1 (DCR, PKCE, consent) and sees only bounded tools", async () => {
    full = await agent("Release Agent");
    const tools = await full.tools();
    expect(tools.sort()).toEqual(CONTROL_PLANE_TOOLS.map((t) => t.name).sort());
    for (const name of tools) expect(name).not.toMatch(FORBIDDEN);
    const listed = await api.listAgents();
    expect(listed.find((a) => a.name === "Release Agent")).toBeTruthy();
  });

  it("the agent claims and updates a Task; the board shows its Lease", async () => {
    task = await api.createTask({ bot: "code-bot", title: "Fix the checkout bug", labels: ["bug"] });
    const listed = await full.call("list_tasks", { label: "bug" });
    expect((listed.value as Array<{ id: string }>).map((t) => t.id)).toEqual([task.id]);

    const claimed = await full.call("claim_task", { taskId: task.id });
    expect(claimed.isError).toBe(false);
    expect(claimed.value).toMatchObject({ status: "in_progress", lease: { holder: "Release Agent", kind: "agent" } });

    const updated = await full.call("update_task", {
      taskId: task.id,
      detail: "PR #42",
      link: "https://github.com/acme/shop/pull/42",
    });
    expect(updated.value).toMatchObject({ detail: "PR #42", link: "https://github.com/acme/shop/pull/42" });

    const seen = await api.getTask(task.id);
    expect(seen.lease).toMatchObject({ holderKind: "agent", holderName: "Release Agent" });
    expect(seen.link).toBe("https://github.com/acme/shop/pull/42");

    const done = await full.call("update_task", { taskId: task.id, status: "done" });
    expect(done.value).toMatchObject({ status: "done", lease: null });
  });

  it("concurrent claims from two agents give exactly one Lease (zero duplicate claims)", async () => {
    const second = await agent("Night Agent");
    const target = await api.createTask({ bot: "research-bot", title: "Rank the pricing pages" });
    const attempts = await Promise.all(
      Array.from({ length: 10 }, (_, i) => (i % 2 ? full : second).call("claim_task", { taskId: target.id })),
    );
    // Each agent sends 5 claims at once. One agent wins; its other claims renew its own Lease.
    // The other agent gets only refusals: one holder, zero duplicate claims.
    const wins = attempts.filter((a) => !a.isError);
    const holders = new Set(wins.map((w) => (w.value as { lease: { holder: string } }).lease.holder));
    expect(holders.size).toBe(1);
    const holder = [...holders][0]!;
    const loserAttempts = attempts.filter((_, i) => (i % 2 ? "Release Agent" : "Night Agent") !== holder);
    expect(loserAttempts).toHaveLength(5);
    expect(loserAttempts.every((a) => a.isError && /leased by/.test(String(a.value)))).toBe(true);
    expect((await api.getTask(target.id)).lease).toMatchObject({ holderKind: "agent", holderName: holder });
    const loser = holder === "Release Agent" ? second : full;
    expect((await loser.call("claim_task", { taskId: target.id })).isError).toBe(true);
    // The loser cannot update or release it either.
    expect((await loser.call("update_task", { taskId: target.id, status: "done" })).isError).toBe(true);
    expect((await loser.call("release_task", { taskId: target.id })).isError).toBe(true);
    // The User can always release from the board.
    expect(await api.releaseTask(target.id)).toMatchObject({ status: "todo", lease: null });
  });

  it("a Task that waits on other Tasks cannot be claimed", async () => {
    const first = await api.createTask({ bot: "code-bot", title: "Write the schema" });
    const next = await api.createTask({ bot: "research-bot", title: "Load the data", dependsOn: [first.id] });
    const refused = await full.call("claim_task", { taskId: next.id });
    expect(refused.isError).toBe(true);
    expect(String(refused.value)).toMatch(/waits on other Tasks/);
    await api.moveTask(first.id, { status: "done" });
    expect((await full.call("claim_task", { taskId: next.id })).isError).toBe(false);
  });

  it("shows the Approval of the Run on its Task until the User decides", async () => {
    await api.updatePolicy("code-bot", { preset: "ask-for-changes" });
    // Code Bot works on a Task of Research Bot.
    const target = await api.createTask({ bot: "research-bot", title: "Renew domain", detail: "Waiting on you" });
    const idle = await api.createTask({ bot: "code-bot", title: "Other work" });
    expect((await api.getTask(target.id)).approval).toBeUndefined();
    const { ticket } = await api.wsTicket("code-bot");
    const socket = new WebSocket(api.chatSocketUrl("code-bot", ticket));
    await new Promise<void>((resolve, reject) => {
      socket.on("open", () => resolve());
      socket.on("error", reject);
    });
    const content = `/tasksend ${target.id} bob@example.com`;
    socket.send(
      JSON.stringify({
        threadId: "main",
        runId: `run_${crypto.randomUUID()}`,
        messages: [{ id: "msg_task_1", role: "user", content, parts: [{ type: "text", content }] }],
        tools: [],
        context: [],
        state: {},
        forwardedProps: {},
      }),
    );
    const seen = await until(async () => (await api.getTask(target.id)).approval, 30_000, "Approval on the Task");
    const [pending] = await api.listApprovals("code-bot", "pending");
    expect(seen).toEqual({ id: pending!.id, botId: pending!.botId, background: false });
    expect((await api.getTask(idle.id)).approval).toBeUndefined();
    await api.resolveApproval("code-bot", pending!.id, { approved: false });
    expect((await api.listTasks()).filter((t) => t.approval)).toEqual([]);
    socket.close();
  });

  it("an expired Lease returns the Task to todo", async () => {
    const target = await api.createTask({ bot: "code-bot", title: "Short job" });
    const claimed = await full.call("claim_task", { taskId: target.id, minutes: 1 });
    expect(claimed.value).toMatchObject({ status: "in_progress" });
    const back = await until(
      async () => {
        const t = await api.getTask(target.id);
        return t.status === "todo" && t.lease === null ? t : undefined;
      },
      100_000,
      "lease expiry",
    );
    expect(back.status).toBe("todo");
  }, 120_000);

  it("an agent the User allowed only to read cannot see or call write tools", async () => {
    const reader = await agent("Read Agent", "tasks:read");
    expect((await reader.tools()).sort()).toEqual(["get_task", "list_tasks"]);
    await expect(reader.call("claim_task", { taskId: task.id })).rejects.toThrow(/not found/);
  });

  it("posts to a Channel and messages a Bot through the Control Plane", async () => {
    await api.createChannel({ name: "release-desk", description: "Release notes.", bots: ["code-bot"] });
    const channels = await full.call("list_channels");
    expect((channels.value as Array<{ slug: string }>).map((c) => c.slug)).toContain("release-desk");
    const posted = await full.call("post_to_channel", { channel: "release-desk", markdown: "Build 12 is green." });
    const { threadId } = posted.value as { threadId: string };
    const thread = await api.getThread("release-desk", threadId);
    expect(thread.thread.opening.markdown).toBe("From Release Agent:\n\nBuild 12 is green.");
    const bots = await full.call("list_bots");
    expect((bots.value as Array<{ slug: string }>).map((b) => b.slug)).toContain("code-bot");
    const messaged = await full.call("message_bot", { bot: "code-bot", message: "Please check build 12." });
    expect(messaged.value).toMatchObject({ status: "started" });
    expect((await full.call("message_bot", { bot: "nobody", message: "hi" })).isError).toBe(true);
  });

  const removeAgent = async (name: string) => {
    const { clientId } = (await api.listAgents()).find((a) => a.name === name)!;
    await api.revokeAgent(clientId);
    expect((await api.listAgents()).some((a) => a.name === name)).toBe(false);
  };
  const mcpStatus = async (accessToken: string) =>
    (
      await fetch(`${servers.webUrl}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })
    ).status;
  const refresh = async (a: ConnectedAgent, refreshToken: string) => {
    const res = await fetch(`${servers.webUrl}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: a.provider.info!.client_id,
        resource: `${servers.webUrl}/mcp`,
      }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, string | undefined> };
  };

  it("Remove in Settings cuts the agent's access at once, and it gets no new token", async () => {
    const victim = await agent("Old Agent");
    expect((await victim.call("list_tasks")).isError).toBe(false);
    const next = await refresh(victim, victim.provider.saved!.refresh_token!);
    expect(next.status).toBe(200);
    const accessToken = next.body["access_token"]!;
    expect(await mcpStatus(accessToken)).toBe(200);

    await removeAgent("Old Agent");
    expect(await mcpStatus(accessToken)).toBe(401);
    expect(await refresh(victim, next.body["refresh_token"]!)).toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
    await expect(victim.call("list_tasks")).rejects.toThrow();

    // The User allows it again. The access tokens from before the removal stay invalid.
    await new Promise((r) => setTimeout(r, 1100));
    expect(new URL(await approve(victim.provider.authorizationUrl!)).searchParams.get("code")).toBeTruthy();
    expect((await api.listAgents()).some((a) => a.name === "Old Agent")).toBe(true);
    expect(await mcpStatus(accessToken)).toBe(401);
  });

  it("a removed agent cannot use an authorization code that it still has", async () => {
    await expect(
      connectAgent({
        mcpUrl: `${servers.webUrl}/mcp`,
        name: "Late Agent",
        scope: ALL,
        authorize: async (u) => {
          const url = await approve(u);
          expect(new URL(url).searchParams.get("code")).toBeTruthy();
          await removeAgent("Late Agent");
          return url;
        },
      }),
    ).rejects.toThrow(/invalid/i);
    expect((await api.listAgents()).some((a) => a.name === "Late Agent")).toBe(false);
  });

  it("a changed consent link gives no access, and another User cannot remove an agent", async () => {
    let signed = "";
    await expect(
      connectAgent({
        mcpUrl: `${servers.webUrl}/mcp`,
        name: "Changed Agent",
        scope: ALL,
        authorize: async (u) => {
          const res = await fetch(u, {
            headers: { authorization: `Bearer ${token}`, origin: servers.webUrl },
            redirect: "manual",
          });
          const location = res.headers.get("location") ?? ((await res.json()) as { url: string }).url;
          signed = signedOAuthQuery(new URL(location, servers.webUrl).search)!;
          throw new Error("stop");
        },
      }),
    ).rejects.toThrow("stop");
    const change = (name: string, value: string) => {
      const query = new URLSearchParams(signed);
      expect(query.has(name)).toBe(true);
      query.set(name, value);
      return query.toString();
    };
    const links = [
      change("redirect_uri", "https://evil.example.org/callback"),
      change("exp", String(Math.floor(Date.now() / 1000) + 86_400)),
      change("sig", "AAAA"),
    ];
    for (const oauthQuery of links)
      for (const accept of [true, false])
        await expect(api.decideConsent({ accept, oauthQuery })).rejects.toMatchObject({ status: 400 });
    expect((await api.listAgents()).some((a) => a.name === "Changed Agent")).toBe(false);

    const { clientId } = (await api.listAgents()).find((a) => a.name === "Release Agent")!;
    let otherToken: string | null = null;
    const other = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => otherToken, onToken: (t) => void (otherToken = t) },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    const email = `p2b-other-${crypto.randomUUID()}@example.test`;
    await other.signUpEmail({ name: "Other", email, password: "password-e2e-1" });
    await expect(other.revokeAgent(clientId)).rejects.toMatchObject({ status: 404 });
    expect((await full.call("list_tasks")).isError).toBe(false);
  });

  // An agent without the MCP client library. The PKCE pair is the example of RFC 7636.
  const CALLBACK = "http://127.0.0.1:47123/callback";
  const oauth2 = (path: string, body: unknown) =>
    fetch(`${servers.webUrl}/api/auth/oauth2/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, origin: servers.webUrl },
      body: JSON.stringify(body),
    });
  const register = async (name: string) => {
    const res = await oauth2("register", {
      client_name: name,
      redirect_uris: [CALLBACK],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
      scope: "tasks:read",
    });
    return ((await res.json()) as { client_id: string }).client_id;
  };
  const authorizeUrl = (clientId: string, more: Record<string, string> = {}) => {
    const url = new URL(`${servers.webUrl}/api/auth/oauth2/authorize`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      scope: "tasks:read",
      state: "sample",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      ...more,
    }).toString();
    return url;
  };

  it("gives no access and no address when the agent changed its registered address", async () => {
    // The owner of a client can change it after the User got the link.
    const clientId = await register("Moved Agent");
    const res = await fetch(authorizeUrl(clientId, { resource: `${servers.webUrl}/mcp` }), {
      headers: { authorization: `Bearer ${token}`, origin: servers.webUrl },
      redirect: "manual",
    });
    const location = res.headers.get("location") ?? ((await res.json()) as { url: string }).url;
    const oauthQuery = signedOAuthQuery(new URL(location, servers.webUrl).search)!;
    const moved = await oauth2("update-client", {
      client_id: clientId,
      update: { redirect_uris: ["http://127.0.0.1:47124/other"] },
    });
    expect(moved.status).toBe(200);
    expect(await api.decideConsent({ accept: false, oauthQuery })).toEqual({ url: null });
    await expect(api.decideConsent({ accept: true, oauthQuery })).rejects.toMatchObject({ status: 400 });
    expect((await api.listAgents()).some((a) => a.clientId === clientId)).toBe(false);
  });

  it("gives no token that is not for /mcp", async () => {
    const clientId = await register("Agent without resource");
    const code = new URL(await approve(authorizeUrl(clientId))).searchParams.get("code")!;
    const res = await fetch(`${servers.webUrl}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_target" });
  });

  it("Deny on the consent screen gives no code", async () => {
    await expect(
      connectAgent({
        mcpUrl: `${servers.webUrl}/mcp`,
        name: "Denied Agent",
        scope: ALL,
        authorize: async (u) => {
          const url = new URL(await approve(u, false));
          expect(url.searchParams.get("error")).toBe("access_denied");
          expect(url.searchParams.get("code")).toBeNull();
          throw new Error("denied");
        },
      }),
    ).rejects.toThrow("denied");
    expect((await api.listAgents()).some((a) => a.name === "Denied Agent")).toBe(false);
  });
});

describe("M7 Tasks link to Channel Threads", () => {
  it("links a Task to a new Thread; when its dependency is done, task-ready wakes the subscribed Bot", async () => {
    await api.createChannel({ name: "launch", description: "Launch work.", bots: ["code-bot"] });
    await api.setChannelSubscriptions("launch", "code-bot", { subscriptions: ["task-ready"] });
    const first = await api.createTask({ bot: "research-bot", title: "Approve the copy" });
    const next = await api.createTask({ bot: "code-bot", title: "Publish the page", dependsOn: [first.id] });

    const linked = await api.linkTaskThread(next.id, { channel: "launch" });
    expect(linked.thread).toMatchObject({ channelSlug: "launch" });
    const threadId = linked.thread!.threadId;
    const opened = await api.getThread("launch", threadId);
    expect(opened.thread.opening.markdown).toBe("Task: Publish the page");
    expect(opened.thread.opening.cards).toEqual([
      { type: "task", taskId: next.id, title: "Publish the page", bot: "code-bot" },
    ]);
    // Linking alone wakes no Bot.
    await new Promise((r) => setTimeout(r, 2000));
    expect((await api.getThread("launch", threadId)).replies).toHaveLength(0);

    await api.moveTask(first.id, { status: "done" });
    const code = (await api.listBots()).find((b) => b.slug === "code-bot")!;
    const thread = await until(
      async () => {
        const t = await api.getThread("launch", threadId);
        const ready = t.replies.some((r) => r.markdown === "Task ready: Publish the page");
        const woke = t.replies.some((r) => r.author.kind === "bot" && r.author.botId === code.id);
        return ready && woke ? t : undefined;
      },
      40_000,
      "task-ready post and Bot reply",
    );
    expect(thread.replies.find((r) => r.markdown === "Task ready: Publish the page")!.cards).toEqual([
      { type: "task", taskId: next.id, title: "Publish the page", bot: "code-bot" },
    ]);

    // Unlink keeps the Thread but clears the Task's link.
    expect((await api.unlinkTaskThread(next.id)).thread).toBeNull();
  }, 60_000);

  it("Discuss gives one Thread for simultaneous requests and for a retry", async () => {
    const task = await api.createTask({ bot: "code-bot", title: "Discuss one time" });
    const threads = async () =>
      (await api.channelState("launch")).threads.filter((t) => t.opening.markdown === "Task: Discuss one time");
    const body = { channel: "launch", idempotencyKey: `discuss_${crypto.randomUUID()}` };
    const answers = await Promise.all([1, 2, 3].map(() => api.linkTaskThread(task.id, body)));
    const threadId = answers[0]!.thread!.threadId;
    expect(answers.map((t) => t.thread?.threadId)).toEqual([threadId, threadId, threadId]);
    // The answer was lost: the same request again, then a new dialog with a new key.
    expect((await api.linkTaskThread(task.id, body)).thread?.threadId).toBe(threadId);
    const again = { channel: "launch", idempotencyKey: `discuss_${crypto.randomUUID()}` };
    expect((await api.linkTaskThread(task.id, again)).thread?.threadId).toBe(threadId);
    // The link was not saved, but the Channel has the Thread: the key finds it.
    await api.unlinkTaskThread(task.id);
    expect((await api.linkTaskThread(task.id, body)).thread?.threadId).toBe(threadId);
    expect(await threads()).toHaveLength(1);
  });
});
