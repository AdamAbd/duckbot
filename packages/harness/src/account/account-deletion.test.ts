import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateDurableObject } from "@duckbot/db";
import * as hubSchema from "@duckbot/db/user-hub";
import { botAgentName, SESSION_ENDED_CLOSE_CODE } from "@duckbot/domain";
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { echoModel } from "../turn/echo-model";
import type { TurnModel } from "../turn/run-turn";
import { ACCOUNT_REMOVE_STEPS } from "./account-removal";
import { ACCOUNT_STOP_STEPS, AccountDeletion, registerAccountAccess, type AccountDates } from "./account-deletion";

const DAY = 86_400_000;

beforeEach(() => {
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The steps with fake stores. `boot` is a new instance with the same database, as after a restart. */
describe("the steps of the stop", () => {
  function setup() {
    const storage = fakeDoStorage();
    migrateDurableObject(storage as never, hubSchema.migrations);
    const db = drizzle(storage as never, { schema: hubSchema }) as DrizzleSqliteDODatabase<typeof hubSchema>;
    const t = {
      db,
      calls: [] as string[],
      dates: [] as AccountDates[],
      alarms: new Map<string, number>(),
      /** The step that fails, and how often. */
      fail: { step: "", times: 0 },
      parts: [] as Array<{ step: string; dates: AccountDates; attempts: number }>,
      /** Parts that a step of the removal needs before its last one. */
      pages: {} as Record<string, number>,
      now: 1_000_000,
      boot,
      /** Runs in the middle of a step. */
      during: { step: "", work: async () => {} },
      row: () => db.select().from(hubSchema.accountDeletion).get(),
      /** The time of each alarm comes. */
      fire: async (deletion: AccountDeletion) => {
        t.alarms.clear();
        await deletion.resume();
      },
    };
    const call = async (step: string) => {
      t.calls.push(step);
      if (t.during.step === step) {
        t.during.step = "";
        await t.during.work();
      }
      if (t.fail.step === step && t.fail.times > 0) {
        t.fail.times -= 1;
        throw new Error("injected failure");
      }
    };
    function boot() {
      return new AccountDeletion({
        db,
        userId: "user_1",
        endAccess: async (dates) => {
          t.dates.push(dates);
          await call("access");
        },
        stopHub: () => call("hub"),
        stopSurfaces: (confirm) => call(confirm ? "confirm surfaces" : "surfaces"),
        stopBots: (confirm) => call(confirm ? "confirm bots" : "bots"),
        revokeDesktops: () => call("desktops"),
        sendEmail: () => call("email"),
        openAccess: async (before) => {
          await call(before === undefined ? "open" : "open again");
          return true;
        },
        continueBots: () => call("continue bots"),
        continueTasks: () => call("continue tasks"),
        removal: {
          check: () => call("check"),
          run: async (step, dates, attempts) => {
            t.parts.push({ step, dates, attempts });
            await call(step);
            if (step === "remove-hub") {
              t.db.delete(hubSchema.accountDeletion).run();
              t.alarms.clear();
            }
            const left = t.pages[step] ?? 0;
            t.pages[step] = left - 1;
            return left <= 0;
          },
        },
        schedule: async (delay) => {
          const id = crypto.randomUUID();
          t.alarms.set(id, delay);
          return id;
        },
        cancel: async (id) => t.alarms.delete(id),
        now: () => t.now,
      });
    }
    return t;
  }
  /** The one alarm of a stopped account: the final date, and one second for the clock of the alarm. */
  const FINAL_DATE = [7 * DAY + 1000];
  const ALL = ["access", "hub", "surfaces", "bots", "desktops", "email", "confirm surfaces", "confirm bots"];

  it("runs each step one time, with one final date after 7 days", async () => {
    const t = setup();
    const deletion = t.boot();
    expect(deletion.stopped).toBe(false);
    const dates = await deletion.start();
    expect(dates).toEqual({ startedAt: t.now, deleteAt: t.now + 7 * DAY });
    expect(t.calls).toEqual(ALL);
    expect([...t.alarms.values()]).toEqual(FINAL_DATE);
    // A second request, and a restart, keep the first date and do no work again.
    t.now += DAY;
    expect(await t.boot().start()).toEqual(dates);
    expect(t.calls).toEqual(ALL);
    expect(t.boot().stopped).toBe(true);
  });

  it.each(["hub", "surfaces", "bots", "desktops", "email", "confirm surfaces", "confirm bots"])(
    "continues from `%s` after a failure there, and the account stays stopped",
    async (step) => {
      const t = setup();
      t.fail = { step, times: 2 };
      const deletion = t.boot();
      // The access is gone, so the User sees the success. The alarm does the rest.
      await deletion.start();
      expect(deletion.stopped).toBe(true);
      expect(t.alarms.size).toBe(1);
      await t.fire(t.boot());
      expect(t.alarms.size).toBe(1);
      await t.fire(t.boot());
      expect([...t.alarms.values()]).toEqual(FINAL_DATE);
      expect(t.row()?.step).toBe("stopped");
      const before = step.startsWith("confirm") ? ALL.slice(0, 6) : ALL.slice(0, ALL.indexOf(step));
      // A failed email also stops these again.
      const again = step === "email" ? ["surfaces", "bots"] : [];
      for (const done of before.filter((c) => !again.includes(c)))
        expect(t.calls.filter((c) => c === done)).toHaveLength(1);
      expect(t.calls.at(-1)).toBe("confirm bots");
    },
  );

  it("tells no success while a session can still have access, but the account is already stopped", async () => {
    const t = setup();
    t.fail = { step: "access", times: 1 };
    const deletion = t.boot();
    await expect(deletion.start()).rejects.toThrow("The deletion started, but it needs more time.");
    expect(deletion.stopped).toBe(true);
    expect(deletion.allowsSecret("OPENAI_API_KEY")).toBe(false);
    expect(t.calls).toEqual(["access"]);
    await t.fire(t.boot());
    expect(t.calls).toEqual(["access", ...ALL]);
    // Both attempts write the same dates.
    expect(new Set(t.dates.map((d) => d.deleteAt)).size).toBe(1);
  });

  it("continues after a crash in a step, and before the first alarm", async () => {
    const t = setup();
    const add = (values: Partial<typeof hubSchema.accountDeletion.$inferInsert>) =>
      t.db
        .insert(hubSchema.accountDeletion)
        .values({ id: "account", step: "access", startedAt: t.now, deleteAt: t.now + 7 * DAY, ...values })
        .run();
    add({});
    await t.boot().recover();
    expect(t.alarms.size).toBe(1);
    // A second start finds the alarm.
    await t.boot().recover();
    expect(t.alarms.size).toBe(1);
    await t.fire(t.boot());
    expect(t.calls).toEqual(ALL);
    await t.boot().recover();
    expect([...t.alarms.values()]).toEqual(FINAL_DATE);
  });

  it("sends no second email when a restart hides the result of the first", async () => {
    const t = setup();
    t.db
      .insert(hubSchema.accountDeletion)
      .values({ id: "account", step: "email", startedAt: t.now, deleteAt: t.now + 7 * DAY, emailedAt: 1 })
      .run();
    await t.boot().resume();
    expect(t.calls).toEqual(["confirm surfaces", "confirm bots"]);
  });

  it("gives up the email after many failures, and the account stays stopped", async () => {
    const t = setup();
    t.fail = { step: "email", times: 1000 };
    const deletion = t.boot();
    await deletion.start();
    for (let i = 0; i < 100 && t.row()?.step !== "stopped"; i += 1) {
      expect(Math.max(...t.alarms.values())).toBeLessThanOrEqual(3_600_000);
      await t.fire(deletion);
    }
    expect(t.calls.filter((c) => c === "email")).toHaveLength(40);
    expect(t.row()?.step).toBe("stopped");
  });

  it("stops a Bot that missed its stop also while the email service fails", async () => {
    const t = setup();
    t.fail = { step: "email", times: 2 };
    const deletion = t.boot();
    await deletion.start();
    expect(t.calls.slice(-3)).toEqual(["email", "surfaces", "bots"]);
    await t.fire(deletion);
    expect(t.calls.slice(-3)).toEqual(["email", "surfaces", "bots"]);
    await t.fire(deletion);
    expect(t.row()?.step).toBe("stopped");
  });

  it("answers after 15 seconds when a later step hangs", async () => {
    vi.useFakeTimers();
    const t = setup();
    const deletion = t.boot();
    vi.spyOn(deletion["p" as never] as { stopBots(): Promise<void> }, "stopBots").mockReturnValue(
      new Promise(() => undefined),
    );
    const answer = deletion.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await answer).toEqual({ startedAt: t.now, deleteAt: t.now + 7 * DAY });
    // The watchdog continues it after a restart.
    expect(t.alarms.size).toBe(1);
    expect(t.row()?.step).toBe("bots");
  });

  it("gives no Secret, but the key of a Computer until each Bot confirmed its stop", async () => {
    const t = setup();
    const deletion = t.boot();
    expect(deletion.allowsSecret("OPENAI_API_KEY")).toBe(true);
    t.fail = { step: "confirm bots", times: 1 };
    await deletion.start();
    expect(deletion.allowsSecret("OPENAI_API_KEY")).toBe(false);
    expect(deletion.allowsSecret("INSTABOX_API_KEY")).toBe(true);
    await t.fire(deletion);
    expect(deletion.allowsSecret("INSTABOX_API_KEY")).toBe(false);
  });

  it("has a port for each step", () => expect(ACCOUNT_STOP_STEPS).toHaveLength(7));

  describe("Keep account", () => {
    const KEEP = ["open", "continue bots", "continue tasks"];

    it("opens the access before a Bot works again, and leaves no state and no alarm", async () => {
      const t = setup();
      await t.boot().start();
      t.calls.length = 0;
      const deletion = t.boot();
      t.during = {
        step: "continue bots",
        work: async () => {
          expect(deletion.stopped).toBe(false);
          expect(deletion.allowsSecret("OPENAI_API_KEY")).toBe(true);
        },
      };
      expect(await deletion.keep()).toBe(true);
      expect(t.calls).toEqual(KEEP);
      expect(t.row()).toBeUndefined();
      expect(t.alarms.size).toBe(0);
      // A second click only looks at the dates in D1.
      expect(await deletion.keep()).toBe(true);
      expect(t.calls).toEqual([...KEEP, "open again"]);
    });

    it("tells no success while the User has no access, and the account stays stopped until then", async () => {
      const t = setup();
      const deletion = t.boot();
      await deletion.start();
      t.fail = { step: "open", times: 1 };
      await expect(deletion.keep()).rejects.toThrow("[conflict] Your account stays");
      expect(deletion.stopped).toBe(true);
      expect(deletion.allowsSecret("OPENAI_API_KEY")).toBe(false);
      // The decision stays also when the final date passes meanwhile.
      t.now += 8 * DAY;
      await t.fire(t.boot());
      expect(t.row()).toBeUndefined();
      expect(t.calls.slice(-3)).toEqual(KEEP);
    });

    it.each(["continue bots", "continue tasks"])("continues from `%s` until each Bot confirmed it", async (step) => {
      const t = setup();
      const deletion = t.boot();
      await deletion.start();
      t.fail = { step, times: 12 };
      expect(await deletion.keep()).toBe(true);
      expect(deletion.stopped).toBe(false);
      for (let i = 0; i < 12; i += 1) {
        expect([...t.alarms.values()]).toHaveLength(1);
        expect([...t.alarms.values()][0]).toBeLessThanOrEqual(300_000);
        await t.fire(t.boot());
      }
      expect(t.row()).toBeUndefined();
      expect(t.alarms.size).toBe(0);
      expect(t.calls.filter((c) => c === "open")).toHaveLength(1);
    });

    it("continues at once after a restart", async () => {
      const t = setup();
      t.db
        .insert(hubSchema.accountDeletion)
        .values({ id: "account", step: "keep-bots", startedAt: 1, deleteAt: 2, scheduleId: "old" })
        .run();
      await t.boot().recover();
      expect([...t.alarms.values()]).toEqual([0]);
      await t.fire(t.boot());
      expect(t.calls).toEqual(["continue bots", "continue tasks"]);
      expect(t.row()).toBeUndefined();
    });

    it.each(ALL)("a click during `%s` ends the stop: no later step stops the account again", async (step) => {
      const t = setup();
      const deletion = t.boot();
      let kept: Promise<boolean> | undefined;
      t.during = {
        step,
        work: async () => {
          kept = deletion.keep();
          await Promise.resolve();
          // The reverse waits for the end of this step.
          expect(t.calls).not.toContain("open");
        },
      };
      await deletion.start();
      expect(await kept).toBe(true);
      const last = step === "confirm surfaces" ? "confirm bots" : step;
      expect(t.calls).toEqual([...ALL.slice(0, ALL.indexOf(last) + 1), ...KEEP]);
      expect(t.row()).toBeUndefined();
      expect(t.alarms.size).toBe(0);
    });

    it.each(ALL.slice(1))("a click while `%s` waits for its next attempt ends the stop", async (step) => {
      const t = setup();
      t.fail = { step, times: 100 };
      const deletion = t.boot();
      await deletion.start();
      const before = t.calls.length;
      expect(await deletion.keep()).toBe(true);
      expect(t.calls.slice(before)).toEqual(KEEP);
      expect(t.alarms.size).toBe(0);
    });

    it("a click between the failure of a step and its next alarm is not lost", async () => {
      for (const times of [0, 1]) {
        const t = setup();
        t.fail = { step: "confirm bots", times };
        const deletion = t.boot();
        const ports = deletion["p" as never] as { schedule(ms: number): Promise<string>; cancel(id: string): unknown };
        let kept: Promise<boolean> | undefined;
        // The last `await` of the attempt: the alarm for the retry, or the end of the last alarm.
        const click = () => {
          if (!kept && t.calls.at(-1) === "confirm bots") kept = deletion.keep();
        };
        const schedule = ports.schedule.bind(ports);
        const cancel = ports.cancel.bind(ports);
        if (times === 1)
          ports.schedule = async (ms) => {
            click();
            return schedule(ms);
          };
        else
          ports.cancel = async (id) => {
            click();
            return cancel(id);
          };
        await deletion.start();
        expect(await kept).toBe(true);
        expect(t.row()).toBeUndefined();
        expect(t.calls.slice(-3)).toEqual(KEEP);
      }
    });

    it("stops at the final date, on the clock of the server", async () => {
      const t = setup();
      const { deleteAt } = await t.boot().start();
      t.now = deleteAt;
      expect(await t.boot().keep()).toBe(false);
      expect(t.calls).toEqual(ALL);
      expect(t.row()?.step).toBe("stopped");
      t.now = deleteAt - 1;
      expect(await t.boot().keep()).toBe(true);
    });

    it("gives the account to one winner: the click or the removal", async () => {
      const t = setup();
      const deletion = t.boot();
      expect(deletion.decide("remove")).toBe(false);
      const { deleteAt } = await deletion.start();
      expect(deletion.decide("remove")).toBe(false);
      // The click first. Its work is not ready at the final date.
      t.now = deleteAt - 1;
      t.fail = { step: "continue bots", times: 1 };
      expect(await deletion.keep()).toBe(true);
      t.now = deleteAt;
      expect(deletion.decide("remove")).toBe(false);
      expect(deletion.decide("keep")).toBe(true);

      // The removal first. Also a clock that goes back does not give the account to the click.
      const other = setup();
      const second = other.boot();
      other.now = (await second.start()).deleteAt;
      expect(second.decide("remove")).toBe(true);
      other.now -= DAY;
      expect(await second.keep()).toBe(false);
      expect(second.decide("remove")).toBe(true);
      expect(second.stopped).toBe(true);
      // The removal stops all work again, and a computer needs its key for that.
      expect(second.allowsSecret("INSTABOX_API_KEY")).toBe(true);
      expect(second.allowsSecret("OPENAI_API_KEY")).toBe(false);
    });

    it("a new deletion stops the account also while a Bot still waits to continue", async () => {
      const t = setup();
      const deletion = t.boot();
      const first = await deletion.start();
      t.fail = { step: "continue bots", times: 1 };
      await deletion.keep();
      t.calls.length = 0;
      const second = await deletion.start();
      expect(second.startedAt).toBeGreaterThan(first.startedAt);
      expect(t.calls).toEqual(ALL);
      expect(deletion.stopped).toBe(true);
      expect([...t.alarms.values()]).toEqual([second.deleteAt - t.now + 1000]);
    });
  });

  describe("the removal after the final date", () => {
    const REMOVE: string[] = [...ACCOUNT_REMOVE_STEPS];
    /** A stopped account at its final date. */
    async function due() {
      const t = setup();
      const dates = await t.boot().start();
      t.calls.length = 0;
      t.now = dates.deleteAt;
      return { t, dates };
    }
    /** Fires alarms, with a new instance for each, until none is left. */
    async function finish(t: ReturnType<typeof setup>) {
      for (let i = 0; i < 200 && t.alarms.size > 0; i += 1) await t.fire(t.boot());
      expect(t.alarms.size).toBe(0);
    }

    it("deletes nothing before 7 days, also when the alarm is early", async () => {
      const t = setup();
      const { deleteAt } = await t.boot().start();
      t.calls.length = 0;
      t.now = deleteAt - 1;
      await t.fire(t.boot());
      expect(t.calls).toEqual([]);
      expect(t.row()?.step).toBe("stopped");
      expect([...t.alarms.values()]).toEqual([1001]);
      t.now = deleteAt;
      await t.fire(t.boot());
      expect(t.calls).toEqual(["check", "removing"]);
    });

    it("runs each step in its own alarm, with a restart between each two, and leaves no alarm", async () => {
      const { t, dates } = await due();
      for (const step of ["check", ...REMOVE].slice(1)) {
        expect(t.alarms.size).toBe(1);
        await t.fire(t.boot());
        expect(t.calls.at(-1)).toBe(step);
      }
      expect(t.calls).toEqual(["check", ...REMOVE]);
      expect(t.parts.every((p) => p.dates.startedAt === dates.startedAt && p.dates.deleteAt === dates.deleteAt)).toBe(
        true,
      );
      expect(t.alarms.size).toBe(0);
      expect(t.row()).toBeUndefined();
    });

    it("repeats a large step in small parts", async () => {
      const { t } = await due();
      t.pages["remove-files"] = 3;
      await finish(t);
      expect(t.calls.filter((c) => c === "remove-files")).toHaveLength(4);
      expect(t.calls.at(-1)).toBe("remove-hub");
    });

    it.each(REMOVE)("continues from `%s` after failures there, and the account is never open", async (step) => {
      const { t } = await due();
      t.fail = { step, times: 14 };
      for (let i = 0; i < 100 && t.fail.times > 0; i += 1) {
        await t.fire(t.boot());
        expect(t.boot().stopped).toBe(true);
        expect(await t.boot().keep()).toBe(false);
        expect(Math.max(...t.alarms.values())).toBeLessThanOrEqual(3_600_000);
      }
      expect(t.row()?.step).toBe(step);
      await finish(t);
      expect(t.calls.filter((c) => c === step)).toHaveLength(15);
      // The steps before it do not run again.
      for (const other of REMOVE.filter((s) => s !== step)) expect(t.calls.filter((c) => c === other)).toHaveLength(1);
      expect(t.parts.filter((p) => p.step === step).map((p) => p.attempts)).toEqual([...Array(15).keys()]);
    });

    it("does not start when the dates do not agree, and tries again", async () => {
      const { t } = await due();
      t.fail = { step: "check", times: 3 };
      for (let i = 0; i < 3; i += 1) await t.fire(t.boot());
      expect(t.calls).toEqual(["check", "check", "check"]);
      expect(t.row()?.step).toBe("stopped");
      expect(t.alarms.size).toBe(1);
    });

    it.each(["hub", "bots", "email", "confirm"])("starts also when the stop still waits in `%s`", async (step) => {
      const t = setup();
      t.db
        .insert(hubSchema.accountDeletion)
        .values({ id: "account", step, startedAt: 1, deleteAt: t.now, attempts: 30, scheduleId: "x" })
        .run();
      await t.boot().resume();
      expect(t.calls).toEqual(["check", "removing"]);
    });

    it("writes the dates to D1 first when even that did not happen", async () => {
      const t = setup();
      t.fail = { step: "access", times: 1 };
      await t
        .boot()
        .start()
        .catch(() => undefined);
      t.now += 8 * DAY;
      await t.fire(t.boot());
      expect(t.calls).toEqual(["access", "access", "check", "removing"]);
    });

    it("gives an account from before the removal its alarm on start, and by the cron", async () => {
      const t = setup();
      t.db
        .insert(hubSchema.accountDeletion)
        .values({ id: "account", step: "stopped", startedAt: t.now, deleteAt: t.now + DAY })
        .run();
      await t.boot().recover();
      expect([...t.alarms.values()]).toEqual([DAY + 1000]);
      await t.boot().recover();
      expect(t.alarms.size).toBe(1);
      // The alarm is lost, but its ID is still in the row.
      t.alarms.clear();
      t.now += DAY;
      await t.boot().wake();
      expect([...t.alarms.values()]).toEqual([0]);
      await finish(t);
      expect(t.calls.at(-1)).toBe("remove-hub");
    });

    it("the cron starts nothing without a deletion here, before the date, or after `Keep account`", async () => {
      const t = setup();
      await t.boot().wake();
      expect(t.alarms.size).toBe(0);
      await t.boot().start();
      t.alarms.clear();
      await t.boot().wake();
      expect(t.alarms.size).toBe(0);
      expect(vi.mocked(console.error).mock.calls.join()).toContain("account.removal_dates_differ");
      t.fail = { step: "continue bots", times: 1 };
      await t.boot().keep();
      t.alarms.clear();
      t.now += 9 * DAY;
      await t.boot().wake();
      expect(t.alarms.size).toBe(0);
    });

    it("opens only the Secrets that the removal needs", async () => {
      const { t } = await due();
      const seen: Record<string, string> = {};
      for (let i = 0; i < 20 && t.alarms.size > 0; i += 1) {
        const { step } = t.row()!;
        seen[step] = ["OPENAI_API_KEY", "COMPOSIO_API_KEY", "INSTABOX_API_KEY"]
          .filter((name) => t.boot().allowsSecret(name))
          .join();
        await t.fire(t.boot());
      }
      expect(seen["stopped"]).toBe("");
      expect(seen["remove-apps"]).toBe("COMPOSIO_API_KEY,INSTABOX_API_KEY");
      expect(seen["remove-bots"]).toBe("INSTABOX_API_KEY");
    });
  });
});

const objects = vi.hoisted(() => ({ get: (_kind: unknown, _name: string): unknown => undefined }));
vi.mock("../rpc", () => ({
  agentStub: async (kind: unknown, name: string) => objects.get(kind, name),
}));
vi.mock("agents", () => ({
  Agent: class {
    alarms = new Map<string, { id: string; callback: string; payload: unknown; when: unknown }>();
    sockets: Array<{ close(code: number): void }> = [];
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    broadcast() {}
    getConnection() {}
    getConnections() {
      return this.sockets;
    }
    keepAliveWhile<T>(work: () => Promise<T>) {
      return work();
    }
    async schedule(when: unknown, callback: string, payload: unknown) {
      const at = when instanceof Date ? when.getTime() : Date.now() + (when as number) * 1000;
      const alarm = { id: crypto.randomUUID(), callback, payload, when, at };
      this.alarms.set(alarm.id, alarm);
      return alarm;
    }
    async listSchedules() {
      return [...this.alarms.values()];
    }
    async getSchedules() {
      return [...this.alarms.values()];
    }
    async getScheduleById(id: string) {
      return this.alarms.get(id);
    }
    async cancelSchedule(id: string) {
      return this.alarms.delete(id);
    }
  },
}));
const { BotAgent } = await import("../bot/bot-agent");
const { UserHub } = await import("../hub/user-hub");
const { GroupDO } = await import("../groups/group-do");
const { ChannelDO } = await import("../channels/channel-do");
class EchoBot extends BotAgent {
  protected override async createModels(): Promise<TurnModel[]> {
    return [{ adapter: echoModel(), vendor: "openai", modelId: "echo" }];
  }
}
const CLASSES = { BotAgent: EchoBot, UserHub, GroupDO, ChannelDO };
type Kind = keyof typeof CLASSES;
type Instance<K extends Kind> = InstanceType<(typeof CLASSES)[K]>;
interface Fake {
  alarms: Map<string, { callback: string; payload: unknown; at: number }>;
  sockets: Array<{ close(code: number): void }>;
}
type Row = Record<string, unknown>;

/** Fills the columns that must have a value. */
function insert(db: DatabaseSync, table: string, values: Row) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
    name: string;
    type: string;
    notnull: number;
  }>;
  const row = columns
    .filter((c) => c.name in values || c.notnull)
    .map((c) => [c.name, values[c.name] ?? (/int/i.test(c.type) ? 1 : `"${c.name}"`)] as const);
  db.prepare(
    `INSERT INTO "${table}" (${row.map(([n]) => `"${n}"`).join(", ")}) VALUES (${row.map(() => "?").join(", ")})`,
  ).run(...row.map(([, v]) => v as string));
}
const contentOf = (db: DatabaseSync) =>
  Object.fromEntries(tableNames(db).map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));

