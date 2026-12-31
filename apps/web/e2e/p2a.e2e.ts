import { createApiClient, type ApiClient } from "@duckbot/data";
import type { ChatMessage, MessagePart, TurnState } from "@duckbot/domain";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave A (M5 Multi-Bot, M6 Group and Channel), headless, against real workerd. The Echo
 * Model (`duckbot-echo`) answers every Bot; `/tool <name> <json>` makes it call a tool. No live
 * paid API is called. Own ports so it runs next to the other suites.
 */

const COS = "chief-of-staff";
/** What the fake push service got. */
const pushes: Array<{ encoding: string | null; size: number }> = [];
const PUSH_PORT = 4297;
let servers: Servers;
let api: ApiClient;
let socket: WebSocket;

beforeAll(async () => {
  servers = await startServers({
    webPort: 3105,
    emulatePort: 4119,
    fakePort: 4196,
    extraServers: [
      {
        port: PUSH_PORT,
        handle: async (request) => {
          const encoding = request.headers.get("content-encoding");
          pushes.push({ encoding, size: (await request.arrayBuffer()).byteLength });
          return new Response(null, { status: 201 });
        },
      },
    ],
  });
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
  await api.signUpEmail({
    name: "Alex Doe",
    email: `p2a-${crypto.randomUUID()}@example.test`,
    password: "password-e2e-1",
  });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
    background: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "low" },
    backup: null,
  });
  await api.updatePolicy(COS, { preset: "ask-for-changes" });
  const { ticket } = await api.wsTicket(COS);
  socket = new WebSocket(api.chatSocketUrl(COS, ticket));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
}, 240_000);

afterAll(() => {
  socket?.close();
  servers?.stop();
});

function send(text: string, threadId = "main"): string {
  const runId = `run_${crypto.randomUUID()}`;
  socket.send(
    JSON.stringify({
      threadId,
      runId,
      messages: [
        { id: `msg_${crypto.randomUUID()}`, role: "user", content: text, parts: [{ type: "text", content: text }] },
      ],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  return runId;
}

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
    await new Promise((r) => setTimeout(r, 300));
  }
}

const tool = (name: string, input: unknown) => `/tool ${name} ${JSON.stringify(input)}`;
const text = (m: ChatMessage) =>
  m.parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.content)
    .join("");

/** The Handoff trace turn of the newest delegation to `slug` in a thread. */
async function handoff(bot: string, slug: string, statuses: string[], thread = "main"): Promise<TurnState> {
  return until(
    async () =>
      (await api.listTurns(bot, thread)).reverse().find((t) => t.actor?.slug === slug && statuses.includes(t.status)),
    40_000,
    `handoff to ${slug} (${statuses.join("/")})`,
  );
}

