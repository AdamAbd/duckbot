import { assertAgentUnused, setAgentEnabled, setAgentAdded } from "../computer/agent-place";
import { ComputerService } from "../computer/computer-service";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  claudeCapabilities,
  codexCapabilities,
  codingAgentEffort,
  ECHO_MODEL_ID,
  instaboxSecret,
  type BotSettings,
  type BrainOverrides,
  type DesktopView,
  type ModelSlots,
} from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage } from "../testing/do-sqlite";
import { createFakeInstabox } from "../testing/m3";

/** The computer of a Coding Agent (#208): the real `UserHub`, `BotAgent`, and D1 migrations. The relay is a fake. */

const objects = vi.hoisted(() => ({ get: (_kind: unknown): unknown => undefined }));
vi.mock("../rpc", () => ({
  agentStub: async (kind: unknown) => objects.get(kind),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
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
      return { id: crypto.randomUUID() };
    }
    async getSchedules() {
      return [];
    }
    async listSchedules() {
      return [];
    }
    async cancelSchedule() {
      return true;
    }
  },
}));
const { BotAgent } = await import("./bot-agent");
const { UserHub } = await import("../hub/user-hub");

const MIGRATIONS = join(import.meta.dirname, "../../../db/migrations/d1");
const INSTABOX = "https://instabox.test";
const KEY = "ibk_fake_0001";
const A = "dsk_a";
const B = "dsk_b";
const OTHER_USER = "dsk_other";
const REFUSED = "[conflict] This computer is not in your account. Choose another computer.";
const ECHO = { model: { vendor: "openai", model: ECHO_MODEL_ID }, effort: "medium" } as const;
const SLOTS: ModelSlots = { main: ECHO, background: null, backup: null };

function fakeD1() {
  const d1 = new DatabaseSync(":memory:");
  const network: { afterWrite?: () => Promise<void> } = {};
  for (const file of readdirSync(MIGRATIONS).sort())
    if (file.endsWith(".sql")) d1.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  const statement = (query: string, values: unknown[] = []) => {
    const all = () => d1.prepare(query).all(...(values as string[]));
    return {
      bind: (...next: unknown[]) => statement(query, next),
      all: async () => ({ results: all() }),
      raw: async () => all().map((row) => Object.values(row)),
      first: async () => all()[0] ?? null,
      run: async () => {
        const { changes } = d1.prepare(query).run(...(values as string[]));
        await network.afterWrite?.();
        return { success: true, meta: { changes: Number(changes) } };
      },
    };
  };
  return { d1, network, binding: { prepare: (query: string) => statement(query), batch: async () => [] } };
}

const desktop = (id: string, folders: string[] = []): DesktopView => ({
  id,
  // The same name: only the ID tells two computers apart.
  name: "MacBook Pro",
  platform: "macos",
  appVersion: "1.0.0",
  presence: "online",
  pairedAt: "2026-12-29T09:00:00.000Z",
  lastSeenAt: null,
  folders: folders.map((path) => ({ path, name: "app" })),
  foldersUpdatedAt: null,
  agents: (["claude-code", "codex", "agy"] as const).map((agent) => ({
    agent,
    installed: true,
    login: "signed_in",
    authMethods: ["local_login"],
  })),
  agentsCheckedAt: null,
  activeRuns: 0,
});