/** One User with a Bot, a Group and a Channel, on the real Durable Objects. */
class World {
  readonly d1 = new DatabaseSync(":memory:");
  readonly order: string[] = [];
  readonly emails: AccountDates[] = [];
  private readonly storages = new Map<string, ReturnType<typeof fakeDoStorage>>();
  private readonly instances = new Map<string, unknown>();
  private readonly env = {
    BotAgent: "BotAgent",
    UserHub: "UserHub",
    GroupDO: "GroupDO",
    ChannelDO: "ChannelDO",
    ENVIRONMENT: "test",
    ECHO_MODEL: "on",
    VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY,
    DesktopRelay: {
      idFromName: (name: string) => name,
      get: () => ({ revokeAll: async () => void this.order.push("desktops"), rememberBot: async () => undefined }),
    },
    DB: {
      prepare: (query: string) => {
        const statement = (values: unknown[]) => {
          const all = () => this.d1.prepare(query).all(...(values as string[]));
          return {
            bind: (...next: unknown[]) => statement(next),
            all: async () => ({ results: all() }),
            first: async () => all()[0] ?? null,
            run: async () => ({ results: all() }),
          };
        };
        return statement([]);
      },
    },
  } as unknown as HarnessEnv;

  constructor() {
    const folder = join(import.meta.dirname, "../../../db/migrations/d1");
    for (const file of readdirSync(folder).sort())
      if (file.endsWith(".sql")) this.d1.exec(readFileSync(join(folder, file), "utf8"));
    this.d1.exec("PRAGMA foreign_keys = OFF");
    insert(this.d1, "user", { id: "user_1", email: "alex@example.com", timezone: "UTC" });
    insert(this.d1, "bots", { id: "bot_1", user_id: "user_1", slug: "chief", role: "chief-of-staff", name: "Chief" });
    insert(this.d1, "groups", { id: "grp_1", user_id: "user_1", name: "Launch" });
    insert(this.d1, "channels", { id: "chn_1", user_id: "user_1", slug: "news", name: "news" });
    objects.get = (kind, name) => this.object(kind as Kind, name);
    registerAccountAccess({
      end: async () => void this.order.push("access"),
      open: async () => {
        this.order.push("open");
        return true;
      },
      sendDate: async (_user, dates) => void this.emails.push(dates),
    });
  }
  storage(kind: Kind, name: string) {
    const key = `${kind} ${name}`;
    if (!this.storages.has(key)) this.storages.set(key, fakeDoStorage());
    return this.storages.get(key)!;
  }
  object<K extends Kind>(kind: K, name: string): Instance<K> & Fake {
    const key = `${kind} ${name}`;
    if (!this.instances.has(key)) {
      const ctx = { storage: this.storage(kind, name), waitUntil: () => undefined };
      const instance = new (CLASSES[kind] as unknown as new (ctx: unknown, env: unknown) => { onStart(): void })(
        ctx,
        this.env,
      );
      Object.assign(instance, { name });
      this.instances.set(key, instance);
      instance.onStart();
    }
    return this.instances.get(key) as Instance<K> & Fake;
  }
  /** The next call starts the object again from its storage. */
  crash(kind: Kind, name: string) {
    this.instances.delete(`${kind} ${name}`);
  }
  get hub() {
    return this.object("UserHub", "user_1");
  }
  get bot() {
    return this.object("BotAgent", BOT);
  }
  runs() {
    return this.storage("BotAgent", BOT).db.prepare("SELECT status FROM runs").all() as Array<{ status: string }>;
  }
  /** The alarms of the Bot, in the order of time. The clock goes with them. */
  async advanceTo(end: string) {
    const { bot } = this;
    for (;;) {
      const next = [...bot.alarms.entries()]
        .filter(([, a]) => a.at <= Date.parse(end))
        .sort((a, b) => a[1].at - b[1].at);
      if (!next[0]) break;
      const [id, alarm] = next[0];
      bot.alarms.delete(id);
      vi.setSystemTime(Math.max(alarm.at, Date.now()));
      await (bot as unknown as Record<string, (payload: unknown) => Promise<void>>)[alarm.callback]!(alarm.payload);
    }
    vi.setSystemTime(end);
  }
}
const BOT = botAgentName("user_1", "bot_1");
const groupRun = (runId: string, prompt = "Hello") =>
  ({ kind: "group", runId, targetId: "grp_1", threadId: "group:grp_1", systemPrompt: "", prompt, meta: {} }) as const;