describe("M5 Multi-Bot", () => {
  it("creates, edits and lists Bots with their own identity", async () => {
    const research = await api.createBot({
      name: "Research Bot",
      description: "I find facts, sources and good examples.",
      character: "research-bot",
      instructions: "Cite sources.",
    });
    expect(research).toMatchObject({ slug: "research-bot", role: "specialist", character: "research-bot" });
    const code = await api.createBot({ name: "Code Bot", character: "code-bot" });
    expect(code.slug).toBe("code-bot");
    await api.createBot({ name: "Writer Bot" });
    const renamed = await api.updateBot("writer-bot", { name: "Writer", instructions: "Short sentences." });
    expect(renamed.name).toBe("Writer");
    expect((await api.getBotSettings("writer-bot")).instructions).toBe("Short sentences.");
    expect((await api.listBots()).map((b) => b.slug)).toEqual([COS, "research-bot", "code-bot", "writer-bot"]);
    // Each Bot has its own Policy: new Bots start read-only.
    expect((await api.getBotSettings("research-bot")).policy.preset).toBe("read-only");
    await expect(api.deleteBot(COS)).rejects.toMatchObject({ status: 409 });
    // `@` suggestions list the other Bots.
    const mentions = await api.suggestions(COS, "@");
    expect(mentions.filter((m) => m.kind === "bot").map((m) => m.id)).toEqual([
      "research-bot",
      "code-bot",
      "writer-bot",
    ]);
  });

  it("the Chief of Staff delegates to a specialist; the Handoff shows the actor and the result", async () => {
    const run = send(
      tool("delegate_task", { bot: "research-bot", task: "Compare pricing for our top three competitors." }),
    );
    const trace = await handoff(COS, "research-bot", ["done"]);
    await until(
      async () => (await api.listTurns(COS)).find((t) => t.runId === run && t.status === "done"),
      30_000,
      "delegation parent turn",
    );
    expect(trace.origin).toBe("delegation");
    expect(trace.actor).toMatchObject({ name: "Research Bot", character: "research-bot" });
    const messages = await api.listMessages(COS);
    expect(messages.some((m) => text(m) === "Echo: Compare pricing for our top three competitors.")).toBe(true);
    const [delegation] = await api.listDelegations(COS);
    expect(delegation).toMatchObject({ toName: "Research Bot", status: "done", hop: 1 });
  });

  it("one Bot's exhausted Run budget does not block another Bot", async () => {
    await api.updateBotSettings("code-bot", { runLimit: { runsPerDay: 1, codingAgentMinutes: 30 } });
    try {
      const first = send(tool("delegate_task", { bot: "code-bot", task: "Run the price check." }));
      await handoff(COS, "code-bot", ["done"]);
      await until(
        async () => (await api.listTurns(COS)).find((t) => t.runId === first && t.status === "done"),
        30_000,
        "first delegation turn",
      );
      const run = send(tool("delegate_task", { bot: "code-bot", task: "Run it again." }));
      await until(
        async () => (await api.listTurns(COS)).find((t) => t.runId === run && t.status === "done"),
        30_000,
        "refused turn",
      );
      expect(JSON.stringify(await api.listMessages(COS))).toContain("Code Bot reached its daily Run limit.");
      const third = send(tool("delegate_task", { bot: "research-bot", task: "Still working?" }));
      await until(
        async () => (await api.listMessages(COS)).some((m) => text(m) === "Echo: Still working?"),
        40_000,
        "research reply",
      );
      await until(
        async () => (await api.listTurns(COS)).find((t) => t.runId === third && t.status === "done"),
        30_000,
        "research parent turn",
      );
    } finally {
      await api.updateBotSettings("code-bot", { runLimit: { runsPerDay: 50, codingAgentMinutes: 30 } });
    }
  });

  it("the hop limit stops a delegation chain", async () => {
    // CoS → Research (hop 1) → Writer (hop 2) → Code (hop 3: refused).
    const third = tool("delegate_task", { bot: "code-bot", task: "Third hop" });
    const second = tool("delegate_task", { bot: "writer-bot", task: third });
    const run = send(tool("delegate_task", { bot: "research-bot", task: second }));
    const writer = await until(
      async () => {
        const list = await api.listDelegations("research-bot");
        return list.find((d) => d.toName === "Writer" && d.status === "done");
      },
      60_000,
      "research → writer handoff",
    );
    await until(
      async () => (await api.listTurns(COS)).find((t) => t.runId === run && t.status === "done"),
      30_000,
      "hop limit parent turn",
    );
    expect(writer.hop).toBe(2);
    expect(writer.chain).toHaveLength(2);
    const writerThread = await api.listMessages("research-bot", writer.threadId);
    expect(JSON.stringify(writerThread)).toContain("Handoff limit reached");
    expect(await api.listDelegations("writer-bot")).toEqual([]);
  });

  it("a delegated send waits for Approval in the originating thread and runs exactly once", async () => {
    await api.updatePolicy("research-bot", { preset: "ask-for-changes" });
    send(tool("delegate_task", { bot: "research-bot", task: "/send dana@example.com Pricing table attached" }));
    const waiting = await handoff(COS, "research-bot", ["waiting"]);
    const card = await until(
      async () => {
        for (const m of await api.listMessages(COS)) {
          const part = m.parts.find((p) => p.type === "approval" && (p as { bot?: string }).bot === "research-bot");
          if (part) return part as { approvalId: string };
        }
        return undefined;
      },
      30_000,
      "mirrored approval card",
    );
    // The card's Bot owns the Approval; Desk lists it too.
    const [pending] = await api.listApprovals("research-bot", "pending");
    expect(pending?.id).toBe(card.approvalId);
    await until(
      async () => (await api.listDesk({ type: "approval" })).needsYou.find((d) => d.refId === card.approvalId),
      10_000,
      "approval on Desk",
    );
    // Answer from the originating thread (CoS): forwarded to Research Bot's ApprovalStore.
    const approved = await api.resolveApproval(COS, card.approvalId, { approved: true });
    expect(approved.status).toBe("approved");
    await expect(api.resolveApproval(COS, card.approvalId, { approved: true })).rejects.toMatchObject({ status: 409 });
    await until(
      async () => (await api.listTurns(COS)).find((t) => t.runId === waiting.runId && t.status === "done"),
      40_000,
      "handoff done after approval",
    );
    const research = await api.listDelegations(COS);
    // Exactly once: one `echo_send` step ran in Research Bot's own turns for this handoff.
    const turns = await api.listTurns("research-bot", `delegation:${research[0]!.id}`);
    const sends = turns.flatMap((t) => t.steps).filter((x) => x.toolName === "echo_send" && x.status === "done");
    expect(sends).toHaveLength(1);
    const result = await api.listMessages(COS);
    expect(result.some((m) => text(m).includes('"sent":true'))).toBe(true);
  });

  it("Pause this Bot refuses new handoffs; resume works", async () => {
    const paused = await api.pauseBot("writer-bot", true);
    expect(paused.status).toBe("paused");
    expect((await api.getBotSettings("writer-bot")).paused).toBe(true);
    const run = send(tool("delegate_task", { bot: "writer-bot", task: "Draft" }));
    await until(
      async () => (await api.listTurns(COS)).find((t) => t.runId === run && t.status === "done"),
      30_000,
      "turn",
    );
    expect(JSON.stringify(await api.listMessages(COS))).toContain("Writer is paused.");
    expect((await api.pauseBot("writer-bot", false)).status).toBe("active");
  });

  it("Profile is shared by every Bot; Long-term Memory is private unless shared", async () => {
    await api.setProfileEntry(COS, { key: "Name", value: "Alex" });
    expect((await api.getProfile("research-bot")).find((e) => e.key === "Name")?.value).toBe("Alex");
    await api.setProfileEntry("research-bot", { key: "Role", value: "Founder" });
    expect((await api.getProfile(COS)).find((e) => e.key === "Role")?.value).toBe("Founder");

    const entry = await api.addLongTerm(COS, "The User prefers short weekly reports.");
    expect(entry.shared).toBe(false);
    expect(await api.listLongTerm("research-bot")).toEqual([]);
    const shared = await api.shareLongTerm(COS, entry.id, true);
    expect(shared.shared).toBe(true);
    // Still the CoS's entry: another Bot reads it as a shared memory, never as its own.
    expect(await api.listLongTerm("research-bot")).toEqual([]);
  });
});

