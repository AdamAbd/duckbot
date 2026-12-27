import { describe, expect, it } from "vite-plus/test";
import {
  buildAgenda,
  describeSchedule,
  isNothingToReport,
  memoryExportFile,
  parseDreamPlan,
  reportedKey,
  routineChoices,
  taskDetailLine,
  usageWarningDue,
  type MemoryExport,
} from "./index";

describe("describeSchedule", () => {
  it("uses plain words, never cron text", () => {
    expect(describeSchedule("0 7 * * *")).toBe("Every day");
    expect(describeSchedule("0 8 * * 1-5")).toBe("Every weekday");
    expect(describeSchedule("0 9 * * 4")).toBe("Every Thursday");
    expect(describeSchedule("0 * * * *")).toBe("Every hour");
    expect(describeSchedule("0 9 1 * *")).toBe("Every month on day 1");
    expect(describeSchedule("bad")).toBe("Custom schedule");
  });
});

describe("buildAgenda", () => {
  const from = new Date("2026-12-07T00:00:00+07:00");
  const to = new Date("2026-12-14T00:00:00+07:00");
  const routine = {
    id: "r1",
    title: "Morning brief",
    schedule: "0 8 * * 1-5",
    timezone: "Asia/Jakarta",
    status: "active" as const,
    watch: null,
  };

  it("lists planned times in local time and matches finished Runs", () => {
    const items = buildAgenda({
      botId: "b1",
      routines: [routine],
      triggers: [{ id: "t1", app: "gmail", title: "New email from Dana Lee" }],
      runs: [
        {
          id: "run1",
          origin: "routine",
          routineId: "r1",
          triggerId: null,
          status: "done",
          startedAt: "2026-12-08T01:00:05.000Z",
          endedAt: "2026-12-08T01:02:00.000Z",
        },
        {
          id: "run2",
          origin: "trigger",
          routineId: null,
          triggerId: "t1",
          status: "done",
          startedAt: "2026-12-08T00:40:00.000Z",
          endedAt: "2026-12-08T00:41:00.000Z",
        },
      ],
      from,
      to,
    });
    const routineItems = items.filter((i) => i.kind === "routine");
    expect(routineItems).toHaveLength(5);
    expect(routineItems[0]!.at).toBe("2026-12-07T01:00:00.000Z");
    expect(routineItems[1]!.state).toBe("done");
    expect(routineItems[1]!.cadence).toBe("Every weekday");
    const trigger = items.find((i) => i.kind === "trigger")!;
    expect(trigger.title).toBe("New email from Dana Lee");
    expect(items.indexOf(trigger)).toBeLessThan(items.indexOf(routineItems[1]!));
  });

  it("tells a stopped Run from a failed Run", () => {
    const run = { routineId: null, triggerId: "t1", origin: "trigger" as const, endedAt: null };
    const items = buildAgenda({
      botId: "b1",
      routines: [routine],
      triggers: [{ id: "t1", app: "gmail" }],
      runs: [
        { ...run, id: "a", status: "stopped", startedAt: "2026-12-08T00:10:00.000Z" },
        { ...run, id: "b", status: "failed", startedAt: "2026-12-08T00:20:00.000Z" },
        {
          ...run,
          id: "c",
          origin: "routine",
          routineId: "r1",
          triggerId: null,
          status: "stopped",
          startedAt: "2026-12-08T01:00:00.000Z",
        },
      ],
      from,
      to,
    }).filter((i) => i.state !== "upcoming");
    expect(items.map((i) => [i.state, i.stopped ?? false])).toEqual([
      ["failed", true],
      ["failed", false],
      ["failed", true],
    ]);
  });

  it("hides paused Routines", () => {
    expect(
      buildAgenda({ botId: "b1", routines: [{ ...routine, status: "paused" }], triggers: [], runs: [], from, to }),
    ).toEqual([]);
  });
});

