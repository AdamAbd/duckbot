import * as schema from "@duckbot/db/user-hub";
import { ACCOUNT_DELETION_DAYS, COMPOSIO_KEY_NAME, INSTABOX_KEY_SECRET } from "@duckbot/domain";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { codedError } from "../hub/errors";
import { errorFields, logEvent } from "../observability/log";
import { ACCOUNT_REMOVE_STEPS, isRemove, type AccountRemoval, type AccountRemoveStep } from "./account-removal";

/**
 * `Delete account` (M42): stop the account at once. It deletes no data: the User can keep the account until the final
 * date (docs/architecture/cloudflare.md, "Account Deletion"; keep both lists in the same order). At that date, the
 * alarm starts the removal (`AccountRemoval`).
 *
 * The `UserHub` runs it, as it runs `BotDeletions`: the next step is stored before it runs, and an alarm is set before
 * each step. The account is stopped from the first write, before the first step. Every step is safe to repeat.
 */
export const ACCOUNT_STOP_STEPS = [
  /** D1, one transaction: the account is stopped, and all sessions, agent access, and Pairings end. */
  "access",
  /** `UserHub`: push registrations, calls to MCP servers, and a data download in work. A ready file stays. */
  "hub",
  /** Groups and Channels: their queues and sockets. Before the Bots, or they post that a Bot is paused. */
  "surfaces",
  /** Bots: no new Run, and each active or waiting Run stops. */
  "bots",
  /** `DesktopRelay`: each Desktop. After the Bots, so that a Desktop still gets the stop of its Run. */
  "desktops",
  /** One email with the final date. */
  "email",
  /** Each Group, Channel, and Bot confirms the stop. One that did not answer before did not hold the other steps. */
  "confirm",
] as const;
export type AccountStopStep = (typeof ACCOUNT_STOP_STEPS)[number];
/** After the last step. The row stays, because the account is still stopped, and its alarm waits for the final date. */
const STOPPED = "stopped";

/**
 * `Keep account`: the reverse of the stop, with the same rules. The first step opens the account. Until then, each Bot
 * is stopped, so nothing starts before the User has access again. After the last step, the row goes away.
 */
export const ACCOUNT_KEEP_STEPS = [
  /** D1: the account is open. Sessions, agent access, and Pairings that ended do not come back. */
  "keep-access",
  /** Bots: each one works again, and its Routines, Heartbeat, and Dreaming continue from now. */
  "keep-bots",
  /** The Tasks whose Lease expired meanwhile. After all Bots, because the posts can start a Run in another Bot. */
  "keep-tasks",
] as const;
type AccountKeepStep = (typeof ACCOUNT_KEEP_STEPS)[number];
const [OPEN_ACCESS] = ACCOUNT_KEEP_STEPS;
/** The removal of the data won (`decide`). */
const [REMOVING] = ACCOUNT_REMOVE_STEPS;
/** The final date is here, also when the stop is not complete: the removal stops everything again. Never stored. */
const DUE = "due";

const isKeep = (step: string): step is AccountKeepStep => (ACCOUNT_KEEP_STEPS as readonly string[]).includes(step);
/** Null: this was the last step. */
const stepAfter = (step: string): string | null => {
  const list: readonly string[] = [ACCOUNT_KEEP_STEPS, ACCOUNT_REMOVE_STEPS, ACCOUNT_STOP_STEPS].find((steps) =>
    (steps as readonly string[]).includes(step),
  )!;
  return list[list.indexOf(step) + 1] ?? null;
};

const DAY_MS = 86_400_000;
/** The alarm that continues the work when the Durable Object stops during a step. */
const WATCHDOG_MS = 120_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 3_600_000;
/** The User already works again, so a Bot that did not answer must not wait for one hour. */
const KEEP_RETRY_MAX_MS = 300_000;
/** More than one day, because the email service can have a limit for each day. */
const EMAIL_ATTEMPTS = 40;
/** The User waits this long at most. The alarm does the rest. */
const REQUEST_LIMIT_MS = 15_000;

/** The work continues with the alarm, so the User must not read that nothing changed. */
const STOP_IS_LATE = "The deletion started, but it needs more time. Duck Bot will log you out soon.";
const KEEP_IS_LATE = "Your account stays, but this needs more time. Try again in a moment.";

export interface AccountDates {
  startedAt: number;
  /** The final date. */
  deleteAt: number;
}