describe("M6 Groups", () => {
  let groupId = "";
  const state = () => api.groupState(groupId);
  const botReplies = async () => (await state()).messages.filter((m) => m.author.kind === "bot" && m.kind === "normal");

  it("creates a Group; each Bot introduces itself (I10)", async () => {
    const group = await api.createGroup({ name: "Launch team", bots: [COS, "research-bot"] });
    groupId = group.id;
    expect(group.responderMode).toBe("lead");
    const intro = (await state()).messages;
    expect(intro.map((m) => m.text)).toEqual([
      "Hi Alex, I lead this Group and keep the launch on track.",
      "I'm Research Bot. I find facts, sources and good examples.",
    ]);
    expect(intro[1]!.chips).toHaveLength(3);
  });

  it("Lead mode: only the lead replies", async () => {
    await api.postGroupMessage(groupId, "Plan the launch post");
    await until(async () => (await botReplies()).length === 1, 30_000, "lead reply");
    const [reply] = await botReplies();
    expect(reply!.text.startsWith("Echo: ")).toBe(true);
    expect(reply!.text).toContain("User: Plan the launch post");
    expect((await state()).working).toEqual([]);
  });

  it("a retry with the same idempotency key saves no second message", async () => {
    await api.updateGroup(groupId, { responderMode: "mention" });
    const key = `msg_${crypto.randomUUID()}`;
    await api.postGroupMessage(groupId, "Saved one time", key);
    // The answer returns after the save: the message is there at once.
    const count = async () => (await state()).messages.filter((m) => m.text === "Saved one time").length;
    expect(await count()).toBe(1);
    await api.postGroupMessage(groupId, "Saved one time", key);
    expect(await count()).toBe(1);
    await expect(api.postGroupMessage(groupId, "Another text", key)).rejects.toMatchObject({ status: 409 });
    await expect(api.postGroupMessage(groupId, "Bad key", "no spaces allowed")).rejects.toMatchObject({ status: 400 });
  });

  it("Mention mode: only the mentioned Bot replies", async () => {
    await api.updateGroup(groupId, { responderMode: "mention" });
    await api.postGroupMessage(groupId, "Anyone?");
    await new Promise((r) => setTimeout(r, 2000));
    expect(await botReplies()).toHaveLength(1);
    await api.postGroupMessage(groupId, "@research-bot find three examples");
    await until(async () => (await botReplies()).length === 2, 30_000, "mention reply");
    const research = (await api.listBots()).find((b) => b.slug === "research-bot")!;
    expect((await botReplies())[1]!.author).toEqual({ kind: "bot", botId: research.id });
  });

  it("All mode: each Bot replies once", async () => {
    await api.updateGroup(groupId, { responderMode: "all" });
    await api.postGroupMessage(groupId, "Status update please");
    await until(async () => (await botReplies()).length === 4, 40_000, "two replies");
    expect((await state()).round.count).toBe(2);
  });

  it("Auto mode: the Background Model routes to the named Bot", async () => {
    await api.updateGroup(groupId, { responderMode: "auto" });
    await api.postGroupMessage(groupId, "Research Bot, find sources on pricing");
    await until(async () => (await botReplies()).length === 5, 30_000, "routed reply");
    const research = (await api.listBots()).find((b) => b.slug === "research-bot")!;
    expect((await botReplies())[4]!.author).toEqual({ kind: "bot", botId: research.id });
  });

  it("Round Limit stops two Bots that mention each other, then Continue and Request summary", async () => {
    await api.updateGroup(groupId, { responderMode: "lead" });
    const before = (await botReplies()).length;
    await api.postGroupMessage(groupId, "@chief-of-staff and @research-bot, debate this");
    const limited = await until(
      async () => {
        const s = await state();
        return s.roundLimitReached && s.working.length === 0 ? s : undefined;
      },
      90_000,
      "round limit",
    );
    expect(limited.round).toEqual({ count: 6, limit: 6 });
    expect((await botReplies()).length - before).toBe(6);
    expect(limited.messages.at(-1)!.cards).toEqual([{ type: "round-limit" }]);
    await api.continueGroup(groupId, 3);
    await until(
      async () => {
        const s = await state();
        return s.roundLimitReached && s.round.limit === 9 && s.working.length === 0;
      },
      60_000,
      "second round limit",
    );
    expect((await botReplies()).length - before).toBe(9);
    await api.summarizeGroup(groupId);
    await until(
      async () => (await botReplies()).length - before === 10 && (await state()).working.length === 0,
      30_000,
      "summary",
    );
    expect((await state()).roundLimitReached).toBe(false);
  });

  it("rename, archive and delete", async () => {
    expect((await api.updateGroup(groupId, { name: "Launch crew" })).name).toBe("Launch crew");
    expect((await api.updateGroup(groupId, { archived: true })).archived).toBe(true);
    await expect(api.postGroupMessage(groupId, "hi")).rejects.toMatchObject({ status: 409 });
    await api.deleteGroup(groupId);
    await expect(api.getGroup(groupId)).rejects.toMatchObject({ status: 404 });
    await expect(api.groupState(groupId)).rejects.toMatchObject({ status: 404 });
  });
});