describe("parseDreamPlan", () => {
  it("keeps valid ops and drops invalid ones", () => {
    const plan = parseDreamPlan(
      'Sure: {"ops":[{"op":"add","content":"Prefers short replies"},{"op":"delete"},{"op":"propose-profile","key":"Work hours","value":"08:00-16:00"}],"summary":"2 changes"}',
    );
    expect(plan.ops.map((o) => o.op)).toEqual(["add", "propose-profile"]);
    expect(plan.summary).toBe("2 changes");
  });

  it("returns an empty plan for broken output", () => {
    expect(parseDreamPlan("no json")).toEqual({ ops: [], summary: "" });
    expect(parseDreamPlan("{not json}")).toEqual({ ops: [], summary: "" });
  });
});

describe("memory export", () => {
  const data: MemoryExport = {
    bot: "Chief of Staff",
    exportedAt: "2026-12-11T10:00:00.000Z",
    profile: [{ key: "Work hours", value: "09:00-17:00", updatedAt: "2026-12-10T10:00:00.000Z" }],
    longTermMemory: [
      {
        id: "m1",
        botId: "b1",
        content: "Primary repo is duckbot",
        source: "dreaming",
        shared: false,
        createdAt: "2026-12-10T03:00:00.000Z",
        updatedAt: "2026-12-10T03:00:00.000Z",
      },
    ],
    activityLog: [],
    changelog: [],
  };

  it("writes Markdown and JSON files", () => {
    const md = memoryExportFile(data, "markdown", "chief-of-staff");
    expect(md.filename).toBe("chief-of-staff-memory-2026-12-11.md");
    expect(md.content).toContain("- **Work hours:** 09:00-17:00");
    expect(md.content).toContain("- Primary repo is duckbot (dreaming, 2026-12-10)");
    const json = memoryExportFile(data, "json", "chief-of-staff");
    expect(JSON.parse(json.content)).toEqual(data);
  });
});

describe("small rules", () => {
  it("warns at 80% of the daily Run limit", () => {
    expect(usageWarningDue(39, { runsPerDay: 50, codingAgentMinutes: 30 })).toBe(false);
    expect(usageWarningDue(40, { runsPerDay: 50, codingAgentMinutes: 30 })).toBe(true);
  });

  it("detects silent Heartbeats and normalizes reported keys", () => {
    expect(isNothingToReport("NOTHING_TO_REPORT")).toBe(true);
    expect(isNothingToReport("  ")).toBe(true);
    expect(isNothingToReport("Inbox sorted")).toBe(false);
    expect(reportedKey("  New   Email ")).toBe("new email");
  });

  it("builds Task detail lines", () => {
    expect(taskDetailLine({ detail: "", origin: { kind: "user" }, status: "todo" })).toBe("From you");
    expect(
      taskDetailLine(
        { detail: "", origin: { kind: "routine", routineId: "r1" }, status: "todo" },
        { routine: () => "Morning brief" },
      ),
    ).toBe("From Morning brief");
    expect(taskDetailLine({ detail: "PR #42", origin: { kind: "user" }, status: "todo" })).toBe("PR #42");
  });
});

describe("routineChoices (#59)", () => {
  const at = (schedule: string, timezone = "Asia/Jakarta") => ({ schedule, timezone });
  const schedules = (list: ReturnType<typeof routineChoices>) => list.map((c) => c.schedule);

  it("adds near times on the same days only when the Bot proposes one time", () => {
    expect(schedules(routineChoices(at("30 8 * * 1-5")))).toEqual(["30 8 * * 1-5", "30 7 * * 1-5", "30 9 * * 1-5"]);
    expect(schedules(routineChoices(at("0 0 * * *")))).toEqual(["0 0 * * *", "0 1 * * *", "0 2 * * *"]);
    expect(schedules(routineChoices(at("0 23 * * *")))).toEqual(["0 23 * * *", "0 22 * * *", "0 21 * * *"]);
    expect(schedules(routineChoices(at("0 * * * *")))).toEqual(["0 * * * *"]);
    const two = [{ schedule: "0 9 * * *" }, { schedule: "0 9 * * *" }];
    expect(routineChoices(at("0 8 * * *"), two)).toEqual([at("0 8 * * *"), at("0 9 * * *")]);
  });

  it("gives the same list after the User selects one of its times", () => {
    for (const list of [routineChoices(at("0 8 * * *")), routineChoices(at("0 8 * * *"), [at("0 7 * * 1", "UTC")])]) {
      for (const selected of list) expect(routineChoices(selected, list)).toEqual(list);
    }
  });
});
