import {
  BotSettings,
  DAY_MS,
  fakeClock,
  HOUR_MS,
  isInQuietHours,
  lastRoutineRun,
  nextFireTime,
  NEW_BOT_POLICY,
  parseDreamPlan,
  routineIdOfApproval,
  type PutDeskItemInput,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { dreamPrompt } from "../memory/dreaming";
import { MemoryStore } from "../memory/memory-store";
import { memoryTools } from "../memory/tools";
import { SqliteMemoryIndex } from "../memory/vector-index";
import { ApprovalStore } from "../permissions/approval-store";
import { SecretLedger } from "../permissions/redaction";
import { registerExecutorProbe, type BackgroundRunRequest } from "../seams";
import { testDoDb } from "../testing/do-sqlite";
import { echoDreamPlan } from "../turn/echo-model";
import { extractDeskTitleAndBody, heartbeatPrompt, Proactivity, type ScheduledCallback } from "./engine";

/**
 * M2 exit criteria with fake clocks (AGENTS.md §4): Routines at 07:00 User time across DST,
 * Heartbeat cadence and quiet hours, Dreaming at 03:00 local, Missed Run + Catch-up, Run budgets.
 */

function localHm(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    at,
  );
}

function setup(options: {
  tz: string;
  start: string;
  settings?: Record<string, unknown>;
  backgroundActive?: () => Promise<boolean>;
  heartbeatReady?: () => Promise<boolean>;
  connectedApps?: () => Promise<string[]>;
  fetch?: typeof fetch;
  resolveExecution?: () => Promise<"desktop" | "computer" | null>;
  isAccountOn?: (app: string, accountId: string) => Promise<boolean>;
  accountsOfOldTriggers?: () => Promise<Record<string, string | null>>;
  postToChannel?: (channelId: string, markdown: string) => Promise<void>;
}) {
  const clock = fakeClock(options.start);
  const db = testDoDb(schema, schema.migrations);
  const alarms = new Map<string, { at: Date; callback: ScheduledCallback; payload: Record<string, unknown> }>();
  const fired: Array<{ callback: ScheduledCallback; at: Date }> = [];
  const turns: Array<{ runId: string; request: BackgroundRunRequest }> = [];
  const desk = new Map<string, PutDeskItemInput>();
  let settings = BotSettings.parse({ policy: NEW_BOT_POLICY, heartbeat: {}, runLimit: {}, ...options.settings });
  let seq = 0;
  const memory = new MemoryStore({ db, botId: "bot_1", index: new SqliteMemoryIndex(db), clock });
  const countRun = vi.fn();
  const plan = vi.fn((input: Parameters<typeof dreamPrompt>[0]) => parseDreamPlan(echoDreamPlan(dreamPrompt(input))));
  const engine = new Proactivity({
    countRun,
    backgroundActive: options.backgroundActive ?? (async () => true),
    heartbeatReady: options.heartbeatReady ?? (async () => true),
    db,
    botId: "bot_1",
    botName: () => "Chief of Staff",
    clock,
    scheduler: {
      schedule: async (at, callback, payload) => {
        const id = `sch_${(seq += 1)}`;
        alarms.set(id, { at, callback, payload });
        return id;
      },
      cancel: async (id) => {
        alarms.delete(id);
      },
      exists: async (id) => alarms.has(id),
    },
    timezone: async () => options.tz,
    settings: () => settings,
    startTurn: (runId, request) => turns.push({ runId, request }),
    putDesk: async (input) => {
      desk.set(`${input.type}:${input.refId}`, input);
    },
    setDeskState: async (type, refId, state) => {
      const item = desk.get(`${type}:${refId}`);
      if (item) desk.set(`${type}:${refId}`, { ...item, state });
    },
    memory,
    resolveHost: async () => ["93.184.215.14"],
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.postToChannel
      ? { postToChannel: options.postToChannel, resolveChannel: async (slug: string) => slug }
      : {}),
    dreamPlanner: async () => async (input) => plan(input),
    isAccountOn: options.isAccountOn ?? (async () => true),
    ...(options.accountsOfOldTriggers ? { accountsOfOldTriggers: options.accountsOfOldTriggers } : {}),
    ...(options.connectedApps ? { connectedApps: options.connectedApps } : {}),
    ...(options.resolveExecution ? { resolveExecution: options.resolveExecution } : {}),
  });

  /** Fire every due alarm in time order, moving the fake clock to each alarm. */
  async function advanceTo(target: string | Date) {
    const end = new Date(target).getTime();
    for (;;) {
      const next = [...alarms.entries()]
        .filter(([, a]) => a.at.getTime() <= end)
        .sort((a, b) => a[1].at.getTime() - b[1].at.getTime())[0];
      if (!next) break;
      const [id, alarm] = next;
      alarms.delete(id);
      clock.set(alarm.at);
      fired.push({ callback: alarm.callback, at: alarm.at });
      if (alarm.callback === "fireRoutine") {
        await engine.fireRoutine(alarm.payload as { routineId: string; scheduledFor?: string });
      } else if (alarm.callback === "heartbeat") {
        await engine.heartbeat();
      } else {
        await engine.dream();
      }
    }
    clock.set(end);
  }

  return {
    clock,
    db,
    engine,
    plan,
    countRun,
    memory,
    alarms,
    fired,
    turns,
    desk,
    advanceTo,
    setSettings: (patch: Record<string, unknown>) => {
      settings = BotSettings.parse({ ...settings, ...patch });
    },
  };
}

afterEach(() => {
  registerExecutorProbe(async (target) => target === "cloud");
  vi.restoreAllMocks();
});