describe("M6 Channels", () => {
  const CH = "pricing-desk";
  const thread = (id: string) => api.getThread(CH, id);

  it("creates a Channel with a welcome Thread (I11)", async () => {
    const channel = await api.createChannel({
      name: "pricing-desk",
      description: "We track competitor prices and our own plan changes here.",
      bots: ["research-bot", COS, "code-bot"],
    });
    expect(channel.slug).toBe(CH);
    const [welcome] = (await api.channelState(CH)).threads;
    expect(welcome!.opening.markdown).toBe(
      "Welcome to #pricing-desk. We track competitor prices and our own plan changes here.",
    );
    expect(welcome!.replies.replyCount).toBe(2);
  });

  it("a new Thread wakes the subscribed Bot; the Channel view shows a Reply Summary; Desk gets channel-reply", async () => {
    const { threadId } = await api.postThread(CH, {
      markdown: "Compare plans. status=open",
      labels: { status: "open" },
    });
    const summary = await until(
      async () => {
        const t = (await api.channelState(CH)).threads.find((x) => x.id === threadId);
        return t && t.replies.replyCount === 1 ? t : undefined;
      },
      30_000,
      "reply summary",
    );
    expect(summary.opening.markdown).toBe("Compare plans. status=open");
    expect(summary.labels).toEqual({ status: "open" });
    const detail = await thread(threadId);
    expect(detail.replies[0]!.markdown).toContain("A new Thread opened in the Channel.");
    const desk = await until(
      async () => {
        const view = await api.listDesk({ type: "channel-reply" });
        return view.doneWhileAway.find((d) => d.refId === threadId);
      },
      20_000,
      "desk channel-reply",
    );
    expect(desk).toMatchObject({ title: "New replies in #pricing-desk" });
    expect(desk.meta.source).toBe("#pricing-desk · 1 reply");
  });

  it("`Everything` sends one push for a Thread, and none while the Channel is open (#228)", async () => {
    const endpoint = `http://localhost:${PUSH_PORT}/push/p2a`;
    await api.savePushSubscription({
      surface: "web",
      endpoint,
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    });
    /** A new Thread, after the reply of the Bot is on Desk. */
    const answered = async (markdown: string) => {
      const { threadId } = await api.postThread(CH, { markdown });
      const item = await until(
        async () => (await api.listDesk({ type: "channel-reply" })).doneWhileAway.find((d) => d.refId === threadId),
        30_000,
        "desk channel-reply",
      );
      return { threadId, item };
    };
    // Time for a push that must not come.
    const pause = () => new Promise((r) => setTimeout(r, 2000));

    await api.updateNotificationSettings({ needsYou: true, doneWhileAway: false });
    await answered("Needs you only");
    await pause();
    expect(pushes).toHaveLength(0);

    await api.updateNotificationSettings({ needsYou: true, doneWhileAway: true });
    const { threadId } = await answered("Everything");
    await until(async () => pushes.length === 1, 20_000, "push");
    expect(pushes[0]).toMatchObject({ encoding: "aes128gcm" });
    expect(pushes[0]!.size).toBeGreaterThan(100);
    // One more reply in the same Thread updates the same Desk item.
    await api.postReply(CH, threadId, { markdown: "@research-bot and now?" });
    // The reply is in the Thread before it is on Desk.
    await until(
      async () =>
        (await api.listDesk({ type: "channel-reply" })).doneWhileAway.some(
          (d) => d.refId === threadId && d.meta.source?.endsWith("3 replies"),
        ),
      30_000,
      "second Bot reply on Desk",
    );
    await pause();
    expect(pushes).toHaveLength(1);

    const channel = new WebSocket(await api.surfaceSocketUrl("channel", CH));
    await new Promise<void>((resolve, reject) => {
      channel.on("open", () => resolve());
      channel.on("error", reject);
    });
    expect((await answered("Channel is open")).item.meta).toHaveProperty("quiet");
    await pause();
    expect(pushes).toHaveLength(1);
    channel.close();

    // The switch of this device (#232). The list has no address.
    const [device] = await api.listNotificationDevices();
    expect(device).toMatchObject({ state: "on" });
    expect(JSON.stringify(device)).not.toContain("/push/");
    await api.switchNotificationDevice(device!.id, false);
    await answered("The device is off");
    await pause();
    expect(pushes).toHaveLength(1);
    await api.switchNotificationDevice(device!.id, true);
    await answered("The device is on again");
    await until(async () => pushes.length === 2, 20_000, "push after the device is on again");

    // Quiet hours (#237): a range around the time of the server. A test comes also in them.
    const clock = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(11, 16);
    const { user } = await api.me();
    await api.updateMe({ timezone: "UTC" });
    const quiet = await api.updateNotificationSettings({
      quietHours: { start: clock(-2), end: clock(2), enabled: true },
    });
    expect(quiet.quietNow).toBe(true);
    expect((await answered("In the quiet hours")).item.meta).toHaveProperty("quiet");
    await pause();
    expect(pushes).toHaveLength(2);
    expect(await api.sendTestNotification()).toEqual({ sent: 1, closed: 0, failed: 0 });
    expect(pushes).toHaveLength(3);
    const after = await api.updateNotificationSettings({ quietHours: { enabled: false } });
    expect(after.quietNow).toBe(false);
    await pause();
    expect(pushes).toHaveLength(3);
    await answered("After the quiet hours");
    await until(async () => pushes.length === 4, 20_000, "push after the quiet hours");
    await api.updateMe({ timezone: user.timezone });
    await api.removePushSubscription(endpoint);
    await api.updateNotificationSettings({ doneWhileAway: false });
  });

  it("a label change Channel Trigger wakes a subscribed Bot", async () => {
    await api.setChannelSubscriptions(CH, "code-bot", { subscriptions: ["label-change"] });
    const { threadId } = await api.postThread(CH, { markdown: "Track Acme", labels: { status: "open" } });
    await until(async () => (await thread(threadId)).replies.length === 1, 30_000, "new-thread reply");
    await api.setThreadLabels(CH, threadId, { status: "done" });
    const code = (await api.listBots()).find((b) => b.slug === "code-bot")!;
    const reply = await until(
      async () => {
        const t = await thread(threadId);
        return t.replies.find((r) => r.author.kind === "bot" && r.author.botId === code.id);
      },
      30_000,
      "label-change reply",
    );
    expect(reply.markdown).toContain("status=done");
  });

  it("a retry with the same idempotency key opens no second Thread and saves no second reply", async () => {
    const [threadKey, replyKey] = [`msg_${crypto.randomUUID()}`, `msg_${crypto.randomUUID()}`];
    const body = { markdown: "Opened one time", idempotencyKey: threadKey };
    const { threadId } = await api.postThread(CH, body);
    expect(await api.postThread(CH, body)).toEqual({ threadId });
    const reply = { markdown: "Replied one time", idempotencyKey: replyKey };
    await api.postReply(CH, threadId, reply);
    await api.postReply(CH, threadId, reply);
    const { threads } = await api.channelState(CH);
    expect(threads.filter((t) => t.opening.markdown === body.markdown)).toHaveLength(1);
    expect((await thread(threadId)).replies.filter((r) => r.markdown === reply.markdown)).toHaveLength(1);
    await expect(thread("cthr_unknown")).rejects.toMatchObject({ status: 404 });
  });

  it("Round Limit stops two Bots that mention each other in a Thread", async () => {
    await api.setChannelSubscriptions(CH, COS, { subscriptions: [] });
    await api.setChannelSubscriptions(CH, "code-bot", { subscriptions: [] });
    const { threadId } = await api.postThread(CH, { markdown: "@research-bot and @code-bot, argue it out" });
    const done = await until(
      async () => {
        const t = await thread(threadId);
        return t.roundLimitReached && t.working.length === 0 ? t : undefined;
      },
      120_000,
      "thread round limit",
    );
    expect(done.replies.flatMap((r) => r.cards)).toContainEqual({ type: "round-limit" });
    // Both Bots work at the same time, so the reply of the second Bot can come just after the card.
    await new Promise((r) => setTimeout(r, 2000));
    const count = (await thread(threadId)).replies.length;
    await new Promise((r) => setTimeout(r, 2000));
    expect((await thread(threadId)).replies.length).toBe(count);
  });

  it("rename and archive keep the slug; archived Channels refuse posts", async () => {
    const renamed = await api.updateChannel(CH, { description: "Prices only." });
    expect(renamed.slug).toBe(CH);
    await api.updateChannel(CH, { archived: true });
    await expect(api.postThread(CH, { markdown: "hi" })).rejects.toMatchObject({ status: 409 });
    await api.updateChannel(CH, { archived: false });
  });
});

