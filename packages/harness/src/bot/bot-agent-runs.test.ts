import * as schema from "@duckbot/db/bot-agent";
import { botAgentName, type Approval, type RunOrigin } from "@duckbot/domain";
import type { ModelMessage } from "@tanstack/ai";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import type { AutoReviewer } from "../permissions/auto-review";
import type { SurfaceRunEvent } from "../team/surface";
import { fakeDoStorage } from "../testing/do-sqlite";
import { echoModel } from "../turn/echo-model";
import type { TurnModel } from "../turn/run-turn";

/** The real `BotAgent` on fake Durable Object storage. Other Durable Objects are fakes. */

const stubs = vi.hoisted(() => ({ get: (_namespace: unknown, _name: string): unknown => undefined }));

vi.mock("agents", () => ({
  getAgentByName: async (namespace: unknown, name: string) => stubs.get(namespace, name),
  Agent: class {
    name = "";
    constructor(
      readonly ctx: { storage: unknown },
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnection() {}
    getConnections() {
      return [];
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule() {
      return { id: "sch_1" };
    }
    async getSchedules() {
      return [];
    }
    async cancelSchedule() {
      return true;
    }
  },
}));

const { BotAgent } = await import("./bot-agent");

/** A stub whose unknown methods answer `undefined`. */
function fake<T extends object>(methods: T): T {
  return new Proxy(methods, {
    get: (target, key) => (key === "then" ? undefined : (Reflect.get(target, key) ?? (async () => undefined))),
  });
}

function setup() {
  const storage = fakeDoStorage();
  const deskStates: Array<[string, string, string]> = [];
  const groupEvents: SurfaceRunEvent[] = [];
  const group = { failures: 0 };
  const seen: ModelMessage[][] = [];
  const hub = fake({
    getTimezone: async () => "UTC",
    secretValuesForRedaction: async () => [],
    customMcpToolsForTurn: async () => [],
    setDeskItemState: async (type: string, id: string, state: string) => void deskStates.push([type, id, state]),
  });
  const groupStub = fake({
    surfaceEvent: async (event: SurfaceRunEvent) => {
      if (group.failures > 0) {
        group.failures -= 1;
        throw new Error("Group is not reachable");
      }
      groupEvents.push(event);
    },
  });
  // D1 with no rows.
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [] }),
    raw: async () => [],
    first: async () => null,
    run: async () => ({ success: true }),
  };
  const env = {
    UserHub: "hub",
    GroupDO: "group",
    DB: { prepare: () => statement },
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
  } as unknown as HarnessEnv;
  stubs.get = (namespace) => (namespace === "hub" ? hub : groupStub);

  const reviews: string[] = [];
  const reviewer = { allow: false };
  class TestBot extends BotAgent {
    protected override async createAutoReviewer(): Promise<AutoReviewer> {
      return async (_action, { userRequest }) => {
        reviews.push(userRequest);
        return reviewer.allow;
      };
    }
    protected override async createModels(): Promise<TurnModel[]> {
      const adapter = echoModel();
      const stream = adapter.chatStream.bind(adapter);
      adapter.chatStream = (options) => {
        seen.push(structuredClone(options.messages));
        return stream(options);
      };
      return [{ adapter, vendor: "openai", modelId: "echo" }];
    }
  }
  const boot = () => {
    const bot = new TestBot({ storage } as never, env);
    Object.assign(bot, { name: botAgentName("user_1", "bot_1") });
    bot.onStart();
    return bot;
  };
  const db = drizzle(storage as unknown as DurableObjectStorage, { schema });
  const turn = (runId: string) => db.select().from(schema.turns).where(eq(schema.turns.runId, runId)).get();
  const run = (id: string) => db.select().from(schema.runs).where(eq(schema.runs.id, id)).get();
  return { boot, db, turn, run, seen, reviews, reviewer, deskStates, groupEvents, group };
}

const groupRun = (runId: string, prompt: string) => ({
  kind: "group" as const,
  runId,
  targetId: "grp_1",
  threadId: "group:grp_1",
  prompt,
  systemPrompt: "You are in a Group.",
  meta: {},
});

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function waitingApproval(bot: InstanceType<typeof BotAgent>): Promise<Approval> {
  return vi.waitFor(async () => {
    const [approval] = await bot.listApprovals("pending");
    expect(approval).toBeDefined();
    return approval!;
  });
}
const send = (bot: InstanceType<typeof BotAgent>, runId: string, threadId: string, text: string) =>
  (
    bot as unknown as { handleUserMessage(c: null, threadId: string, runId: string, text: string): void }
  ).handleUserMessage(null, threadId, runId, text);