describe("Routine card (#59)", () => {
  it("shows an unreviewed legacy Routine as paused without hiding a confirmed local Routine", async () => {
    const t = setup({ tz: "UTC", start: "2027-03-27T12:00:00Z" });
    const input = { title: "Brief", prompt: "Brief", schedule: "0 8 * * *" };
    const legacy = await t.engine.createRoutine(input);
    const card = await t.engine.resolveRoutineCard({ ...input, choices: [] });
    const store = new ApprovalStore(t.db, "bot_1", () => t.clock.now());
    const approval = await store.create({
      botId: "bot_1",
      threadId: "main",
      runId: "run_1",
      toolName: "create_routine",
      actionClass: "read",
      summary: "Create Brief",
      input: card,
      kind: "generic",
    });
    const local = routineIdOfApproval(approval.id);
    await store.resolve(approval.id, true, card, () => t.engine.addRoutineFromCard(local, card));
    await t.engine.scheduleRoutine(local);
    // Older copies have a schedule but no review markers.
    t.setSettings({ copy: { skills: [], apps: [] } });
    expect(t.engine.getRoutine(legacy.id)).toMatchObject({ reviewRequired: true, status: "paused", nextRunAt: null });
    expect(t.engine.routineSnapshot(legacy.id)?.status).toBe("paused");
    expect(t.engine.getRoutine(local)).toMatchObject({ reviewRequired: false, status: "active" });
    expect(t.engine.agenda(t.clock.now(), new Date("2027-03-28T12:00:00Z"))).toHaveLength(1);
    await t.advanceTo("2027-03-28T08:01:00Z");
    expect(t.turns.map((turn) => turn.request.routineId)).toEqual([local]);
  });

  it("saves the next time that the card showed, across a daylight saving change", async () => {
    // Berlin changes its clocks on 28 March 2027 at 02:00.
    const t = setup({ tz: "Europe/Berlin", start: "2027-03-27T12:00:00Z" });
    const card = await t.engine.resolveRoutineCard({ title: "Brief", prompt: "Brief", schedule: "0 8 * * *" } as never);
    expect(card.choices.map((c) => c.schedule)).toEqual(["0 8 * * *", "0 7 * * *", "0 9 * * *"]);
    const shown = card.choices.map((c) => nextFireTime(c.schedule, c.timezone, t.clock.now())!.toISOString());
    expect(shown).toEqual(["2027-03-28T06:00:00.000Z", "2027-03-28T05:00:00.000Z", "2027-03-28T07:00:00.000Z"]);
    t.engine.addRoutineFromCard("rtn_1", { ...card, ...card.choices[1]! });
    await t.engine.scheduleRoutine("rtn_1");
    expect(t.engine.getRoutine("rtn_1")?.nextRunAt).toBe(shown[1]);
  });

  it("gets its alarm after a restart that came before the alarm", async () => {
    const t = setup({ tz: "UTC", start: "2027-03-27T12:00:00Z" });
    const card = await t.engine.resolveRoutineCard({ title: "Brief", prompt: "Brief", schedule: "0 8 * * *" } as never);
    t.engine.addRoutineFromCard("rtn_1", card);
    await t.engine.ensureSchedules();
    await t.engine.ensureSchedules();
    expect([...t.alarms.values()].filter((a) => a.callback === "fireRoutine").map((a) => a.at.toISOString())).toEqual([
      "2027-03-28T08:00:00.000Z",
    ]);
  });
});