/** A second User, with a session of its own. */
async function otherUser() {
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
    name: "Sam Roe",
    email: `p2a-other-${crypto.randomUUID()}@example.test`,
    password: "password-e2e-1",
  });
  return { other, token };
}

describe("M6 Reports", () => {
  it("a Bot publishes a read-only report behind a revocable link", async () => {
    send(tool("publish_report", { title: "Pricing", markdown: "# Plans\n- Acme <script>x</script>" }));
    const [pending] = await until(
      async () => {
        const list = await api.listApprovals(COS, "pending");
        return list.length > 0 ? list : undefined;
      },
      30_000,
      "publish approval",
    );
    expect(pending!.toolName).toBe("publish_report");
    await api.resolveApproval(COS, pending!.id, { approved: true });
    const url = await until(
      async () => {
        const all = JSON.stringify(await api.listMessages(COS));
        return /\/api\/r\/([A-Za-z0-9_-]{43})/.exec(all)?.[0];
      },
      30_000,
      "report url",
    );
    const page = await fetch(`${servers.webUrl}${url}`);
    expect(page.status).toBe(200);
    // No cache can keep the page after the User turns the link off.
    expect(page.headers.get("cache-control")).toBe("no-store");
    const html = await page.text();
    expect(html).toContain("<h2>Plans</h2>");
    expect(html).not.toContain("<script>");
    const [report] = await api.listReports();
    expect(report!.title).toBe("Pricing");
    expect(await api.getReport(report!.id)).toMatchObject({ title: "Pricing", revokedAt: null });

    // A different User cannot see the Report or turn off its link.
    const { other } = await otherUser();
    expect(await other.listReports()).toEqual([]);
    await expect(other.getReport(report!.id)).rejects.toMatchObject({ status: 404 });
    await expect(other.revokeReport(report!.id)).rejects.toMatchObject({ status: 404 });
    expect((await fetch(`${servers.webUrl}/api/reports/${report!.id}`, { method: "DELETE" })).ok).toBe(false);
    expect(await api.getReport(report!.id)).toMatchObject({ revokedAt: null });
    expect(await (await fetch(`${servers.webUrl}${url}`)).text()).toContain("<h2>Plans</h2>");

    const off = await api.revokeReport(report!.id);
    expect(off).toMatchObject({ url: null, revokedAt: expect.any(String) });
    expect(await api.revokeReport(report!.id)).toEqual(off);
    expect(await api.getReport(report!.id)).toEqual(off);
    const gone = await fetch(`${servers.webUrl}${url}`);
    expect([gone.status, await gone.text(), gone.headers.get("cache-control")]).toEqual([404, "Not found", "no-store"]);
    expect((await fetch(`${servers.webUrl}/api/r/not-a-token`)).status).toBe(404);
  });
});