describe("a stopped account", () => {
  async function stopped() {
    const w = new World();
    // Each object has its tables and one open socket.
    const closed: number[] = [];
    for (const [kind, name] of [
      ["BotAgent", BOT],
      ["GroupDO", "user_1:grp_1"],
      ["ChannelDO", "user_1:chn_1"],
    ] as const)
      w.object(kind, name).sockets = [{ close: (code) => closed.push(code) }];
    await w.hub.saveSecret({
      name: "TOOL_KEY",
      kind: "tool",
      vendor: null,
      binding: { host: "api.example.com", header: "authorization", scheme: "Bearer " },
      value: "secret-value-0001",
      backend: "built-in",
    });
    insert(w.storage("UserHub", "user_1").db, "push_subscriptions", { id: "push_1" });
    const engine = (w.bot as unknown as { proactivity(): { createRoutine(r: Row): Promise<{ id: string }> } })[
      "proactivity"
    ]();
    const routine = await engine.createRoutine({ title: "Mail", prompt: "Read my email", schedule: "0 9 * * *" });
    const before = {
      d1: contentOf(w.d1),
      bot: contentOf(w.storage("BotAgent", BOT).db),
      secrets: await w.hub.listSecrets(),
    };
    const dates = await w.hub.startAccountDeletion();
    return { w, closed, routine, before, dates };
  }

  it("ends the access first, closes each socket, and sends one email", async () => {
    const { w, closed, dates } = await stopped();
    expect(w.order).toEqual(["access", "desktops"]);
    // Two times: `stopForAccount` runs again in the last step.
    expect(new Set(closed)).toEqual(new Set([SESSION_ENDED_CLOSE_CODE]));
    expect(closed).toHaveLength(6);
    expect(w.emails).toEqual([dates]);
    expect([...w.hub.alarms.values()].filter((a) => a.callback === "continueAccountDeletion")).toEqual([
      expect.objectContaining({ at: expect.closeTo(dates.deleteAt + 1000, -4) }),
    ]);
    // Also after a restart, no socket opens.
    w.crash("BotAgent", BOT);
    const close = vi.fn();
    w.bot.onConnect({ close } as never);
    expect(close).toHaveBeenCalledWith(SESSION_ENDED_CLOSE_CODE, expect.any(String));
  });

  it("starts no Run from a Group, a Channel, a Handoff, an email, a Trigger, a Routine or a Heartbeat", async () => {
    const { w, routine } = await stopped();
    for (const restart of [false, true]) {
      if (restart) w.crash("BotAgent", BOT);
      const { bot } = w;
      for (const kind of ["group", "channel", "delegation"] as const)
        expect((await bot.startSurfaceRun({ ...groupRun(`run_${kind}`), kind })).status).toBe("paused");
      await bot.receiveTriggerEvent({ eventId: "e1", app: "gmail", event: "new", payload: {} } as never);
      const next = () =>
        [...bot.alarms.values()].filter(
          (a) => a.callback === "fireRoutine" && (a.payload as { routineId: string }).routineId === routine.id,
        );
      await bot.fireRoutine({ routineId: routine.id, scheduledFor: new Date(Date.now() - DAY).toISOString() });
      // The next time stays, and nothing waits to run late.
      expect(next().length).toBeGreaterThan(0);
      expect(await bot.missedRuns()).toEqual([]);
      await bot.runRoutineNow(routine.id).catch(() => undefined);
      await bot.heartbeat();
      await expect(bot.startCodingRun({} as never)).rejects.toThrow("[forbidden]");
      expect(w.runs()).toEqual([]);
    }
  });

  it("stops an active Run", async () => {
    const w = new World();
    await w.bot.startSurfaceRun(groupRun("run_1", "/slowstep 60"));
    expect(w.runs()).toHaveLength(1);
    await w.hub.startAccountDeletion();
    expect(w.runs().map((r) => r.status)).toEqual(["stopped"]);
  });

  it("uses no Secret and reaches no device, so no App, Model or person gets a request", async () => {
    const { w } = await stopped();
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    await expect(w.hub.resolveSecretValue("TOOL_KEY", "https://api.example.com/v1")).rejects.toThrow("[forbidden]");
    expect(await (w.hub as unknown as { devicesOn(): Promise<unknown[]> }).devicesOn()).toEqual([]);
    expect(w.storage("UserHub", "user_1").db.prepare("SELECT * FROM push_subscriptions").all()).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("deletes no data", async () => {
    const { w, before } = await stopped();
    expect(contentOf(w.d1)).toEqual(before.d1);
    expect(contentOf(w.storage("BotAgent", BOT).db)).toEqual(before.bot);
    expect(await w.hub.listSecrets()).toEqual(before.secrets);
    // The setting `Pause this Bot` of the User did not change either: the Bot is paused only from outside.
    expect((await w.bot.getSettings()).paused).toBe(true);
    w.storage("BotAgent", BOT).kv.delete("account-stopped");
    w.crash("BotAgent", BOT);
    expect((await w.bot.getSettings()).paused).toBe(false);
  });
});

describe("a kept account", () => {
  type Engine = {
    createRoutine(r: Row): Promise<{ id: string }>;
    getRoutine(id: string): { nextRunAt: string | null } | null;
    catchUp(): Promise<{ caughtUp: string[] }>;
    createTrigger(r: Row): Promise<{ id: string }>;
    p: { isAccountOn(app: string, account: string): Promise<boolean> };
  };
  type Coding = {
    hasActive(): boolean;
    stopAll(): Promise<void>;
    cancelAll(reason: string): Promise<{ stopped: number; unanswered: string[] }>;
  };
  const codingOf = (w: World) => (w.bot as unknown as { coding(): Coding }).coding();
  const engineOf = (w: World) => (w.bot as unknown as { proactivity(): Engine }).proactivity();
  const origins = (w: World) =>
    (w.storage("BotAgent", BOT).db.prepare("SELECT origin FROM runs").all() as Array<{ origin: string }>).map(
      (r) => r.origin,
    );
  /** Only the date is fake: the waits for the end of the work stay real. */
  const clock = (now: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  const next = (w: World, callback: string) =>
    [...w.bot.alarms.values()].filter((a) => a.callback === callback).map((a) => new Date(a.at).toISOString());

  it("has all its data, and each Bot and each Secret works again, also after a restart", async () => {
    const w = new World();
    await w.bot.startSurfaceRun(groupRun("run_1"));
    await w.hub.saveSecret({
      name: "TOOL_KEY",
      kind: "tool",
      vendor: null,
      binding: { host: "api.example.com", header: "authorization", scheme: "Bearer " },
      value: "secret-value-0001",
      backend: "built-in",
    });
    await vi.waitFor(() => expect(w.runs().map((r) => r.status)).toEqual(["done"]));
    // Only the next times of Heartbeat and Dreaming change.
    const botData = () => {
      const { settings, ...rest } = contentOf(w.storage("BotAgent", BOT).db);
      return { ...rest, settings: settings!.filter((row) => !String(row["key"]).startsWith("proactivity.")) };
    };
    const data = () => ({
      d1: contentOf(w.d1),
      bot: botData(),
      group: contentOf(w.storage("GroupDO", "user_1:grp_1").db),
      channel: contentOf(w.storage("ChannelDO", "user_1:chn_1").db),
    });
    w.object("GroupDO", "user_1:grp_1");
    w.object("ChannelDO", "user_1:chn_1");
    const before = data();
    await w.hub.startAccountDeletion();
    expect(await w.hub.keepAccount()).toBe(true);
    expect(w.order).toEqual(["access", "desktops", "open"]);
    expect(data()).toEqual(before);
    for (const restart of [false, true]) {
      if (restart)
        for (const [kind, name] of [
          ["BotAgent", BOT],
          ["UserHub", "user_1"],
        ] as const)
          w.crash(kind, name);
      expect((await w.bot.getSettings()).paused).toBe(false);
      expect(await w.hub.resolveSecretValue("TOOL_KEY", "https://api.example.com/v1")).toBeTruthy();
      expect((await w.bot.startSurfaceRun(groupRun(`run_after_${restart}`))).status).toBe("started");
    }
  });

  it("runs no missed Routine late, also with Catch-up, and the next one comes at its time", async () => {
    clock("2026-12-29T08:00:00Z");
    const w = new World();
    const { id } = await engineOf(w).createRoutine({
      title: "Mail",
      prompt: "Read my email",
      schedule: "0 9 * * *",
      catchUp: "run-once",
    });
    await w.hub.startAccountDeletion();
    await w.advanceTo("2027-01-02T08:59:59Z");
    // The alarm of 09:00 is late: `Keep account` comes first.
    const late = [...w.bot.alarms.values()].find((a) => a.callback === "fireRoutine")!;
    vi.setSystemTime("2027-01-02T09:00:20Z");
    expect(await w.hub.keepAccount()).toBe(true);
    expect(late.at).toBe(Date.parse("2027-01-02T09:00:00Z"));
    await w.bot.fireRoutine(late.payload as never);
    expect(next(w, "fireRoutine")).toEqual(["2027-01-03T09:00:00.000Z"]);
    expect(engineOf(w).getRoutine(id)?.nextRunAt).toBe("2027-01-03T09:00:00.000Z");
    expect(await w.bot.missedRuns()).toEqual([]);
    expect((await engineOf(w).catchUp()).caughtUp).toEqual([]);
    expect(origins(w)).toEqual([]);
    await w.advanceTo("2027-01-03T08:59:59Z");
    expect(origins(w)).not.toContain("routine");
    await w.advanceTo("2027-01-03T09:00:01Z");
    expect(origins(w).filter((o) => o === "routine")).toHaveLength(1);
    expect(next(w, "fireRoutine")).toEqual(["2027-01-04T09:00:00.000Z"]);
  });

  it("continues Heartbeat, Dreaming and Triggers from now", async () => {
    clock("2026-12-29T08:00:00Z");
    const w = new World();
    await engineOf(w).createTrigger({ app: "gmail", event: "new", title: "Mail", prompt: "Read it", account: "acc_1" });
    Object.assign(w.bot, { findAppAccounts: async () => ({ accounts: [] }) });
    const event = { eventId: "e1", source: "composio", app: "gmail", event: "new", account: "acc_1", data: {} };
    const received = vi.spyOn(Object.getPrototypeOf(engineOf(w)), "onTriggerEvent");
    await w.hub.startAccountDeletion();
    await w.bot.receiveTriggerEvent(event as never);
    expect(received).not.toHaveBeenCalled();
    await w.advanceTo("2027-01-02T12:00:00Z");
    expect(origins(w)).toEqual([]);
    await w.hub.keepAccount();
    expect(next(w, "heartbeat")).toEqual(["2027-01-02T16:00:00.000Z"]);
    expect(next(w, "dream")).toEqual(["2027-01-03T03:00:00.000Z"]);
    // The event of the stop is lost, and a new one arrives.
    await w.bot.receiveTriggerEvent({ ...event, eventId: "e2" } as never);
    expect(received).toHaveBeenCalledTimes(1);
    await w.advanceTo("2027-01-02T16:00:01Z");
    // An account without Model Slots keeps the alarm, but spends no Run.
    expect(origins(w)).toEqual([]);
    expect(next(w, "heartbeat")).toEqual(["2027-01-02T20:00:00.000Z"]);
    await w.hub.setModelSlots(
      {
        main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
        background: null,
        backup: null,
      },
      { echoModelId: "duckbot-echo" },
    );
    await w.advanceTo("2027-01-02T20:00:01Z");
    expect(origins(w)).toEqual(["heartbeat"]);
  });

  it("gives a Task with an old Lease back at once", async () => {
    clock("2026-12-29T08:00:00Z");
    const w = new World();
    const task = await w.bot.createTask({ title: "Report" }, { kind: "user" } as never);
    await w.bot.claimTask(task.id, { kind: "bot", id: "bot_1", name: "Chief" }, 3_600_000);
    const status = () =>
      (w.storage("BotAgent", BOT).db.prepare("SELECT status FROM tasks").get() as { status: string }).status;
    const claimed = status();
    await w.hub.startAccountDeletion();
    await w.advanceTo("2026-12-30T12:00:00Z");
    expect(status()).toBe(claimed);
    await w.hub.keepAccount();
    expect(status()).toBe("todo");
  });

  it("keeps a Run and its Approval closed", async () => {
    const w = new World();
    await w.bot.startSurfaceRun(groupRun("run_1", "/slowstep 60"));
    await w.hub.startAccountDeletion();
    await w.hub.keepAccount();
    w.crash("BotAgent", BOT);
    await w.bot.expireApproval({ approvalId: "none" });
    expect(w.runs().map((r) => r.status)).toEqual(["stopped"]);
  });

  it("ends a Coding Agent Run that a computer did not stop, before the Bot works again", async () => {
    const w = new World();
    await w.hub.startAccountDeletion();
    const coding = codingOf(w);
    vi.spyOn(coding, "hasActive").mockReturnValueOnce(true);
    const paused: boolean[] = [];
    const cancel = vi.spyOn(coding, "cancelAll").mockImplementation(async () => {
      paused.push((await w.bot.getSettings()).paused);
      return { stopped: 1, unanswered: [] };
    });
    await w.hub.keepAccount();
    expect(cancel).toHaveBeenCalledWith("revoked");
    expect(paused).toEqual([true]);
    expect((await w.bot.getSettings()).paused).toBe(false);
  });

  it("does not stop a new Run when a slow stop from before the click continues", async () => {
    const w = new World();
    let answer = () => {};
    vi.spyOn(codingOf(w), "stopAll").mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const startedAt = Date.now();
    const late = w.bot.stopForAccount(startedAt);
    await vi.waitFor(async () => expect((await w.bot.getSettings()).paused).toBe(true));
    await w.bot.continueForAccount(startedAt);
    await w.bot.startSurfaceRun(groupRun("run_new", "/slowstep 1"));
    answer();
    await late;
    await vi.waitFor(() => expect(w.runs().map((r) => r.status)).toEqual(["done"]), { timeout: 10_000 });
  });

  it("ignores a late call of the stop that ended, and obeys a new one", async () => {
    const w = new World();
    const { startedAt } = await w.hub.startAccountDeletion();
    await w.hub.keepAccount();
    await w.bot.stopForAccount(startedAt);
    expect((await w.bot.getSettings()).paused).toBe(false);
    const again = await w.hub.startAccountDeletion();
    expect(again.startedAt).toBeGreaterThan(startedAt);
    // A late call of the earlier `Keep account` does not open the Bot.
    await w.bot.continueForAccount(startedAt);
    expect((await w.bot.getSettings()).paused).toBe(true);
    await w.hub.keepAccount();

    // A Bot that did not get the stop before the click: the stop comes after it.
    const other = new World();
    await other.bot.continueForAccount(5);
    await other.bot.stopForAccount(5);
    expect((await other.bot.getSettings()).paused).toBe(false);
  });

  it("continues with a Bot that did not answer, and the others work at once", async () => {
    const w = new World();
    insert(w.d1, "bots", { id: "bot_2", user_id: "user_1", slug: "two", role: "custom", name: "Two" });
    await w.hub.startAccountDeletion();
    const other = w.object("BotAgent", botAgentName("user_1", "bot_2"));
    const broken = vi.spyOn(w.bot, "continueForAccount").mockRejectedValue(new Error("no answer"));
    expect(await w.hub.keepAccount()).toBe(true);
    expect((await other.getSettings()).paused).toBe(false);
    expect((await w.bot.getSettings()).paused).toBe(true);
    broken.mockRestore();
    await w.hub.continueAccountDeletion();
    expect((await w.bot.getSettings()).paused).toBe(false);
    expect([...w.hub.alarms.values()].filter((a) => a.callback === "continueAccountDeletion")).toEqual([]);
  });

  it.each([
    [6, "ready"],
    [8, "none"],
  ])(
    "a ready data download %i days after it was made is `%s`: the stop does not change its end",
    async (days, status) => {
      clock("2026-12-29T08:00:00Z");
      const w = new World();
      const made = Date.now();
      const expiresAt = made + 7 * DAY;
      expect(w.hub.alarms.size).toBe(0);
      insert(w.storage("UserHub", "user_1").db, "data_downloads", {
        id: "dl_1",
        status: "ready",
        position: "{}",
        size: 10,
        created_at: made,
        expires_at: expiresAt,
      });
      vi.setSystemTime(made + 2 * DAY);
      await w.hub.startAccountDeletion();
      vi.setSystemTime(made + days * DAY);
      expect(await w.hub.keepAccount()).toBe(true);
      const view = (w.hub as unknown as { downloads: { view(): Row } }).downloads.view();
      expect(view["status"]).toBe(status);
      if (status === "ready") expect(view["expiresAt"]).toBe(new Date(expiresAt).toISOString());
    },
  );
});