const datesOf = ({ startedAt, deleteAt }: AccountDates): AccountDates => ({ startedAt, deleteAt });

export interface AccountDeletionPorts {
  shortTestWindow?: boolean;
  db: DrizzleSqliteDODatabase<typeof schema>;
  userId: string;
  endAccess(dates: AccountDates): Promise<void>;
  stopHub(): Promise<void>;
  /** `confirm`: throws if one of them did not confirm the stop. */
  stopSurfaces(confirm: boolean): Promise<void>;
  /** `startedAt` names this stop: a Bot ignores a late call of a stop that the User ended. */
  stopBots(confirm: boolean, startedAt: number): Promise<void>;
  revokeDesktops(): Promise<void>;
  sendEmail(dates: AccountDates): Promise<void>;
  /** See `AccountAccess.open`. */
  openAccess(now?: number): Promise<boolean>;
  /** Throws if a Bot did not answer. The others work again. */
  continueBots(startedAt: number): Promise<void>;
  continueTasks(): Promise<void>;
  removal: Pick<AccountRemoval, "check" | "run">;
  /** One alarm that calls `resume()`. Returns its id. */
  schedule(delayMs: number): Promise<string>;
  cancel(scheduleId: string): Promise<unknown>;
  now(): number;
}

export class AccountDeletion {
  /** The attempt of this instance. A second request joins it. */
  private running: Promise<void> | null = null;

  constructor(private readonly p: AccountDeletionPorts) {}

  /** True from the first write until `Keep account` opened the access. */
  get stopped(): boolean {
    const step = this.row()?.step;
    return step !== undefined && (!isKeep(step) || step === OPEN_ACCESS);
  }

  /** The removal of the data started. It never goes back. */
  get removing(): boolean {
    return isRemove(this.row()?.step ?? "");
  }

  /**
   * No use of a Secret. Two exceptions: the stop of a Run on a Computer needs the key of the Computer, until each Bot
   * confirmed its stop and again in the removal. And the removal ends the accounts at Composio with its key.
   */
  allowsSecret(name: string): boolean {
    if (!this.stopped) return true;
    const { step } = this.row()!;
    if (name === COMPOSIO_KEY_NAME) return step === "remove-apps";
    return step !== STOPPED && !isKeep(step) && name.startsWith(INSTABOX_KEY_SECRET);
  }

  /** Start, or continue now. Throws if the account still gives access: then the User must not see a success. */
  async start(): Promise<AccountDates> {
    const before = this.row();
    if (!before || isKeep(before.step)) {
      // The User deletes again while a Bot still waits for `keep-bots`: a newer stop replaces that work.
      const startedAt = Math.max(this.p.now(), (before?.startedAt ?? 0) + 1);
      this.p.db.delete(schema.accountDeletion).run();
      this.p.db
        .insert(schema.accountDeletion)
        .values({
          id: "account",
          step: ACCOUNT_STOP_STEPS[0],
          startedAt,
          deleteAt: startedAt + (this.p.shortTestWindow ? 3000 : ACCOUNT_DELETION_DAYS * DAY_MS),
          scheduleId: before?.scheduleId ?? null,
        })
        .run();
      logEvent("info", "account.deletion_started", { userId: this.p.userId });
    }
    const dates = datesOf(this.row()!);
    await this.runForRequest();
    if (this.row()?.step === ACCOUNT_STOP_STEPS[0]) throw codedError("conflict", STOP_IS_LATE);
    return dates;
  }

  /**
   * The one decision between `Keep account` and the removal of the data. The first of them wins, and the other
   * gets `false`. No `await` is between the read and the write, and only the `UserHub` of this User decides, so a click
   * and the start of the removal cannot both win. A decision stays: the winner can call it again.
   */
  decide(choice: "keep" | "remove"): boolean {
    const row = this.row();
    if (!row) return false;
    if (isKeep(row.step)) return choice === "keep";
    if (isRemove(row.step)) return choice === "remove";
    if (this.p.now() >= row.deleteAt !== (choice === "remove")) return false;
    // A step of the stop can still run. It sees the new step at its end, and does not continue the stop.
    this.update({ step: choice === "keep" ? OPEN_ACCESS : REMOVING, attempts: 0 });
    return true;
  }