describe("M21 attached files", () => {
  it("stores one file for one id, and gives the bytes only to its User, as a download", async () => {
    const id = crypto.randomUUID();
    const body = { id, name: "note.txt", mime: "text/plain" as const, size: 5, data: btoa("hello") };
    expect((await api.uploadChatFile(COS, body)).id).toBe(id);
    expect((await api.uploadChatFile(COS, body)).id).toBe(id);
    await expect(api.uploadChatFile(COS, { ...body, size: 6, data: btoa("hello!") })).rejects.toMatchObject({
      status: 409,
    });
    expect(await (await api.chatFile(COS, id)).text()).toBe("hello");
    await expect(api.chatFile(COS, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });

    const url = `${servers.webUrl}/api/bots/${COS}/attachments?id=${id}`;
    expect((await fetch(url)).status).toBe(401);
    const { other, token } = await otherUser();
    await expect(other.chatFile(COS, id)).rejects.toMatchObject({ status: 404 });
    // The second upload with the same id is a file of the other User.
    await other.uploadChatFile(COS, { ...body, data: btoa("other") });
    expect(await (await api.chatFile(COS, id)).text()).toBe("hello");

    const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, origin: servers.webUrl } });
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="note.txt"; filename*=UTF-8''note.txt`);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    await api.removeChatFile(COS, id);
    await expect(api.chatFile(COS, id)).rejects.toMatchObject({ status: 404 });
  });

  it("measures a picture, corrects its type, and gives it only from its own conversation (#214)", async () => {
    // 1 × 1. The Surface says JPEG, and the bytes are PNG.
    const data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const size = atob(data).length;
    const name = `f"o'to 🦆.png`;
    const group = await api.createGroup({ name: "Pictures", bots: [COS, "research-bot"] });
    const { slug } = await api.createChannel({ name: "pictures", description: "", bots: [COS] });
    const places = [COS, "research-bot", `group:${group.id}`, `channel:${slug}`];
    for (const place of places) {
      const id = crypto.randomUUID();
      const file = await api.uploadChatFile(place, { id, name, mime: "image/jpeg", size, data });
      expect(file).toEqual({ id, name, mime: "image/png", size, width: 1, height: 1 });
      const picture = await api.chatFile(place, id);
      expect([picture.type, picture.size]).toEqual(["image/png", size]);
      // Another conversation of the same User gets the same answer as for no file.
      const answers = await Promise.all(
        [...places.filter((p) => p !== place).map((p) => [p, id] as const), [place, crypto.randomUUID()] as const].map(
          ([p, file]) => api.chatFile(p, file).catch((e: { status: number; message: string }) => [e.status, e.message]),
        ),
      );
      expect(new Set(answers.map((a) => JSON.stringify(a)))).toEqual(new Set(['[404,"Not found"]']));
    }
    const id = crypto.randomUUID();
    await api.uploadChatFile(COS, { id, name, mime: "image/png", size, data });
    const { token } = await otherUser();
    const get = (auth: string | null) =>
      fetch(`${servers.webUrl}/api/bots/${COS}/attachments?id=${id}`, {
        headers: { authorization: `Bearer ${auth}`, origin: servers.webUrl },
      });
    expect((await get(token)).status).toBe(404);
    const svg = "<svg xmlns='http://www.w3.org/2000/svg'/>";
    for (const mime of ["image/png", "image/svg+xml"])
      await expect(
        api.uploadChatFile(COS, { name: "a.svg", mime: mime as "image/png", size: svg.length, data: btoa(svg) }),
      ).rejects.toMatchObject({ status: 400 });
    await api.deleteGroup(group.id);
  });
});