describe("Routine at 07:00 User time across DST", () => {
  const cases: Array<{ tz: string; from: string; days: number; label: string }> = [
    { tz: "America/New_York", from: "2026-03-06T15:00:00Z", days: 4, label: "spring forward (8 Mar)" },
    { tz: "America/New_York", from: "2026-10-30T15:00:00Z", days: 4, label: "fall back (1 Nov)" },
    { tz: "Europe/Berlin", from: "2026-03-27T12:00:00Z", days: 4, label: "spring forward (29 Mar)" },
    { tz: "Europe/Berlin", from: "2026-10-23T12:00:00Z", days: 4, label: "fall back (25 Oct)" },
    { tz: "Australia/Sydney", from: "2026-04-03T03:00:00Z", days: 4, label: "fall back (5 Apr)" },
    { tz: "Australia/Sydney", from: "2026-10-02T03:00:00Z", days: 4, label: "spring forward (4 Oct)" },
    { tz: "Asia/Jakarta", from: "2026-12-07T05:00:00Z", days: 4, label: "no DST" },
  ];

  for (const c of cases) {
    it(`${c.tz} ${c.label}: fires exactly at 07:00 local each day`, async () => {
      const t = setup({ tz: c.tz, start: c.from });
      const routine = await t.engine.createRoutine({
        title: "Morning brief",
        prompt: "Write my morning brief",
        schedule: "0 7 * * *",
      });
      expect(routine.timezone).toBe(c.tz);
      await t.advanceTo(new Date(new Date(c.from).getTime() + c.days * DAY_MS));
      const fires = t.fired.filter((f) => f.callback === "fireRoutine");
      expect(fires).toHaveLength(c.days);
      for (const f of fires) expect(localHm(f.at, c.tz)).toBe("07:00");
      // One Run (and one work turn) per fire, all on distinct local days.
      expect(t.turns).toHaveLength(c.days);
      expect(t.turns.every((x) => x.request.origin === "routine")).toBe(true);
      const days = new Set(t.engine.runs().map((r) => r.localDay));
      expect(days.size).toBe(c.days);
    });
  }

  it("a Routine in the User's zone moves with a timezone change and keeps 07:00 local", async () => {
    const t = setup({ tz: "Asia/Jakarta", start: "2026-12-07T05:00:00Z" });
    await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    await t.engine.onTimezoneChanged("Asia/Jakarta", "Europe/Berlin");
    await t.advanceTo("2026-12-09T05:00:00Z");
    const fires = t.fired.filter((x) => x.callback === "fireRoutine");
    expect(fires.length).toBeGreaterThan(0);
    for (const f of fires) expect(localHm(f.at, "Europe/Berlin")).toBe("07:00");
  });

  it("paused Routines do not fire", async () => {
    const t = setup({ tz: "Asia/Jakarta", start: "2026-12-07T05:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    await t.engine.updateRoutine(r.id, { status: "paused" });
    await t.advanceTo("2026-12-10T05:00:00Z");
    expect(t.turns).toHaveLength(0);
  });
});

describe("Watch-before-wake", () => {
  const routine = { title: "Watch", prompt: "Read it", schedule: "0 * * * *", watchUrl: "https://example.org/news" };

  it("wakes the Model only when the page changes", async () => {
    let page = "one";
    const t = setup({ tz: "UTC", start: "2026-12-10T00:30:00Z", fetch: async () => new Response(page) });
    await t.engine.createRoutine(routine);
    await t.advanceTo("2026-12-10T02:30:00Z");
    expect(t.turns).toHaveLength(1);
    page = "two";
    await t.advanceTo("2026-12-10T03:30:00Z");
    expect(t.turns).toHaveLength(2);
  });

  it("keeps an old Routine running, but never requests its private address", async () => {
    const send = vi.fn(async () => new Response("secret"));
    const t = setup({ tz: "UTC", start: "2026-12-10T00:30:00Z", fetch: send as typeof fetch });
    const r = await t.engine.createRoutine(routine);
    t.db
      .update(schema.routines)
      .set({ watch: { kind: "url-hash", target: "http://169.254.169.254/latest", lastHash: null } })
      .run();
    await t.advanceTo("2026-12-10T01:30:00Z");
    expect(send).not.toHaveBeenCalled();
    expect(t.turns).toHaveLength(1);
    expect(t.engine.getRoutine(r.id)?.status).toBe("active");
  });

  it("refuses a private address in the engine too", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T00:30:00Z" });
    await expect(t.engine.createRoutine({ ...routine, watchUrl: "https://10.0.0.1/" })).rejects.toThrow();
    const r = await t.engine.createRoutine(routine);
    await expect(t.engine.updateRoutine(r.id, { watchUrl: "http://example.org/" })).rejects.toThrow();
  });
});

describe("Heartbeat", () => {
  it("runs every 4 hours and never inside quiet hours 22:00–07:00", async () => {
    const tz = "Asia/Jakarta";
    const t = setup({ tz, start: "2026-12-10T01:00:00Z" }); // 08:00 local
    await t.engine.ensureSchedules();
    await t.advanceTo("2026-12-12T01:00:00Z");
    const beats = t.fired.filter((f) => f.callback === "heartbeat").map((f) => f.at);
    expect(localHm(beats[0]!, tz)).toBe("12:00");
    expect(beats.map((b) => localHm(b, tz))).toEqual([
      "12:00",
      "16:00",
      "20:00",
      "07:00",
      "11:00",
      "15:00",
      "19:00",
      "07:00",
    ]);
    for (const b of beats) {
      expect(isInQuietHours(b, tz, { start: "22:00", end: "07:00" })).toBe(false);
    }
    for (let i = 1; i < beats.length; i += 1) {
      expect(beats[i]!.getTime() - beats[i - 1]!.getTime()).toBeGreaterThanOrEqual(4 * HOUR_MS);
    }
    expect(t.turns.filter((x) => x.request.origin === "heartbeat")).toHaveLength(beats.length);
  });

  it("is silent when there is nothing to report, and posts to Desk otherwise", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
    const quiet = await t.engine.startRun({ origin: "heartbeat", prompt: "Heartbeat" });
    await t.engine.onRunEnded({ runId: quiet.runId, status: "done", reply: "NOTHING_TO_REPORT", threadId: "main" });
    expect([...t.desk.values()].filter((d) => d.type === "routine")).toHaveLength(0);
    const loud = await t.engine.startRun({ origin: "heartbeat", prompt: "Heartbeat" });
    await t.engine.onRunEnded({
      runId: loud.runId,
      status: "done",
      reply: "Dana Lee replied\nShe moved the call to 15:00.",
      threadId: "main",
    });
    const item = t.desk.get(`routine:${loud.runId}`)!;
    expect(item.title).toBe("Dana Lee replied");
    expect(item.body).toBe("She moved the call to 15:00.");
    expect(item.state).toBe("resolved");
    const activity = t.memory.activitySince(0).map((a) => a.detail);
    expect(activity).toContain("Nothing to report");
  });

  it("gives one notification for a result that also goes to a Channel (#228)", async () => {
    const result = async (postToChannel: () => Promise<void>) => {
      const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", postToChannel });
      const routine = await t.engine.createRoutine({
        title: "Prices",
        prompt: "Look",
        schedule: "0 7 * * *",
        channel: "pricing",
      });
      const run = await t.engine.startRun({ origin: "routine", routineId: routine.id, prompt: "Look" });
      await t.engine.onRunEnded({ runId: run.runId, status: "done", reply: "No changes", threadId: "main" });
      return t.desk.get(`routine:${run.runId}`)!;
    };
    // The Thread in the Channel has its own notification.
    expect((await result(async () => undefined)).notify).toBe(false);
    expect((await result(async () => Promise.reject(new Error("Not reachable")))).notify).not.toBe(false);
  });

  it.each([
    ["stopped", false],
    ["failed", undefined],
  ] as const)("a Run that is %s has a Desk item with notify = %s (#228)", async (status, notify) => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
    const { runId } = await t.engine.startRun({ origin: "routine", prompt: "Look" });
    await t.engine.onRunEnded({ runId, status, reply: "", threadId: "main" });
    expect(t.desk.get(`routine:${runId}`)!.notify).toBe(notify);
  });

  it("turned off: no alarm, no Run", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", settings: { heartbeat: { enabled: false } } });
    await t.engine.ensureSchedules();
    await t.advanceTo("2026-12-11T08:00:00Z");
    expect(t.fired.filter((f) => f.callback === "heartbeat")).toHaveLength(0);
  });

  it("builds dynamic heartbeatPrompt from connected apps and never mentions Desk", async () => {
    expect(heartbeatPrompt(["Gmail", "Google Calendar"])).toContain("Gmail, Google Calendar, and open Tasks");
    expect(heartbeatPrompt(["Gmail", "Google Calendar"])).not.toContain("Desk");
    expect(heartbeatPrompt([])).toContain("open Tasks and Memory");
    expect(heartbeatPrompt([])).not.toContain("Desk");

    const withApps = setup({
      tz: "UTC",
      start: "2026-12-10T10:00:00Z",
      connectedApps: async () => ["Gmail", "Linear"],
    });
    await withApps.engine.heartbeat();
    expect(withApps.turns[0]?.request.prompt).toContain("Gmail, Linear, and open Tasks");
    expect(withApps.turns[0]?.request.prompt).not.toContain("Desk");

    const noApps = setup({
      tz: "UTC",
      start: "2026-12-10T10:00:00Z",
      connectedApps: async () => [],
    });
    await noApps.engine.heartbeat();
    expect(noApps.turns[0]?.request.prompt).toContain("open Tasks and Memory");
    expect(noApps.turns[0]?.request.prompt).not.toContain("Desk");
  });

  it("cleans markdown and skips short colon intro lines for Desk titles", async () => {
    expect(extractDeskTitleAndBody("**Perlu diperhatikan:**\n- **Invoice #42** due tomorrow\n- Review PR #18")).toEqual(
      {
        title: "Invoice #42 due tomorrow",
        body: "- Review PR #18",
      },
    );
    expect(extractDeskTitleAndBody("Yang perlu diperhatikan:\n1. `deploy-prod` failed at 08:00")).toEqual({
      title: "deploy-prod failed at 08:00",
      body: "",
    });
    expect(extractDeskTitleAndBody("### **Weekly Digest**\n3 PRs merged.")).toEqual({
      title: "Weekly Digest",
      body: "3 PRs merged.",
    });

    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
    const run = await t.engine.startRun({ origin: "heartbeat", prompt: "Heartbeat" });
    await t.engine.onRunEnded({
      runId: run.runId,
      status: "done",
      reply: "**Perlu diperhatikan:**\n- **Dana Lee** moved the call to `15:00`\nCheck calendar.",
      threadId: "main",
    });
    const item = t.desk.get(`routine:${run.runId}`)!;
    expect(item.title).toBe("Dana Lee moved the call to 15:00");
    expect(item.body).toBe("Check calendar.");
  });
});