  /**
   * `Keep account`. False: the final date is here. Throws if the User has no access yet, and the alarm continues.
   * Safe to repeat, also when the account is open.
   */
  async keep(): Promise<boolean> {
    // No row: the account is open. Also repairs dates that a late write left in D1, but never after the final date.
    if (!this.row()) return this.p.openAccess(this.p.now());
    if (!this.decide("keep")) return false;
    await this.runForRequest();
    if (this.row()?.step === OPEN_ACCESS) throw codedError("conflict", KEEP_IS_LATE);
    return true;
  }

  private async runForRequest(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, REQUEST_LIMIT_MS);
    });
    await Promise.race([this.run(), limit]);
    clearTimeout(timer);
  }

  /** The alarm. */
  async resume(): Promise<void> {
    if (!this.nextStep()) return this.waitForFinalDate();
    // The running attempt used up this alarm: set the next one, in case the attempt never ends.
    if (this.running) await this.arm(WATCHDOG_MS);
    else await this.run();
  }

  /** On start: a crash between the first write and the first alarm leaves a row without an alarm. */
  async recover(): Promise<void> {
    const next = this.nextStep();
    if (this.running) return;
    if (!next) {
      // An account that stopped before the removal existed has no alarm.
      if (this.row()?.scheduleId === null) await this.waitForFinalDate();
      return;
    }
    // The User waits for `Keep account`, so it does not wait for the alarm of the instance before.
    if (isKeep(next.step)) await this.arm(0);
    else if (next.row.scheduleId === null) await this.arm(RETRY_BASE_MS);
  }

  /**
   * The Worker calls it each hour for an account whose final date in D1 is here: an alarm can get lost. The work itself
   * runs in an alarm, because each part of the removal needs its own call.
   */
  async wake(): Promise<void> {
    const row = this.row();
    // Only `Keep account` works after the final date without a removal.
    if (row && isKeep(row.step)) return;
    if (row && this.p.now() >= row.deleteAt) return this.running ? undefined : this.arm(0);
    logEvent("error", "account.removal_dates_differ", { userId: this.p.userId });
  }

  /** One alarm at the final date, if the account is stopped. The clock of the alarm can be one second early. */
  private async waitForFinalDate(): Promise<void> {
    const row = this.row();
    if (row?.step === STOPPED) await this.arm(Math.max(0, row.deleteAt - this.p.now()) + 1000);
  }

  /** Null: no work now, because the account is open, or stopped until the final date. */
  private nextStep() {
    const row = this.row();
    if (!row) return null;
    // `access` writes the final date to D1, so it always comes first.
    const due = !isKeep(row.step) && !isRemove(row.step) && row.step !== ACCOUNT_STOP_STEPS[0];
    if (due && this.p.now() >= row.deleteAt) return { row, step: DUE } as const;
    if (row.step === STOPPED) return null;
    return { row, step: row.step as AccountStopStep | AccountKeepStep | AccountRemoveStep };
  }

  private row() {
    return this.p.db.select().from(schema.accountDeletion).get();
  }

  private update(set: Partial<typeof schema.accountDeletion.$inferInsert>): void {
    this.p.db.update(schema.accountDeletion).set(set).run();
  }

  /** Exactly one alarm: the new one replaces the old one. */
  private async arm(delayMs: number): Promise<void> {
    const previous = this.row()?.scheduleId;
    this.update({ scheduleId: await this.p.schedule(delayMs) });
    if (previous) await this.p.cancel(previous);
  }

  private run(): Promise<void> {
    this.running ??= this.attempt().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async attempt(): Promise<void> {
    const { userId } = this.p;
    for (;;) {
      const now = this.nextStep();
      if (!now) return;
      const { row, step } = now;
      if (isRemove(step)) return this.removePart(row, step);
      /** `Keep account`, or a new deletion, came during an `await`. Its first step is next. */
      const replaced = () => this.row()?.step !== row.step || this.row()?.startedAt !== row.startedAt;
      await this.arm(WATCHDOG_MS);
      if (replaced()) continue;
      try {
        await this.steps[step](row);
        if (replaced()) continue;
      } catch (error) {
        logEvent("warn", isKeep(step) ? "account.keep_step_failed" : "account.stop_step_failed", {
          userId,
          step,
          ...errorFields(error),
        });
        if (replaced()) continue;
        if (step !== "email" || row.attempts + 1 < EMAIL_ATTEMPTS) {
          this.update({ attempts: row.attempts + 1 });
          await this.arm(Math.min(RETRY_BASE_MS * 2 ** row.attempts, isKeep(step) ? KEEP_RETRY_MAX_MS : RETRY_MAX_MS));
          if (replaced()) continue;
          return;
        }
        // `Keep your account?` still shows the date.
        logEvent("error", "account.deletion_email_lost", { userId });
      }
      const next = stepAfter(step);
      this.update({ step: next ?? STOPPED, attempts: 0 });
      if (next) continue;
      if (isKeep(step)) {
        const alarm = this.row()?.scheduleId;
        this.p.db.delete(schema.accountDeletion).run();
        if (alarm) await this.p.cancel(alarm);
      } else await this.waitForFinalDate();
      logEvent("info", isKeep(step) ? "account.kept" : "account.stopped", { userId });
      // Not the end of the work: another decision can come during the last `await`.
    }
  }

  /** One part of the removal. The next part gets a new alarm, and so the full limits of a new call. */
  private async removePart(row: typeof schema.accountDeletion.$inferSelect, step: AccountRemoveStep): Promise<void> {
    const { userId } = this.p;
    await this.arm(WATCHDOG_MS);
    let complete: boolean;
    try {
      complete = await this.p.removal.run(step, datesOf(row), row.attempts);
    } catch (error) {
      logEvent("warn", "account.remove_step_failed", { userId, step, ...errorFields(error) });
      this.update({ attempts: row.attempts + 1 });
      return this.arm(Math.min(RETRY_BASE_MS * 2 ** row.attempts, RETRY_MAX_MS));
    }
    const next = complete ? stepAfter(step) : step;
    if (complete) logEvent("info", "account.remove_step_done", { userId, step });
    // The last step deleted this database and its alarm. Write nothing here again.
    if (next === null) return;
    this.update({ step: next, attempts: 0 });
    await this.arm(0);
  }

  private readonly steps: Record<
    AccountStopStep | AccountKeepStep | typeof DUE,
    (row: typeof schema.accountDeletion.$inferSelect) => Promise<void>
  > = {
    access: (row) => this.p.endAccess(datesOf(row)),
    hub: () => this.p.stopHub(),
    surfaces: () => this.p.stopSurfaces(false),
    bots: (row) => this.p.stopBots(false, row.startedAt),
    desktops: () => this.p.revokeDesktops(),
    email: async (row) => {
      // A restart came after the send started, and nobody knows its result. No email is better than two.
      if (row.emailedAt !== null) return;
      this.update({ emailedAt: this.p.now() });
      try {
        await this.p.sendEmail(datesOf(row));
      } catch (error) {
        this.update({ emailedAt: null });
        // The email can wait for hours. A Bot that missed its stop must not wait with it.
        await this.p.stopSurfaces(false);
        await this.p.stopBots(false, row.startedAt);
        throw error;
      }
    },
    confirm: async (row) => {
      await this.p.stopSurfaces(true);
      await this.p.stopBots(true, row.startedAt);
    },
    [DUE]: async (row) => {
      await this.p.removal.check(datesOf(row));
      if (!this.decide("remove")) throw new Error("The final date is not here");
      logEvent("info", "account.removal_started", { userId: this.p.userId });
    },
    "keep-access": async () => {
      await this.p.openAccess();
    },
    "keep-bots": (row) => this.p.continueBots(row.startedAt),
    "keep-tasks": () => this.p.continueTasks(),
  };
}

/**
 * What only the Worker can do for the `UserHub`: it owns the sessions, the access of Coding Agents, and the email
 * sender of the operator. The Worker registers it at module load.
 */
export interface AccountAccess {
  /**
   * One transaction: saves the dates, and ends each session, each agent access, and each Pairing. Safe to repeat.
   */
  end(userId: string, dates: AccountDates): Promise<void>;
  /** Sends the final date. Without an email sender on this server, it does nothing. Throws if no email went out. */
  sendDate(userId: string, dates: AccountDates): Promise<void>;
  /**
   * `Keep account`: removes the dates. With `now`, only if the final date is later. Returns true if
   * the account is open after it. Safe to repeat.
   */
  open(userId: string, now?: number): Promise<boolean>;
}

let access: AccountAccess | null = null;

export function registerAccountAccess(next: AccountAccess): void {
  access = next;
}

export function accountAccess(): AccountAccess {
  if (!access) throw new Error("No account access is registered");
  return access;
}