describe("M21 files in Groups, Channels, and Threads (#51)", () => {
  const BOTS = [COS, "research-bot"];
  let next = 0;
  /** Each file has other contents, and the Echo Model repeats what it reads. */
  const upload = async (place: string, name: string, client = api) => {
    const data = `body-${(next += 1)}-of-${name}`;
    const body = { id: crypto.randomUUID(), name, mime: "text/plain" as const, size: data.length };
    return { file: await client.uploadChatFile(place, { ...body, data: btoa(data) }), data };
  };
  const refused = { status: 400 };
  /** An answer can repeat the answer of the other Bot. Each `Echo:` in it must have its own copy of the file. */
  const expectRead = (answer: string, data: string) => {
    expect(answer).toContain(data);
    expect(answer.split(data).length).toBe(answer.split("Echo: ").length);
  };

  it("two Bots of a Group read the same file, and name a file that is gone", async () => {
    const group = await api.createGroup({ name: "Readers", bots: BOTS, responderMode: "all", roundLimit: 20 });
    const place = `group:${group.id}`;
    const { file, data } = await upload(place, "plan.txt");
    const lost = await upload(place, "lost.txt");
    const answers = async () =>
      (await api.groupState(group.id)).messages.filter((m) => m.author.kind === "bot" && m.kind === "normal");
    await api.postGroupMessage(group.id, "Read plan.txt now", undefined, [{ ...file, at: [5] }]);
    const [first, second] = await until(
      async () => {
        const list = await answers();
        return list.length === 2 && list;
      },
      30_000,
      "two answers",
    );
    expect(first!.author).not.toEqual(second!.author);
    for (const answer of [first!, second!]) expectRead(answer.text, data);
    const saved = (await api.groupState(group.id)).messages.find((m) => m.author.kind === "user")!;
    expect(saved).toMatchObject({ text: "Read plan.txt now", attachments: [{ ...file, at: [5] }] });

    // The file goes away after the check of the message, so the Bot does not find it.
    await api.updateGroup(group.id, { responderMode: "mention" });
    await api.postGroupMessage(group.id, "Two files", undefined, [lost.file]);
    await api.removeChatFile(place, lost.file.id);
    await api.postGroupMessage(group.id, "@research-bot read it");
    const answer = await until(async () => (await answers())[2], 30_000, "answer without the file");
    expect(answer.text).toContain("Attached file not available: lost.txt");
    const states = (await api.groupState(group.id)).messages.find((m) => m.text === "Two files")!.fileStates;
    expect(states).toEqual({ [lost.file.id]: "missing" });

    await api.deleteGroup(group.id);
    await expect(api.chatFile(place, file.id)).rejects.toMatchObject({ status: 404 });
  });

  it("two Bots read the file of a Channel post and of a Thread reply", async () => {
    const { slug } = await api.createChannel({ name: "readers", description: "", bots: BOTS });
    const place = `channel:${slug}`;
    for (const bot of BOTS) await api.setChannelSubscriptions(slug, bot, { subscriptions: ["new-thread"] });
    const answers = async (threadId: string, count: number) =>
      until(
        async () => {
          const list = (await api.getThread(slug, threadId)).replies.filter((r) => r.author.kind === "bot");
          return list.length === count && list;
        },
        30_000,
        `${count} answers`,
      );
    const post = await upload(place, "post.txt");
    const { threadId } = await api.postThread(slug, { markdown: "", attachments: [post.file] });
    for (const answer of await answers(threadId, 2)) expectRead(answer.markdown, post.data);

    // No Bot is in this Thread yet, so the reply wakes each Bot with `new-thread`. A mention would start a loop,
    // because the Echo Model repeats it.
    for (const bot of BOTS) await api.setChannelSubscriptions(slug, bot, { subscriptions: [] });
    const quiet = await api.postThread(slug, { markdown: "Wait for the file" });
    for (const bot of BOTS) await api.setChannelSubscriptions(slug, bot, { subscriptions: ["new-thread"] });
    const reply = await upload(place, "reply.txt");
    await api.postReply(slug, quiet.threadId, { markdown: "And this?", attachments: [reply.file] });
    for (const answer of await answers(quiet.threadId, 2)) expectRead(answer.markdown, reply.data);

    await api.deleteChannel(slug);
    const again = await api.createChannel({ name: "readers", description: "", bots: BOTS });
    await expect(api.chatFile(`channel:${again.slug}`, post.file.id)).rejects.toMatchObject({ status: 404 });
    await api.deleteChannel(again.slug);
  });

  it("refuses a file of another User, and of another conversation of the same User", async () => {
    const [one, two] = [
      await api.createGroup({ name: "One", bots: BOTS, responderMode: "mention" }),
      await api.createGroup({ name: "Two", bots: BOTS, responderMode: "mention" }),
    ];
    const { slug } = await api.createChannel({ name: "refusals", description: "", bots: BOTS });
    const { threadId } = await api.postThread(slug, { markdown: "Open" });
    const { other } = await otherUser();
    await other.createBot({ name: "Research Bot", character: "research-bot" });
    const theirs = await other.createGroup({ name: "Theirs", bots: BOTS });

    const foreign = [
      (await upload(`group:${theirs.id}`, "theirs.txt", other)).file,
      (await upload(`group:${two.id}`, "two.txt")).file,
      (await upload(COS, "chat.txt")).file,
    ];
    const inOne = (await upload(`group:${one.id}`, "one.txt")).file;
    const inChannel = (await upload(`channel:${slug}`, "channel.txt")).file;
    for (const file of [...foreign, inChannel])
      await expect(api.postGroupMessage(one.id, "Read", undefined, [file])).rejects.toMatchObject(refused);
    for (const file of [...foreign, inOne]) {
      const body = { markdown: "Read", attachments: [file] };
      await expect(api.postThread(slug, body)).rejects.toMatchObject(refused);
      await expect(api.postReply(slug, threadId, body)).rejects.toMatchObject(refused);
    }
    expect((await api.groupState(one.id)).messages.some((m) => m.text === "Read")).toBe(false);
    // The other User reaches no file, and no conversation, of this User.
    for (const [place, id] of [
      [`group:${one.id}`, inOne.id],
      [`channel:${slug}`, inChannel.id],
    ] as const) {
      await expect(other.chatFile(place, id)).rejects.toMatchObject({ status: 404 });
      await expect(other.removeChatFile(place, id)).rejects.toMatchObject({ status: 404 });
      await expect(upload(place, "x.txt", other)).rejects.toMatchObject({ status: 404 });
      expect((await api.chatFile(place, id)).size).toBeGreaterThan(0);
    }
    await api.deleteGroup(one.id);
    await api.deleteGroup(two.id);
    await api.deleteChannel(slug);
  });
});