it("keeps six alarms but starts no Run without a key, then uses the next alarm", async () => {
  let ready = false;
  const t = setup({
    tz: "UTC",
    start: "2026-12-10T08:00:00Z",
    settings: { heartbeat: { quietHours: { enabled: false, start: "22:00", end: "07:00" } } },
    heartbeatReady: async () => ready,
  });
  await t.engine.ensureSchedules();
  await t.advanceTo("2026-12-11T08:00:00Z");
  expect(t.fired.filter((a) => a.callback === "heartbeat")).toHaveLength(6);
  expect(t.engine.runs()).toHaveLength(0);
  expect(t.desk.size).toBe(0);
  ready = true;
  await t.advanceTo("2026-12-11T12:00:00Z");
  expect(t.turns).toHaveLength(1);
});

describe("Dreaming", () => {
  it.each(["heartbeat", "routine"] as const)(
    "ignores silent and failed Heartbeats until a useful %s result",
    async (origin) => {
      const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
      for (const status of ["done", "failed"] as const) {
        const { runId } = await t.engine.startRun({ origin: "heartbeat", prompt: "Check" });
        await t.engine.onRunEnded({ runId, status, reply: "NOTHING_TO_REPORT", threadId: "main" });
      }
      await t.engine.dream();
      expect(t.plan).toHaveBeenCalledTimes(0);
      const { runId } = await t.engine.startRun({ origin, prompt: "Check" });
      await t.engine.onRunEnded({ runId, status: "done", reply: "Meeting at noon", threadId: "main" });
      await t.engine.dream();
      await t.engine.dream();
      expect(t.plan).toHaveBeenCalledTimes(1);
    },
  );
  it("runs at 03:00 local, updates Long-term Memory from the day, and every change is undoable", async () => {
    const tz = "Europe/Berlin";
    const t = setup({ tz, start: "2026-12-10T12:00:00Z", settings: { heartbeat: { enabled: false } } });
    await t.engine.ensureSchedules();
    t.memory.logActivity({
      kind: "message",
      summary: "You sent a message",
      detail: "I prefer short replies",
      timezone: tz,
    });
    t.memory.logActivity({
      kind: "message",
      summary: "You sent a message",
      detail: "My name is Dana Lee",
      timezone: tz,
    });
    await t.advanceTo("2026-12-11T06:00:00Z");
    const dreams = t.fired.filter((f) => f.callback === "dream");
    expect(dreams).toHaveLength(1);
    expect(localHm(dreams[0]!.at, tz)).toBe("03:00");

    const memories = await t.memory.longTerm();
    expect(memories.map((m) => m.content)).toEqual(["I prefer short replies"]);
    const changes = t.memory.changelog();
    const run = t.engine.runs().find((r) => r.origin === "dreaming")!;
    expect(run.status).toBe("done");
    expect(changes.filter((c) => c.runId === run.id)).toHaveLength(1);
    // Profile changes are proposals, never silent edits.
    expect(t.memory.profile()).toHaveLength(0);
    expect(t.memory.proposals("pending").map((p) => p.key)).toEqual(["Name"]);
    const deskDream = t.desk.get(`dreaming:${run.id}`)!;
    expect(deskDream.title).toBe("Memory updated overnight");
    expect(deskDream.body).toBe("1 change");

    await t.memory.undo(changes[0]!.id);
    expect(await t.memory.longTerm()).toHaveLength(0);
    expect(t.memory.changelog()[0]!.undoneAt).not.toBeNull();
  });

  it("skips empty days and runs at most once per local day; next run is 03:00 again", async () => {
    const tz = "America/New_York";
    const t = setup({ tz, start: "2026-10-30T12:00:00Z", settings: { heartbeat: { enabled: false } } });
    await t.engine.ensureSchedules();
    await t.advanceTo("2026-11-03T12:00:00Z"); // crosses the 1 Nov fall back
    const dreams = t.fired.filter((f) => f.callback === "dream");
    expect(dreams).toHaveLength(4);
    for (const d of dreams) expect(localHm(d.at, tz)).toBe("03:00");
    expect(t.engine.runs().filter((r) => r.origin === "dreaming")).toHaveLength(0);
    t.memory.logActivity({ kind: "message", summary: "You sent a message", detail: "Always cc Sam", timezone: tz });
    expect(await t.engine.dream({ reschedule: false })).toBe("done");
    expect(await t.engine.dream({ reschedule: false })).toBe("already");
  });
});