describe("Background Approvals and chat messages (EG-06)", () => {
  it("keeps the Approval of a background Run open when the User writes in the same thread", async () => {
    const t = setup();
    const bot = t.boot();
    await bot.updatePolicy({ preset: "ask-for-changes" });
    await bot.startSurfaceRun(groupRun("run_bg", "/send bob@example.com hi"));
    const approval = await waitingApproval(bot);

    send(bot, "run_chat", "group:grp_1", "/think Hello there");
    await vi.waitFor(() => expect(t.turn("run_chat")?.status).toBe("done"));
    expect(t.turn("run_bg")?.status).toBe("waiting");
    expect((await bot.listApprovals("pending")).map((a) => a.id)).toEqual([approval.id]);

    // The late answer continues from the message that asked: the later chat is not in the request.
    t.seen.length = 0;
    await bot.resolveApproval(approval.id, true);
    await vi.waitFor(() => expect(t.groupEvents.at(-1)).toMatchObject({ type: "ended", status: "done" }));
    expect(t.seen.length).toBeGreaterThan(0);
    expect(JSON.stringify(t.seen)).not.toContain("Hello there");
    expect(t.deskStates).toContainEqual(["approval", approval.id, "resolved"]);

    // The next chat turn sends the late tool result directly after its call.
    t.seen.length = 0;
    send(bot, "run_chat_2", "group:grp_1", "/think And now?");
    await vi.waitFor(() => expect(t.turn("run_chat_2")?.status).toBe("done"));
    const roles = t.seen[0]!;
    const asked = roles.findIndex((m) => m.toolCalls?.length);
    expect(roles[asked + 1]).toMatchObject({ role: "tool", toolCallId: roles[asked]!.toolCalls![0]!.id });
  });

  it("still replaces a chat turn that waits on an Approval", async () => {
    const t = setup();
    const bot = t.boot();
    await bot.updatePolicy({ preset: "ask-for-changes" });
    send(bot, "run_1", "main", "/send bob@example.com hi");
    await waitingApproval(bot);
    send(bot, "run_2", "main", "Never mind");
    expect(t.turn("run_1")?.status).toBe("stopped");
    expect(await bot.listApprovals("pending")).toEqual([]);
  });

  it("resolves the Desk item when Stop denies a background Approval", async () => {
    const t = setup();
    const bot = t.boot();
    await bot.updatePolicy({ preset: "ask-for-changes" });
    await bot.startSurfaceRun(groupRun("run_bg", "/send bob@example.com hi"));
    const approval = await waitingApproval(bot);
    await bot.stopRun("run_bg");
    await vi.waitFor(() => expect(t.deskStates).toContainEqual(["approval", approval.id, "resolved"]));
  });
});

describe("Restart during a background Run (EG-07)", () => {
  /** A Group reply that worked when the Durable Object restarted. */
  async function interrupted(t: ReturnType<typeof setup>, origin: RunOrigin = "group") {
    const bot = t.boot();
    await bot.startSurfaceRun(groupRun("run_bg", "Hello"));
    await vi.waitFor(() => expect(t.groupEvents.at(-1)).toMatchObject({ type: "ended" }));
    t.groupEvents.length = 0;
    t.db.update(schema.turns).set({ status: "working", endedAt: null, origin }).run();
    t.db.update(schema.runs).set({ status: "running", endedAt: null }).run();
  }

  it("closes the Run and tells the Group that the reply ended", async () => {
    const t = setup();
    await interrupted(t);
    t.boot();
    await vi.waitFor(() =>
      expect(t.groupEvents).toEqual([expect.objectContaining({ type: "ended", runId: "run_bg", status: "failed" })]),
    );
    expect(t.turn("run_bg")?.status).toBe("failed");
    await vi.waitFor(() => expect(t.run("run_bg")?.status).toBe("failed"));
    // The next start has nothing to report.
    t.boot();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(t.groupEvents).toHaveLength(1);
  });

  it("tries the ended event again when the Group does not answer", async () => {
    const t = setup();
    await interrupted(t);
    t.group.failures = 1;
    t.boot();
    await vi.waitFor(() => expect(t.groupEvents).toHaveLength(1), { timeout: 2000 });
  });
});

describe("Double-check risky steps (Auto-Review)", () => {
  it("checks a call that Act freely would run, and opens an Approval only when needed", async () => {
    const t = setup();
    const bot = t.boot();
    await bot.updatePolicy({ preset: "act-freely" });
    send(bot, "run_0", "main", "/send bob@example.com hi");
    await vi.waitFor(() => expect(t.turn("run_0")?.status).toBe("done"));
    expect(t.reviews).toEqual([]);

    await bot.updatePolicy({ autoReview: true });
    t.reviewer.allow = true;
    send(bot, "run_1", "main", "/send bob@example.com hello");
    await vi.waitFor(() => expect(t.turn("run_1")?.status).toBe("done"));
    expect(t.reviews).toEqual(["/send bob@example.com hello"]);
    expect(await bot.listApprovals("pending")).toEqual([]);

    t.reviewer.allow = false;
    send(bot, "run_2", "main", "/send eve@example.com hello");
    const approval = await waitingApproval(bot);
    expect(approval).toMatchObject({ toolName: "echo_send", actionClass: "send" });
    expect(t.turn("run_2")?.status).toBe("waiting");
  });

  it("does not answer for the User when Advanced sets Ask", async () => {
    const t = setup();
    const bot = t.boot();
    t.reviewer.allow = true;
    await bot.updatePolicy({ preset: "act-freely", autoReview: true });
    await bot.updatePolicy({ levels: { send: "ask" } });
    send(bot, "run_1", "main", "/send bob@example.com hi");
    await waitingApproval(bot);
    expect(t.reviews).toEqual([]);
  });
});