describe("M23 Delete Bot", () => {
  const BOT = "research-bot";

  it("removes the private data, keeps the messages in Groups, and frees the name", async () => {
    const group = await api.createGroup({ name: "Farewell", bots: [COS, BOT], responderMode: "mention" });
    const file = await api.call("uploadChatFile", {
      params: { bot: BOT },
      body: { name: "note.txt", mime: "text/plain", size: 5, data: btoa("hello") },
    });
    expect(file.id).toBeTruthy();
    await api.createTask({ title: "Private Task", bot: BOT });
    const botId = (await api.listBots()).find((b) => b.slug === BOT)!.id;

    expect(await api.deleteBot(BOT)).toEqual({ status: "deleted" });

    expect((await api.listBots()).map((b) => b.slug)).not.toContain(BOT);
    await expect(api.listMessages(BOT)).rejects.toMatchObject({ status: 404 });
    await expect(api.deleteBot(BOT)).rejects.toMatchObject({ status: 404 });
    expect(JSON.stringify(await api.listTasks())).not.toContain("Private Task");
    const state = await api.groupState(group.id);
    expect(state.group.members.map((m) => m.slug)).toEqual([COS]);
    expect(state.messages.map((m) => m.author)).toContainEqual({ kind: "bot", botId, name: "Research Bot" });

    // A new Bot with the same name starts empty.
    const next = await api.createBot({ name: "Research Bot", character: "research-bot" });
    expect(next.slug).toBe(BOT);
    expect(next.id).not.toBe(botId);
    expect(JSON.stringify(await api.listMessages(BOT))).not.toContain("Compare pricing");
  });
});