async function world(beforeFinish?: Promise<void>) {
  const { d1, network, binding } = fakeD1();
  for (const user of ["user_1", "user_2"])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('${user}', 'A', '${user}@example.com', 1, 1, 1)`);
  const pair = (id: string, user = "user_1") =>
    d1.exec(`INSERT INTO desktops (id, user_id, name, platform, public_key_hash, paired_at)
      VALUES ('${id}', '${user}', 'MacBook Pro', 'macos', 'hash_${id}', 1)`);
  pair(A);
  pair(B);
  pair(OTHER_USER, "user_2");
  const desktops = [desktop(A, ["/a/app"]), desktop(B, ["/b/app", "/a/app"])];
  const sessions: Array<{ desktopId: string; payload: Record<string, unknown> }> = [];
  const relay = {
    pickDesktop: async () => desktops.find((d) => d.presence === "online")?.id ?? null,
    getDesktop: async (id: string) => desktops.find((d) => d.id === id) ?? null,
    listDesktops: async () => desktops,
    remember: async () => undefined,
    startSession: async (_bot: string, desktopId: string, payload: { runId: string }) => {
      sessions.push({ desktopId, payload });
      setTimeout(async () => {
        await beforeFinish;
        await bot.codingRunEvent({
          name: "session.done",
          desktopId,
          payload: { runId: payload.runId, seq: 1, status: "succeeded", summary: "Done" },
        } as never);
      });
      return { ok: true, payload: { worktree: "/w", branch: "" } };
    },
  };
  const env = {
    UserHub: "hub",
    BotAgent: "bot",
    DesktopRelay: { idFromName: () => "relay", get: () => relay },
    DB: binding,
    KV: {
      get: async (key: string) => (key.startsWith("vendor-policy") ? null : kv.agents),
      put: async () => undefined,
    },
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
    INSTABOX_API_URL: INSTABOX,
    VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
  } as unknown as HarnessEnv;
  const kv: { agents: unknown } = { agents: null };
  const make = <T extends { onStart(): void }>(Class: new (ctx: never, env: never) => T, name: string) => {
    const object = new Class({ storage: fakeDoStorage(), waitUntil: () => undefined } as never, env as never);
    Object.assign(object, { name });
    object.onStart();
    return object;
  };
  const hub = make(UserHub, "user_1");
  const bot = make(BotAgent, "user_1:bot_1");
  objects.get = (kind) => (kind === "hub" ? hub : bot);
  const saveSlots = (slots: unknown) => hub.setModelSlots(slots, { echoModelId: ECHO_MODEL_ID });
  await saveSlots(SLOTS);
  await bot.updatePolicy({ preset: "act-freely" });
  let turns = 0;
  /** One chat turn, to its end or to its Approval. */
  const ask = async (project?: { desktopId: string; folder: string; readOnly: boolean }) => {
    const runId = `run_${(turns += 1)}`;
    (
      bot as unknown as {
        handleUserMessage(c: null, thread: string, run: string, text: string, q: undefined, p: unknown): void;
      }
    ).handleUserMessage(null, "main", runId, "Hello", undefined, project);
    return vi.waitFor(
      async () => {
        const turn = (await bot.listTurns("main")).find((t) => t.runId === runId);
        expect(turn && turn.status !== "working").toBe(true);
        return turn!;
      },
      { timeout: 10_000 },
    );
  };
  return { db: env.DB, d1, network, desktops, sessions, hub, bot, saveSlots, ask, kv };
}

beforeEach(() => {
  for (const method of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const instead = (turn: { steps: { kind: string; output: string | null }[] }) =>
  turn.steps.some((s) => s.kind === "notice" && s.output?.includes('"instead":"codex"'));

describe("The computer of a Model Slot", () => {
  it("protects the new default Desktop when Main saves before removal reads the revision", async () => {
    const t = await world();
    await t.bot.updateSettings({ execution: "desktop", desktopId: null });
    const snapshot = structuredClone(t.desktops);
    t.desktops[0]!.presence = "offline";
    await t.bot.setBrain({ agent: "codex" });
    const remove = (target: DesktopView) =>
      setAgentAdded(t.db, "user_1", target.id, "codex", false, async () => {
        const slots = await t.hub.getModelSlots("agent-check");
        const settings = await t.bot.getSettings("agent-check");
        await assertAgentUnused("codex", target, slots, [{ name: "A", busy: false, settings }], async () => t.desktops);
      });
    await expect(remove(snapshot[1]!)).rejects.toThrow("Main model");
    await remove(snapshot[0]!);
    await t.bot.setBrain({ agent: "codex", agentComputer: B });
  });

  it("refuses removal when a Run starts after the server reads this Bot", async () => {
    const t = await world();
    await expect(
      setAgentAdded(t.db, "user_1", A, "codex", false, async () => {
        await t.bot.startCodingRun({
          agent: "codex",
          desktopId: A,
          auth: "local_login",
          projectDir: "/a/app",
          prompt: "Check",
        });
      }),
    ).rejects.toThrow("changed");
    await t.bot.setBrain({ agent: "codex", agentComputer: A });
  });

  it("refuses removal if a Bot starts to use the global Main model after the check", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: A });
    await t.bot.setBrain({ main: ECHO });
    await expect(
      setAgentAdded(t.db, "user_1", A, "codex", false, async () => {
        expect((await t.bot.getSettings()).brain).toEqual({ main: ECHO });
        await t.bot.setBrain({});
      }),
    ).rejects.toThrow("changed");
  });

  it("checks the saved computer when an older app changes a Coding Agent", async () => {
    const t = await world();
    const previous = { agent: "claude-code", agentComputer: A } as const;
    await t.saveSlots({ ...SLOTS, ...previous });
    await t.bot.setBrain(previous);
    await setAgentAdded(t.db, "user_1", A, "codex", false, async () => {});
    await expect(t.bot.setBrain({ agent: "codex" })).rejects.toThrow("off");
    await expect(t.saveSlots({ ...SLOTS, agent: "codex" })).rejects.toThrow("off");
    expect((await t.bot.getSettings()).brain).toEqual(previous);
    expect(await t.hub.getModelSlots()).toMatchObject(previous);
  });

  it("checks Runs on for an unpinned global Main model without saving a Desktop in the slot", async () => {
    const t = await world();
    t.d1.exec("INSERT INTO bots (id,user_id,slug,name,role) VALUES ('bot_1','user_1','a','A','specialist')");
    await t.bot.updateSettings({ execution: "desktop", desktopId: null });
    await expect(
      setAgentAdded(t.db, "user_1", A, "codex", false, async () => {
        await t.saveSlots({ ...SLOTS, agent: "codex" });
      }),
    ).rejects.toThrow("changed");
    expect(await t.hub.getModelSlots()).not.toHaveProperty("agentComputer");
    await t.bot.updateSettings({ execution: "desktop", desktopId: B });
    await setAgentAdded(t.db, "user_1", A, "codex", false, async () => {});
    await expect(t.bot.updateSettings({ desktopId: A })).rejects.toThrow("off");
    await expect(t.bot.updateSettings({ desktopId: null })).rejects.toThrow("off");
    expect((await t.bot.getSettings()).desktopId).toBe(B);
  });

  it("checks an unpinned Bot Main model against Runs on", async () => {
    const t = await world();
    await t.bot.updateSettings({ execution: "desktop", desktopId: A });
    await setAgentAdded(t.db, "user_1", A, "codex", false, async () => {});
    await expect(t.bot.setBrain({ agent: "codex" })).rejects.toThrow("off");
  });

  it("refuses a Main model if removal wins during the Advanced Model check", async () => {
    const t = await world();
    vi.spyOn(t.hub, "assertAdvancedModels").mockImplementationOnce(async () => {
      await setAgentAdded(t.db, "user_1", A, "codex", false, async () => {
        expect((await t.bot.getSettings()).brain).toEqual({});
      });
    });
    await expect(t.bot.setBrain({ agent: "codex", agentComputer: A, advanced: {} })).rejects.toThrow("off");
    expect((await t.bot.getSettings()).brain).toEqual({});
  });

  it.each(["global", "Bot"])("refuses removal while a %s Main model save waits for the D1 reply", async (scope) => {
    const t = await world();
    const choice = { agent: "codex", agentComputer: A } as const;
    const remove = vi.fn(async () => {
      delete t.network.afterWrite;
      await expect(
        setAgentAdded(t.db, "user_1", A, "codex", false, async () => {
          await t.hub.getModelSlots("agent-check");
          await t.bot.getSettings("agent-check");
        }),
      ).rejects.toThrow("Main model is changing");
    });
    t.network.afterWrite = remove;
    if (scope === "global") await t.saveSlots({ ...SLOTS, ...choice });
    else await t.bot.setBrain(choice);
    expect(remove).toHaveBeenCalledOnce();
    await t.ask();
    expect(t.sessions.map((s) => s.desktopId)).toEqual([A]);
  });

  it("keeps a removed Coding Agent unavailable until the User adds it again", async () => {
    const t = await world();
    const choice = { agent: "codex", agentComputer: A } as const;
    await expect(setAgentAdded(t.db, "user_1", OTHER_USER, "codex", false, async () => {})).rejects.toThrow("account");
    await setAgentAdded(t.db, "user_1", A, "codex", false, async () => {});
    await expect(setAgentEnabled(t.db, "user_1", A, "codex", true)).rejects.toThrow("removed");
    await expect(setAgentEnabled(t.db, "user_1", A, "codex", false)).rejects.toThrow("removed");
    await expect(t.bot.setBrain(choice)).rejects.toThrow("off");
    await expect(
      t.bot.startCodingRun({
        agent: "codex",
        desktopId: A,
        auth: "local_login",
        projectDir: "/a/app",
        prompt: "Check",
      }),
    ).rejects.toThrow("off");
    await t.bot.setBrain({ ...choice, agentComputer: B });
    await t.ask();
    await setAgentAdded(t.db, "user_1", A, "codex", true, async () => {});
    await t.bot.setBrain(choice);
    await t.ask();
    expect(t.sessions.map((s) => s.desktopId)).toEqual([B, A]);
  });

  it("asks for a choice when this Coding Agent is off, even when its Desktop is offline", async () => {
    const t = await world();
    const choice = { agent: "codex", agentComputer: A } as const;
    await t.bot.setBrain(choice);
    await expect(setAgentEnabled(t.db, "user_1", OTHER_USER, "codex", false)).rejects.toThrow("account");
    await setAgentEnabled(t.db, "user_1", A, "codex", false);
    t.desktops[0]!.presence = "offline";
    const turn = await t.ask();
    expect(turn).toMatchObject({
      status: "failed",
      problem: { code: "agent_computer", agent: "codex", reason: "off" },
    });
    expect(instead(turn)).toBe(false);
    t.desktops[0]!.presence = "online";
    await expect(
      t.bot.startCodingRun({
        agent: "codex",
        desktopId: A,
        auth: "local_login",
        projectDir: "/a/app",
        prompt: "Check",
      }),
    ).rejects.toThrow("off");
    await t.bot.setBrain({ ...choice, agentComputer: B });
    await t.ask();
    await expect(t.bot.setBrain(choice)).rejects.toThrow("off");
    await setAgentEnabled(t.db, "user_1", A, "codex", true);
    await t.bot.setBrain(choice);
    await t.ask();
    expect(t.sessions.map((s) => s.desktopId)).toEqual([B, A]);
  });

  it("lets the active Run finish and blocks only the next one", async () => {
    let done!: () => void;
    const t = await world(
      new Promise<void>((resolve) => {
        done = resolve;
      }),
    );
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: A });
    const turn = t.ask();
    try {
      await vi.waitFor(async () => expect(await t.bot.listCodingRuns("active")).toHaveLength(1));
      await setAgentEnabled(t.db, "user_1", A, "codex", false);
    } finally {
      done();
    }
    expect((await turn).status).toBe("done");
    expect((await t.ask()).problem).toEqual({ code: "agent_computer", agent: "codex", reason: "off" });
    expect(t.sessions).toHaveLength(1);
    expect(await t.bot.listCodingRuns()).toMatchObject([{ status: "succeeded" }]);
  });

  it("checks a global slot without a computer before and after Approval", async () => {
    const t = await world();
    await t.bot.updateSettings({ execution: "desktop", desktopId: B });
    await t.saveSlots({ ...SLOTS, agent: "codex" });
    await t.bot.updatePolicy({ preset: "ask-for-changes" });
    expect((await t.ask()).status).toBe("waiting");
    await setAgentEnabled(t.db, "user_1", B, "codex", false);
    const [approval] = await t.bot.listApprovals("pending");
    await t.bot.resolveApproval(approval!.id, true);
    await vi.waitFor(async () =>
      expect((await t.bot.listTurns("main")).every((turn) => !["working", "waiting"].includes(turn.status))).toBe(true),
    );
    expect((await t.ask()).problem).toEqual({ code: "agent_computer", agent: "codex", reason: "off" });
    expect(t.sessions).toEqual([]);
    expect(await t.bot.listCodingRuns()).toEqual([]);
  });

  it("saves the Coding Agent and its computer, for all Bots and for one Bot, and runs only there", async () => {
    const t = await world();
    // `Runs on` has Duck Bot cloud. The first online Desktop is A.
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    expect(await t.hub.getModelSlots()).toMatchObject({ agent: "codex", agentComputer: B });
    expect((await t.ask()).status).toBe("done");
    expect(t.sessions.map((s) => s.desktopId)).toEqual([B]);

    const settings = await t.bot.setBrain({ agent: "codex", agentComputer: A });
    expect(settings.brain).toEqual({ agent: "codex", agentComputer: A });
    await t.ask();
    expect(t.sessions.map((s) => s.desktopId)).toEqual([B, A]);
    // The choice never changes `Runs on`.
    expect((await t.bot.getSettings()).execution).toBe("cloud");
  });

  it("refuses a computer of a different User, a removed one, and an unknown one with the same answer", async () => {
    const t = await world();
    t.d1.exec(`UPDATE desktops SET revoked_at = 2 WHERE id = '${B}'`);
    for (const agentComputer of [OTHER_USER, B, "dsk_unknown"]) {
      await expect(t.saveSlots({ ...SLOTS, agent: "codex", agentComputer })).rejects.toThrow(REFUSED);
      await expect(t.bot.setBrain({ agent: "codex", agentComputer })).rejects.toThrow(REFUSED);
    }
    expect((await t.hub.getModelSlots()).agent).toBeUndefined();
    expect((await t.bot.getSettings()).brain).toEqual({});
  });

  it("does not move to another computer when the selected one is offline: a BYOK Model answers", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    t.desktops[1]!.presence = "offline";
    const turn = await t.ask();
    expect(turn).toMatchObject({ status: "done", problem: null });
    expect(instead(turn)).toBe(true);
    expect(t.sessions).toEqual([]);
  });

  it("starts nothing on a computer that left the account, and says so", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    // The relay still answers for it.
    t.d1.exec(`UPDATE desktops SET revoked_at = 2 WHERE id = '${B}'`);
    const turn = await t.ask();
    expect(turn).toMatchObject({
      status: "done",
      problem: { code: "agent_computer", agent: "codex", reason: "removed" },
    });
    expect(instead(turn)).toBe(true);
    expect(t.sessions).toEqual([]);
    // The User can still change the other slots.
    await t.saveSlots({ ...(await t.hub.getModelSlots()), backup: ECHO });
    // An ID that moved to a different User gives the same result.
    t.d1.exec(`UPDATE desktops SET revoked_at = NULL, user_id = 'user_2' WHERE id = '${B}'`);
    expect((await t.ask()).problem).toEqual(turn.problem);
    expect(t.sessions).toEqual([]);
  });

  it("starts nothing when the account does not answer", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    await t.bot.updateSettings({ execution: "desktop", desktopId: A });
    t.d1.exec("ALTER TABLE desktops RENAME TO away");
    expect(await t.ask()).toMatchObject({ status: "done", problem: null });
    expect(t.sessions).toEqual([]);
  });

  it("keeps the computer when an older app saves the slot", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    await t.saveSlots({ ...SLOTS, agent: "codex", codex: { effort: "low" } });
    expect(await t.hub.getModelSlots()).toMatchObject({ agentComputer: B, codex: { effort: "low" } });
    await t.bot.setBrain({ agent: "codex", agentComputer: A });
    expect((await t.bot.setBrain({ agent: "codex", backup: ECHO })).brain.agentComputer).toBe(A);
    expect((await t.bot.setBrain({ main: ECHO })).brain).toEqual({ main: ECHO });
  });

  it("a slot without a computer uses `Runs on`, and gets no computer", async () => {
    const t = await world();
    await t.saveSlots({ ...SLOTS, agent: "codex" });
    await t.ask();
    expect(t.sessions).toEqual([]);
    await t.bot.updateSettings({ execution: "desktop", desktopId: B, workingFolder: "/b/app" });
    await t.ask();
    await t.bot.updateSettings({ execution: "desktop", desktopId: null });
    await t.ask();
    expect(t.sessions.map((s) => [s.desktopId, s.payload.projectDir])).toEqual([
      [B, "/b/app"],
      [A, expect.stringMatching(/^@bot\//)],
    ]);
    expect(await t.hub.getModelSlots()).not.toHaveProperty("agentComputer");
    expect((await t.bot.getSettings()).brain).toEqual({});
    // No Desktop is left, so the Bot says it.
    t.desktops.length = 0;
    expect((await t.ask()).problem).toEqual({ code: "agent_computer", agent: "codex", reason: "removed" });
  });

  it("uses a project folder only on its own computer", async () => {
    const t = await world();
    // B allows a folder with the same path.
    await t.bot.updateSettings({ execution: "desktop", desktopId: A, workingFolder: "/a/app" });
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    await t.ask();
    expect(t.sessions.at(-1)).toMatchObject({
      desktopId: B,
      payload: { projectDir: expect.stringMatching(/^@bot\//) },
    });
    // `Remember for this Bot` for the computer of the slot does not change `Runs on`.
    const remember = (desktopId: string, folder: string | null) =>
      t.bot.updateSettings({ projectFolder: { desktopId, folder } });
    await expect(remember(B, "/b/secret")).rejects.toThrow("This folder is not allowed");
    expect(await remember(B, "/b/app")).toMatchObject({ desktopId: A, workingFolder: "/a/app" });
    await t.ask();
    expect(t.sessions.at(-1)).toMatchObject({ desktopId: B, payload: { projectDir: "/b/app" } });
    // The next message continues on the branch of the task. The same choice again starts a new task.
    const branch = () => t.sessions.at(-1)!.payload["branch"];
    const first = branch();
    await t.ask();
    expect(branch()).toBe(first);
    await remember(B, "/b/app");
    await t.ask();
    expect(branch()).not.toBe(first);
    expect(await remember(B, null)).toMatchObject({ desktopId: A, workingFolder: "/a/app" });
    await t.ask();
    expect(t.sessions.at(-1)!.payload["projectDir"]).toMatch(/^@bot\//);
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: A });
    await t.ask();
    expect(t.sessions.at(-1)).toMatchObject({ desktopId: A, payload: { projectDir: "/a/app" } });
    const settings = await remember(A, "/a/app");
    expect(settings).toMatchObject({ desktopId: A, workingFolder: "/a/app" });
    expect(settings).not.toHaveProperty("projectFolder");
  });

  it("starts nothing for a project on a computer that is not the selected one", async () => {
    const t = await world();
    await t.bot.updateSettings({ execution: "desktop", desktopId: A });
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    expect(await t.ask({ desktopId: A, folder: "/a/app", readOnly: false })).toMatchObject({
      status: "failed",
      problem: { code: "agent_computer", agent: "codex", reason: "changed" },
    });
    expect(t.sessions).toEqual([]);
    await t.ask({ desktopId: B, folder: "/b/app", readOnly: true });
    expect(t.sessions).toMatchObject([{ desktopId: B, payload: { projectDir: "/b/app", readOnly: true } }]);
  });

  it("an Approval for one computer starts nothing on another one with the same name", async () => {
    const t = await world();
    await t.bot.updatePolicy({ preset: "ask-for-changes" });
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: B });
    expect((await t.ask()).status).toBe("waiting");
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: A });
    const [approval] = await t.bot.listApprovals("pending");
    await t.bot.resolveApproval(approval!.id, true);
    await vi.waitFor(async () =>
      expect((await t.bot.listTurns("main")).every((turn) => !["working", "waiting"].includes(turn.status))).toBe(true),
    );
    expect(t.sessions).toEqual([]);
  });

  it("runs on the selected cloud Computer, not on the one of `Runs on`", async () => {
    const t = await world();
    const instabox = createFakeInstabox({ apiKey: KEY, extraEnv: { FAKE_CLI_DELAY_MS: "1" } });
    vi.stubGlobal("fetch", (input: RequestInfo, init?: RequestInit) => instabox.fetch(input, init));
    for (const account of ["PRIMARY", "SECOND"]) {
      await t.hub.saveSecret({
        name: instaboxSecret(account),
        kind: "instabox-key",
        vendor: null,
        binding: { host: new URL(INSTABOX).host, header: "x-api-key", scheme: "" },
        value: KEY,
      });
      const machine = (await (
        await instabox.fetch(`${INSTABOX}/v1/machines`, {
          method: "POST",
          headers: { "x-api-key": KEY, "idempotency-key": account },
          body: JSON.stringify({ name: account }),
        })
      ).json()) as { machineId: string };
      t.d1.exec(`INSERT INTO computers (id, user_id, provider, account, external_id, name, status, created_at)
        VALUES ('cmp_${account}', 'user_1', 'instabox', '${account}', '${machine.machineId}', 'box', 'running', 1)`);
    }
    t.kv.agents = {
      agents: [{ agent: "codex", installed: true, login: "signed_in", authMethods: ["api_key"] }],
      checkedAt: "2026-12-29T09:00:00.000Z",
    };
    await t.bot.updateSettings({ execution: "computer", sandboxAccount: "PRIMARY" });
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: "cmp_SECOND" });
    t.d1.exec(
      `UPDATE computers SET folders = '[{"id":"a","path":"work"},{"id":"b","path":"shop"}]' WHERE id = 'cmp_SECOND'`,
    );
    const computerFolder = { account: "SECOND", folderId: "b", folder: "shop" };
    await expect(t.bot.updateSettings({ computerFolder: { ...computerFolder, folderId: "missing" } })).rejects.toThrow(
      "Choose a folder",
    );
    expect(await t.bot.updateSettings({ computerFolder })).toMatchObject({
      execution: "computer",
      sandboxAccount: "PRIMARY",
      sandboxFolderIds: { SECOND: "b" },
    });
    await t.ask();
    expect((await t.bot.listCodingRuns())[0]?.folder).toContain("/shop");
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: "cmp_PRIMARY" });
    await t.ask();
    // The newest Run is first.
    expect((await t.bot.listCodingRuns()).map((r) => r.computerId)).toEqual(["cmp_PRIMARY", "cmp_SECOND"]);
    // A choice on the same Computer stays off when the User changes a different switch.
    await setAgentEnabled(t.db, "user_1", "cmp_PRIMARY", "codex", false);
    await setAgentEnabled(t.db, "user_1", "cmp_PRIMARY", "claude-code", false);
    await setAgentEnabled(t.db, "user_1", "cmp_PRIMARY", "claude-code", true);
    expect((await t.ask()).problem).toEqual({ code: "agent_computer", agent: "codex", reason: "off" });
    await expect(t.bot.startCodingRun({ agent: "codex", executor: "computer", prompt: "Check" })).rejects.toThrow(
      "off",
    );
    // The User removes the second account.
    await t.saveSlots({ ...SLOTS, agent: "codex", agentComputer: "cmp_SECOND" });
    await expect(t.bot.setBrain({ agent: "agy", agentComputer: "cmp_SECOND" })).rejects.toThrow("needs a Desktop");
    const key = (await t.hub.listSecrets()).find((s) => s.name === instaboxSecret("SECOND"))!;
    await t.hub.deleteSecret(key.id);
    expect((await t.ask()).problem).toEqual({ code: "agent_computer", agent: "codex", reason: "removed" });
    expect(await t.bot.listCodingRuns()).toHaveLength(2);
    expect(t.sessions).toEqual([]);
  });
});

describe("The options of the Model picker", () => {
  it("change only the Model, its Effort, and its speed: never the Policy, the folders, or the access of a Run", async () => {
    const t = await world();
    await t.bot.updateSettings({ execution: "desktop", desktopId: A, workingFolder: "/a/app" });
    const access = (settings: BotSettings) => ({ ...settings, brain: null });
    const before = access(await t.bot.getSettings());
    /** What the Desktop gets, without the options and the values that each Run has for itself. */
    const run = async (brain: BrainOverrides) => {
      await t.bot.setBrain(brain);
      expect((await t.ask()).status).toBe("done");
      const {
        runId: _r,
        branch: _b,
        prompt: _p,
        model,
        effort,
        exactEffort,
        speed,
        ...rest
      } = t.sessions.at(-1)!.payload;
      expect(access(await t.bot.getSettings())).toEqual(before);
      return { rest, options: { model, effort, exactEffort, speed } };
    };
    const agents: Record<string, BrainOverrides[]> = {
      codex: [undefined, "gpt-6-sol", "gpt-5.5"].flatMap((model) => {
        const { efforts, fast } = codexCapabilities(model);
        const named = model ? { model } : {};
        return [
          { codex: named },
          ...efforts.map((e) => ({ codex: { ...named, ...codingAgentEffort(e) } })),
          ...(fast ? [{ codex: { ...named, speed: "fast" as const } }] : []),
        ].map((options) => ({ agent: "codex" as const, ...options }));
      }),
      "claude-code": (["sonnet", "opus", "haiku"] as const).flatMap((model) =>
        [undefined, ...claudeCapabilities(model).efforts].map((e) => ({
          agent: "claude-code" as const,
          claude: { model, desktopAuth: "local_login" as const, ...codingAgentEffort(e) },
        })),
      ),
      agy: [{ agent: "agy" }],
    };
    for (const choices of Object.values(agents)) {
      const first = await run({ ...choices[0]!, agentComputer: A });
      expect(first.rest).toMatchObject({ projectDir: "/a/app", readOnly: false, mode: "interactive" });
      const seen = new Set([JSON.stringify(first.options)]);
      for (const choice of choices.slice(1)) {
        const next = await run({ ...choice, agentComputer: A });
        expect(next.rest).toEqual(first.rest);
        seen.add(JSON.stringify(next.options));
      }
      // Each option changes the request.
      if (choices.length > 1) expect(seen.size).toBeGreaterThan(choices.length / 2);
    }
    // A different computer changes no setting, and gives no folder of the first one.
    await run({ agent: "codex", agentComputer: B });
    expect(t.sessions.at(-1)!.payload["projectDir"]).toMatch(/^@bot\//);
  });
});

function folderService() {
  const { d1, binding } = fakeD1();
  d1.exec(`INSERT INTO user (id,name,email,email_verified,created_at,updated_at)
    VALUES ('user_1','A','a@example.com',1,1,1);
    INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at,folder)
    VALUES ('cmp_1','user_1','instabox','m_1','box','running',1,'site')`);
  return new ComputerService({
    db: binding as unknown as D1Database,
    userId: "user_1",
    baseUrl: INSTABOX,
    kv: { get: async () => null } as unknown as KVNamespace,
    apiKey: async () => KEY,
    fetch: createFakeInstabox({ apiKey: KEY }).fetch,
  });
}

it("starts a replacement Computer without the previous Bot folders", async () => {
  const service = folderService();
  await service.remove("cmp_1");
  const replacement = await service.create();
  expect((await service.describe("shop"))?.folder).toBe("work");
  expect(replacement.legacyBotFolders).toBe(false);
  expect(replacement.folders?.[0]?.id).not.toBe("work");
  const added = await service.editFolder(
    {
      action: "add-folder",
      account: "PRIMARY",
      folder: "docs",
      computerId: replacement.computer!.id,
      folderRevision: 0,
    },
    async () => [{ name: "Chief of Staff", legacy: "shop", paths: [] }],
  );
  expect(added.folders?.map((f) => f.path)).toEqual(["work", "docs"]);
});

it("refuses stale edits after a replacement, path reuse, or revision change", async () => {
  const service = folderService();
  const request = {
    action: "remove-folder" as const,
    account: "PRIMARY",
    folder: "site",
    computerId: "cmp_1",
    folderId: "site",
    folderRevision: 0,
  };
  const unused = async () => [];
  await expect(service.editFolder({ ...request, computerId: "cmp_old" }, unused)).rejects.toThrow("Refresh");
  await service.editFolder(request, unused);
  await service.editFolder(
    { action: "add-folder", account: "PRIMARY", folder: "site", computerId: "cmp_1", folderRevision: 1 },
    unused,
  );
  await expect(service.editFolder({ ...request, folderRevision: 2 }, unused)).rejects.toThrow("Refresh");
  const folderId = (await service.view(false)).folders![0]!.id;
  await expect(service.editFolder({ ...request, folderId }, unused)).rejects.toThrow("Refresh");
  expect((await service.describe())?.folder).toBe("site");
});

it("preserves a folder if a Run starts after the active list was read", async () => {
  const service = folderService();
  const before = await service.describe();
  let started = false;
  await expect(
    service.editFolder(
      {
        action: "remove-folder",
        account: "PRIMARY",
        folder: "site",
        computerId: "cmp_1",
        folderRevision: 0,
        folderId: "site",
      },
      async () => {
        if (started) return [{ name: "Chief of Staff", paths: ["site/docs"] }];
        await before!.confirm();
        started = true;
        return [];
      },
    ),
  ).rejects.toThrow("Chief of Staff");
  expect((await service.view(false)).folders).toMatchObject([{ path: "site" }]);
  await service.editFolder(
    {
      action: "folder",
      account: "PRIMARY",
      folder: "new",
      previous: "site",
      computerId: "cmp_1",
      folderRevision: 1,
      folderId: "site",
    },
    async () => [],
  );
  await expect(before!.confirm()).rejects.toThrow();
});

it("keeps the original Working folders and follows a change by ID until removal", async () => {
  const service = folderService();
  const legacy = async () => [{ name: "Chief of Staff", legacy: "shop", paths: [] }];
  const target = { account: "PRIMARY", computerId: "cmp_1" };
  const added = await service.editFolder(
    { action: "add-folder", ...target, folderRevision: 0, folder: "docs" },
    legacy,
  );
  expect(added.folders?.map((f) => f.path)).toEqual(["site", "shop", "docs"]);
  await expect(
    service.editFolder({ action: "add-folder", ...target, folderRevision: 1, folder: "site" }, legacy),
  ).rejects.toThrow("already");
  await service.editFolder(
    { action: "folder", ...target, folderRevision: 1, folderId: "shop", folder: "shop/new", previous: "shop" },
    legacy,
  );
  expect((await service.describe("shop"))?.folder).toBe("shop/new");
  await service.editFolder(
    { action: "remove-folder", ...target, folderRevision: 2, folderId: "shop", folder: "shop/new" },
    legacy,
  );
  expect((await service.describe("shop"))?.folder).toBe("site");
  await service.editFolder(
    { action: "remove-folder", ...target, folderRevision: 3, folderId: "site", folder: "site" },
    legacy,
  );
  expect((await service.describe())?.folder).toBe("docs");
  await service.editFolder(
    { action: "remove-folder", ...target, folderRevision: 4, folderId: added.folders![2]!.id, folder: "docs" },
    legacy,
  );
  await expect(service.describe()).rejects.toMatchObject({ code: "folder_not_allowed" });
});

it("retries a failed Bot stop after unlinking, even after the User links another Computer", async () => {
  const t = await world();
  t.d1.exec(`INSERT INTO bots (id,user_id,slug,name,role) VALUES
    ('bot_1','user_1','one','One','chief-of-staff'), ('bot_2','user_2','two','Two','chief-of-staff');
    INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at)
    VALUES ('cmp_old','user_1','instabox','m_1','box','running',1),
           ('cmp_other','user_2','instabox','m_2','box','running',1)`);
  const alarms = new Map<string, { account: string; computerId: string }>();
  Object.assign(t.hub, {
    schedule: async (_delay: number, callback: string, payload: { account: string; computerId: string }) => {
      expect(callback).toBe("continueComputerRemoval");
      const id = crypto.randomUUID();
      alarms.set(id, payload);
      return { id };
    },
    cancelSchedule: async (id: string) => alarms.delete(id),
  });
  const stop = vi.spyOn(t.bot, "removeComputer").mockRejectedValueOnce(new Error("Bot unavailable"));
  expect(await t.hub.removeComputer("PRIMARY", "cmp_other")).toBe(false);
  expect(await t.hub.removeComputer("SECOND", "cmp_old")).toBe(false);
  expect(stop).not.toHaveBeenCalled();
  expect(alarms.size).toBe(0);
  expect(await t.hub.removeComputer("PRIMARY", "cmp_old")).toBe(true);
  expect(stop).toHaveBeenCalledExactlyOnceWith("cmp_old");
  expect(alarms.size).toBe(1);
  t.d1.exec(`INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at)
    VALUES ('cmp_new','user_1','instabox','m_1','box','running',2)`);
  const [id, payload] = [...alarms.entries()][0]!;
  alarms.delete(id);
  await t.hub.continueComputerRemoval(payload);
  expect(stop.mock.calls).toEqual([["cmp_old"], ["cmp_old"]]);
  expect(alarms.size).toBe(0);
  expect(t.d1.prepare("SELECT id FROM computers ORDER BY id").all()).toEqual([{ id: "cmp_new" }, { id: "cmp_other" }]);
});

it("reports an unlink failure to the User and keeps one retry during a D1 outage", async () => {
  const t = await world();
  t.d1.exec(`INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at)
    VALUES ('cmp_old','user_1','instabox','m_1','box','running',1);
    CREATE TRIGGER unavailable BEFORE DELETE ON computers BEGIN SELECT RAISE(ABORT, 'D1 unavailable'); END;`);
  const alarms: { account: string; computerId: string }[] = [];
  Object.assign(t.hub, {
    schedule: async (_delay: number, _callback: string, job: (typeof alarms)[number]) => {
      alarms.push(job);
      return { id: crypto.randomUUID() };
    },
    cancelSchedule: async () => alarms.pop(),
  });
  await expect(t.hub.removeComputer("PRIMARY", "cmp_old")).rejects.toThrow("D1 unavailable");
  expect(alarms).toHaveLength(1);
  await t.hub.continueComputerRemoval(alarms.shift()!);
  expect(alarms).toHaveLength(1);
  t.d1.exec("DROP TRIGGER unavailable");
  await t.hub.continueComputerRemoval(alarms.shift()!);
  expect(alarms).toHaveLength(0);
  expect(t.d1.prepare("SELECT id FROM computers").all()).toEqual([]);
});

it("accepts a path alone only on a legacy Computer and allows a reset after folder replacement", async () => {
  const t = await world();
  t.d1.exec(`INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at,folder)
    VALUES ('cmp_old','user_1','instabox','m_1','box','running',1,'shop')`);
  const old = { sandboxAccount: "PRIMARY", sandboxFolder: "shop" };
  expect((await t.bot.updateSettings(old)).sandboxFolderIds).toEqual({ PRIMARY: "shop" });
  t.d1.exec(`UPDATE computers SET folders = '[{"id":"new","path":"shop"}]'`);
  await expect(t.bot.updateSettings(old)).rejects.toThrow("Choose a folder");
  expect((await t.bot.getSettings()).sandboxFolderIds).toEqual({ PRIMARY: "shop" });
  expect(await t.bot.updateSettings({ ...old, sandboxFolder: null })).toMatchObject({
    sandboxFolders: {},
    sandboxFolderIds: {},
  });
});

it.each([60, 26 * 3600])(
  "retries removal for %i seconds with one alarm, immediate unlink and one late error",
  async (duration) => {
    const t = await world();
    t.d1.exec(`INSERT INTO bots (id,user_id,slug,name,role) VALUES ('bot_1','user_1','one','One','chief-of-staff');
 INSERT INTO computers (id,user_id,provider,external_id,name,status,created_at)
 VALUES ('cmp_old','user_1','instabox','m_1','box','running',1)`);
    const job = { account: "PRIMARY", computerId: "cmp_old" };
    let elapsed = 0;
    const alarms = new Map<string, number>();
    const start = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => start + elapsed * 1000);
    vi.spyOn(Math, "random").mockReturnValue(0);
    Object.assign(t.hub, {
      schedule: async (delay: number) => {
        const id = crypto.randomUUID();
        alarms.set(id, delay);
        return { id };
      },
      cancelSchedule: async (id: string) => alarms.delete(id),
    });
    const attempts: number[] = [];
    vi.spyOn(t.bot, "removeComputer").mockImplementation(async () => {
      attempts.push(elapsed);
      if (elapsed < duration) throw new Error("secret-canary");
    });
    // A stored callback from the old version has only these two fields.
    await t.hub.continueComputerRemoval(job);
    expect(t.d1.prepare("SELECT id FROM computers").all()).toEqual([]);
    while (alarms.size && attempts.length <= 40) {
      expect(alarms.size).toBe(1);
      const [id, delay] = [...alarms.entries()][0]!;
      alarms.delete(id);
      elapsed += delay;
      await t.hub.continueComputerRemoval(job);
    }
    expect(attempts.slice(0, 4)).toEqual([0, 15, 45, 105]);
    expect(alarms.size).toBe(0);
    if (duration === 60) expect(attempts).toHaveLength(4);
    else expect(attempts.filter((a) => a < 86400)).toHaveLength(31);
    const errors = vi.mocked(console.error).mock.calls;
    expect(errors).toHaveLength(duration === 60 ? 0 : 1);
    expect(JSON.stringify(errors)).not.toContain("secret-canary");
  },
);