describe("Missed Run and Catch-up", () => {
  it("records a Missed Run when the executor is offline, then catches up once inside 12 hours", async () => {
    const tz = "Asia/Jakarta";
    const t = setup({ tz, start: "2026-12-10T20:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Nightly test check", prompt: "Run tests", schedule: "0 7 * * *" });
    registerExecutorProbe(async () => false);
    await t.advanceTo("2026-12-11T01:00:00Z"); // 08:00 local, alarm at 07:00
    const missed = t.engine.missedRuns(r.id);
    expect(missed).toHaveLength(1);
    expect(missed[0]!.resolution).toBe("pending");
    const item = t.desk.get(`missed-run:${missed[0]!.id}`)!;
    expect(item.title).toBe("Nightly test check didn’t run");
    expect(item.state).toBe("open");
    expect(t.turns).toHaveLength(0);

    registerExecutorProbe(async () => true);
    const result = await t.engine.catchUp();
    expect(result.caughtUp).toEqual([missed[0]!.id]);
    expect(t.turns).toHaveLength(1);
    expect(t.desk.get(`missed-run:${missed[0]!.id}`)!.state).toBe("resolved");
    expect(t.engine.missedRuns(r.id)[0]!.resolution).toBe("caught-up");
  });

  it("skips Missed Runs older than 12 hours (no mass backfill)", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T06:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    registerExecutorProbe(async () => false);
    await t.advanceTo("2026-12-12T08:00:00Z");
    expect(t.engine.missedRuns(r.id)).toHaveLength(3);
    registerExecutorProbe(async () => true);
    t.clock.set("2026-12-12T22:00:00Z"); // newest missed is 15 hours old
    const result = await t.engine.catchUp();
    expect(result.caughtUp).toEqual([]);
    expect(result.skipped).toHaveLength(3);
    expect(t.turns).toHaveLength(0);
  });

  it("Skip and Run now resolve exactly one Missed Run", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T06:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    registerExecutorProbe(async () => false);
    await t.advanceTo("2026-12-11T08:00:00Z");
    registerExecutorProbe(async () => true);
    const [newest, older] = t.engine.missedRuns(r.id);
    await t.engine.resolveMissed(newest!.id, "run");
    await t.engine.resolveMissed(older!.id, "skip");
    expect(t.turns).toHaveLength(1);
    expect(
      t.engine
        .missedRuns(r.id)
        .map((m) => m.resolution)
        .sort(),
    ).toEqual(["caught-up", "skipped"]);
  });
});

describe("Missed Run: at most one Run", () => {
  /** One Missed Run, and an executor that is back. */
  async function missedOne() {
    const t = setup({ tz: "UTC", start: "2026-12-10T06:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    registerExecutorProbe(async () => false);
    await t.advanceTo("2026-12-10T08:00:00Z");
    registerExecutorProbe(async () => true);
    const [missed] = t.engine.missedRuns(r.id);
    return { t, id: missed!.id, saved: () => t.engine.missedRuns(r.id)[0]!.resolution };
  }

  it("two `Run now` clicks at the same time start one Run", async () => {
    const { t, id, saved } = await missedOne();
    const results = await Promise.allSettled([t.engine.resolveMissed(id, "run"), t.engine.resolveMissed(id, "run")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")?.reason).toMatchObject({
      message: "[conflict] This Missed Run is already handled",
    });
    expect(t.turns).toHaveLength(1);
    expect(t.engine.runs()).toHaveLength(1);
    expect(saved()).toBe("caught-up");
  });

  it("`Run now` and the Catch-up at the same time start one Run", async () => {
    const { t, id, saved } = await missedOne();
    await Promise.allSettled([t.engine.resolveMissed(id, "run"), t.engine.catchUp()]);
    expect(t.turns).toHaveLength(1);
    expect(saved()).toBe("caught-up");
  });

  it("`Skip` during `Run now` leaves one answer, and a skipped Missed Run starts nothing", async () => {
    const { t, id, saved } = await missedOne();
    const results = await Promise.allSettled([t.engine.resolveMissed(id, "run"), t.engine.resolveMissed(id, "skip")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(t.turns).toHaveLength(saved() === "caught-up" ? 1 : 0);
  });

  it("stays open after a refusal", async () => {
    const { t, id, saved } = await missedOne();
    t.setSettings({ runLimit: { runsPerDay: 1 } });
    await t.engine.startRun({ origin: "trigger", prompt: "x" });
    await expect(t.engine.resolveMissed(id, "run")).rejects.toThrow("Run limit");
    expect(saved()).toBe("pending");
    expect(t.desk.get(`missed-run:${id}`)!.state).toBe("open");
    expect(t.turns).toHaveLength(1);
  });

  it("closes the Desk card on the next answer when Desk did not get the first one", async () => {
    const { t, id } = await missedOne();
    await t.engine.resolveMissed(id, "run");
    const item = t.desk.get(`missed-run:${id}`)!;
    t.desk.set(`missed-run:${id}`, { ...item, state: "open" });
    await expect(t.engine.resolveMissed(id, "run")).rejects.toThrow("already handled");
    expect(t.desk.get(`missed-run:${id}`)!.state).toBe("resolved");
    expect(t.turns).toHaveLength(1);
  });
});

describe("Run now", () => {
  const start = "2026-12-10T08:00:00Z";
  const brief = { title: "Brief", prompt: "Brief", schedule: "0 7 * * *" };

  it("starts one Run for two clicks at the same time, and again after the Run ended", async () => {
    const t = setup({ tz: "UTC", start });
    const r = await t.engine.createRoutine(brief);
    const [first, second] = await Promise.all([t.engine.runRoutineNow(r.id), t.engine.runRoutineNow(r.id)]);
    expect([first.status, second.status]).toEqual(["started", "already-running"]);
    expect(second.runId).toBe(first.runId);
    expect(t.turns).toHaveLength(1);
    t.engine.finishRun(first.runId, "done");
    expect((await t.engine.runRoutineNow(r.id)).status).toBe("started");
    expect(t.turns).toHaveLength(2);
  });

  it("a Run of one Routine does not block another Routine", async () => {
    const t = setup({ tz: "UTC", start });
    const a = await t.engine.createRoutine(brief);
    const b = await t.engine.createRoutine({ ...brief, title: "Digest" });
    await t.engine.runRoutineNow(a.id);
    expect((await t.engine.runRoutineNow(b.id)).status).toBe("started");
  });

  it("refuses with `run-limit` at the daily Run limit, also while a Run works", async () => {
    const t = setup({ tz: "UTC", start, settings: { runLimit: { runsPerDay: 1 } } });
    const r = await t.engine.createRoutine(brief);
    expect((await t.engine.runRoutineNow(r.id)).status).toBe("started");
    expect((await t.engine.runRoutineNow(r.id)).status).toBe("run-limit");
    expect(t.turns).toHaveLength(1);
    expect(t.engine.missedRuns(r.id)).toEqual([]);
  });

  it.each([
    ["desktop", "desktop-offline"],
    ["computer", "computer-unavailable"],
  ] as const)("refuses a %s Routine with `%s` when nothing can run it", async (execution, status) => {
    const t = setup({ tz: "UTC", start, resolveExecution: async () => null });
    const r = await t.engine.createRoutine({ ...brief, execution });
    expect((await t.engine.runRoutineNow(r.id)).status).toBe(status);
    expect(t.turns).toEqual([]);
    expect(t.engine.runs()).toEqual([]);
  });
});

describe("Routine details", () => {
  it("shows the next local time across DST, and no next time for a paused Routine", async () => {
    const tz = "America/New_York";
    const t = setup({ tz, start: "2026-03-07T11:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    const next = () => t.engine.routineDetail(r.id)!.routine.nextRunAt;
    expect(next()).toBe("2026-03-07T12:00:00.000Z"); // 07:00 EST
    await t.advanceTo("2026-03-07T12:00:00Z");
    expect(next()).toBe("2026-03-08T11:00:00.000Z"); // 07:00 EDT, 23 hours later
    await t.engine.updateRoutine(r.id, { status: "paused" });
    expect(next()).toBeNull();
  });

  it("the last Run is the newest of the started and the Missed Runs", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T06:00:00Z" });
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 7 * * *" });
    const last = () => lastRoutineRun(t.engine.routineDetail(r.id)!);
    expect(last()).toBeNull();
    await t.advanceTo("2026-12-10T07:30:00Z");
    expect(last()).toEqual({ at: "2026-12-10T07:00:00.000Z", status: "running" });
    t.engine.finishRun(t.turns[0]!.runId, "failed");
    expect(last()?.status).toBe("failed");
    registerExecutorProbe(async () => false);
    await t.advanceTo("2026-12-11T07:30:00Z");
    expect(last()).toEqual({ at: "2026-12-11T07:00:00.000Z", status: "missed" });
    registerExecutorProbe(async () => true);
    await t.engine.catchUp();
    expect(last()).toEqual({ at: "2026-12-11T07:30:00.000Z", status: "running" });
  });
});

describe("Run budget", () => {
  it("blocks Run N+1 of the local day and warns once at 80%", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", settings: { runLimit: { runsPerDay: 3 } } });
    for (let i = 0; i < 3; i += 1) {
      expect((await t.engine.startRun({ origin: "trigger", prompt: "x" })).status).toBe("started");
    }
    expect((await t.engine.startRun({ origin: "trigger", prompt: "x" })).status).toBe("run-limit");
    expect(t.turns).toHaveLength(3);
    const warnings = [...t.desk.values()].filter((d) => d.type === "usage-warning");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.title).toBe("Chief of Staff used 3 of 3 Runs today");
    // A Routine that hits the budget becomes a Missed Run (reason run-limit).
    const r = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 9 * * *" });
    await t.advanceTo("2026-12-10T09:30:00Z");
    expect(t.engine.missedRuns(r.id)[0]!.reason).toBe("run-limit");
    // The budget starts again at local midnight.
    t.clock.set("2026-12-11T00:01:00Z");
    expect((await t.engine.startRun({ origin: "trigger", prompt: "x" })).status).toBe("started");
  });
});

describe("Triggers and mark_reported", () => {
  it("matches app events, debounces, and remembers reported items", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
    await t.engine.createTrigger({
      app: "gmail",
      event: "new_email",
      title: "New email from Dana Lee",
      prompt: "Triage it",
      debounceMs: 60_000,
      account: "acc_1",
    });
    const event = { eventId: "e1", app: "gmail", account: "acc_1", event: "new_email", data: { subject: "Hi" } };
    expect(await t.engine.onTriggerEvent(event as never)).toHaveLength(1);
    expect(await t.engine.onTriggerEvent({ ...event, eventId: "e2" } as never)).toHaveLength(0);
    t.clock.advance(61_000);
    expect(await t.engine.onTriggerEvent({ ...event, eventId: "e3" } as never)).toHaveLength(1);
    expect(t.engine.markReported(["email:42"])).toBe(1);
    expect(t.engine.reported(["email:42", "email:43"])).toEqual(["email:42"]);
  });

  it("removes old reports once per day and keeps recent reports (#460)", () => {
    const { engine, clock } = setup({ tz: "UTC", start: "2026-01-01T00:00:00Z" });
    engine.markReported(["old"]);
    clock.advance(2 * DAY_MS);
    engine.markReported(["recent"]);
    clock.advance(89 * DAY_MS);
    const cleanup = vi.spyOn(engine, "pruneReported");
    engine.markReported(["today"]);
    engine.markReported(["another"]);
    expect(engine.reported(["old", "recent", "today"])).toEqual(["recent", "today"]);
    expect(cleanup).toHaveBeenCalledTimes(1);
    clock.advance(DAY_MS);
    cleanup.mockImplementation(() => {
      throw new Error("cleanup unavailable");
    });
    expect(engine.markReported(["saved"])).toBe(1);
    expect(engine.reported(["saved"])).toEqual(["saved"]);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  const values = { app: "gmail", event: "new_email", title: "Mail", prompt: "Triage it" };
  const mail = (account: string | null, eventId: string) =>
    ({ eventId, app: "gmail", account, event: "new_email", data: {} }) as never;

  it("stops when the account goes off between two Triggers of one event (#235)", async () => {
    const t = setup({
      tz: "UTC",
      start: "2026-12-10T08:00:00Z",
      isAccountOn: async (): Promise<boolean> => t.turns.length === 0,
    });
    await t.engine.createTrigger({ ...values, account: "acc_1" });
    await t.engine.createTrigger({ ...values, account: "acc_1" });
    expect(await t.engine.onTriggerEvent(mail("acc_1", "e1"))).toHaveLength(1);
  });

  it("gives an old Trigger its account one time, and pauses one that nobody knows (#235)", async () => {
    const found: Record<string, string | null> = {};
    const accountsOfOldTriggers = vi.fn(async () => found);
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", accountsOfOldTriggers });
    const known = await t.engine.createTrigger(values);
    const unknown = await t.engine.createTrigger({ ...values, title: "Unknown" });
    Object.assign(found, { [known.id]: "acc_1", [unknown.id]: null });
    expect(await t.engine.onTriggerEvent(mail("acc_2", "e1"))).toEqual([]);
    expect(await t.engine.onTriggerEvent(mail("acc_1", "e2"))).toHaveLength(1);
    expect(t.engine.listTriggers()).toMatchObject([
      { id: known.id, accountId: "acc_1", status: "active" },
      { id: unknown.id, accountId: null, status: "paused" },
    ]);
    expect(accountsOfOldTriggers).toHaveBeenCalledOnce();
  });
});

describe("Canary Secret with Memory", () => {
  it("never stores a Secret in Memory or logs it", async () => {
    const canary = "duckbot-canary-7f3a9c1e5b";
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
    const lines: string[] = [];
    for (const level of ["info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((line: string) => lines.push(line));
    }
    const ledger = new SecretLedger();
    ledger.add(canary);
    const [remember] = memoryTools(t.memory);
    await remember!.execute({ content: `The deploy key is ${canary}` }, {
      ledger,
    } as never);
    const billingFixture = `sk_test_${"0".repeat(24)}`;
    await remember!.execute({ content: `Token ${billingFixture} is for billing` }, { ledger } as never);
    t.memory
      .withRedaction((x) => ledger.redact(x))
      .logActivity({ kind: "message", summary: "You sent a message", detail: `use ${canary}`, timezone: "UTC" });
    const dump = JSON.stringify({
      memories: await t.memory.longTerm(),
      activity: t.memory.activitySince(0),
      changes: t.memory.changelog(),
      export: await t.memory.exportAll("Chief of Staff"),
    });
    expect(dump).not.toContain(canary);
    expect(dump).not.toContain(billingFixture);
    expect(lines.join("\n")).not.toContain(canary);
  });
});

it("removes old alarms on restart and keeps one per enabled function", async () => {
  const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z" });
  await t.engine.ensureSchedules();
  const callbacks = () => [...t.alarms.values()].map((a) => a.callback).sort();
  expect(callbacks()).toEqual(["dream", "heartbeat"]);
  t.setSettings({ paused: true });
  await t.engine.ensureSchedules();
  expect(callbacks()).toEqual([]);
  for (const paused of [false, false, true, true, false]) {
    t.setSettings({ paused });
    await t.engine.onSettingsChanged();
    expect(callbacks()).toEqual(paused ? [] : ["dream", "heartbeat"]);
  }
  t.setSettings({ heartbeat: { enabled: false } });
  await t.engine.onSettingsChanged();
  expect(callbacks()).toEqual(["dream"]);
  t.setSettings({ heartbeat: { enabled: true }, dreaming: { enabled: false } });
  await t.engine.onSettingsChanged();
  expect(callbacks()).toEqual(["heartbeat"]);
});

describe("Pause this Bot (#82)", () => {
  const event = { app: "gmail", account: "acc_1", event: "NEW", data: {}, eventId: "e1" } as never;

  it("starts no Routine, Heartbeat, Trigger or Dreaming until the User turns the Bot on", async () => {
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", settings: { paused: true } });
    const routine = await t.engine.createRoutine({ title: "Brief", prompt: "Brief", schedule: "0 9 * * *" } as never);
    await t.engine.scheduleHeartbeat();
    await t.advanceTo("2026-12-11T08:00:00Z");
    expect(t.fired.map((f) => f.callback)).toEqual(["fireRoutine"]);
    expect(await t.engine.runRoutineNow(routine.id)).toEqual({ runId: "", status: "paused" });
    expect(await t.engine.onTriggerEvent(event)).toEqual([]);
    expect(await t.engine.dream({ reschedule: false })).toBe("off");
    expect(t.turns).toEqual([]);
    expect(t.db.select().from(schema.runs).all()).toEqual([]);
    expect([...t.desk.values()]).toEqual([]);

    t.setSettings({ paused: false });
    await t.advanceTo("2026-12-11T10:00:00Z");
    expect(t.turns.map((x) => x.request.origin)).toContain("routine");
  });

  it("starts no turn when the pause comes while a Run starts", async () => {
    const t = setup({
      tz: "UTC",
      start: "2026-12-10T08:00:00Z",
      settings: { runLimit: { runsPerDay: 1, codingAgentMinutes: 30 } },
    });
    // The first Run of the day writes the usage warning on Desk, after the Run row and before the turn.
    vi.spyOn(t.desk, "set").mockImplementation(() => (t.setSettings({ paused: true }), t.desk));
    expect((await t.engine.startRun({ origin: "routine", prompt: "Brief" })).status).toBe("paused");
    expect(t.turns).toEqual([]);
    expect(t.db.select().from(schema.runs).all()).toMatchObject([{ status: "stopped" }]);
  });

  it("quiet hours that are off do not move a Heartbeat", async () => {
    const quietHours = { start: "00:00", end: "23:00", enabled: false };
    const t = setup({ tz: "UTC", start: "2026-12-10T08:00:00Z", settings: { heartbeat: { quietHours } } });
    expect((await t.engine.scheduleHeartbeat())?.toISOString()).toBe("2026-12-10T12:00:00.000Z");
    expect(await t.engine.heartbeat()).toBe("started");
  });
});

it("counts a failed Run on its start date without its prompt", async () => {
  const start = "2026-12-29T23:59:59Z";
  const t = setup({ tz: "Asia/Jakarta", start });
  const { runId } = await t.engine.startRun({ origin: "heartbeat", prompt: "private-prompt" });
  t.clock.set(new Date("2026-12-30T00:00:01Z"));
  t.engine.finishRun(runId, "failed", 0, "model_rate_limit");
  expect(t.countRun.mock.calls).toEqual([
    [runId, Date.parse(start), false, "heartbeat"],
    [runId, Date.parse(start), true, "heartbeat", "model_rate_limit"],
  ]);
});

it("pauses only automatic work and resumes once from now without undoing a manual pause", async () => {
  const start = "2027-01-01T08:00:00Z";
  const t = setup({
    tz: "UTC",
    start,
    backgroundActive: async (): Promise<boolean> => t.clock.now().getTime() < Date.parse(start) + 30 * DAY_MS,
  });
  await t.engine.ensureSchedules();
  t.clock.advance(30 * DAY_MS - 1000);
  expect(await t.engine.heartbeat()).toBe("started");
  t.clock.advance(1000);
  expect(await t.engine.dream()).toBe("off");
  await t.engine.ensureSchedules();
  expect(t.alarms.size).toBe(0);
  const r = await t.engine.createRoutine({ title: "Daily", prompt: "Check", schedule: "0 9 * * *" } as never);
  expect((await t.engine.runRoutineNow(r.id)).status).toBe("started");
  await t.engine.createTrigger({
    app: "gmail",
    account: "acc_1",
    event: "new_email",
    title: "Email",
    prompt: "Read",
    debounceMs: 60000,
  });
  expect(
    await t.engine.onTriggerEvent({
      app: "gmail",
      account: "acc_1",
      event: "new_email",
      eventId: "evt",
      data: {},
    } as never),
  ).toHaveLength(1);
  t.clock.advance(DAY_MS);
  await t.engine.resumeBackground();
  await t.engine.resumeBackground();
  expect(t.alarms.size).toBe(3);
  expect([...t.alarms.values()].find((a) => a.callback === "heartbeat")?.at.toISOString()).toBe(
    "2027-02-01T12:00:00.000Z",
  );
  expect(t.turns).toHaveLength(3);
  t.setSettings({ paused: true });
  await t.engine.onSettingsChanged();
  await t.engine.resumeBackground();
  expect(t.alarms.size).toBe(1);
});
