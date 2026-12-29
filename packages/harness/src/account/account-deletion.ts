import * as schema from "@duckbot/db/user-hub";
import { ACCOUNT_DELETION_DAYS, INSTABOX_KEY_SECRET } from "@duckbot/domain";
import { isNull } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { codedError } from "../hub/errors";
import { errorFields, logEvent } from "../observability/log";

/**
 * `Delete account` (M42): stop the account at once. It deletes no data: the User can keep the account until the final
 * date (docs/architecture/cloudflare.md, "Account Deletion"; keep both lists in the same order).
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
/** After the last step. The row stays, because the account is still stopped. */
const STOPPED = "stopped";

const DAY_MS = 86_400_000;
/** The alarm that continues the work when the Durable Object stops during a step. */
const WATCHDOG_MS = 120_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 3_600_000;
/** More than one day, because the email service can have a limit for each day. */
const EMAIL_ATTEMPTS = 40;
/** The User waits this long at most. The alarm does the rest. */
const REQUEST_LIMIT_MS = 15_000;

/** The work continues with the alarm, so the User must not read that nothing changed. */
const STOP_IS_LATE = "The deletion started, but it needs more time. Duck Bot will log you out soon.";

export interface AccountDates {
  startedAt: number;
  /** The final date. */
  deleteAt: number;
}

const datesOf = ({ startedAt, deleteAt }: AccountDates): AccountDates => ({ startedAt, deleteAt });

export interface AccountDeletionPorts {
  db: DrizzleSqliteDODatabase<typeof schema>;
  userId: string;
  endAccess(dates: AccountDates): Promise<void>;
  stopHub(): Promise<void>;
  /** `confirm`: throws if one of them did not confirm the stop. */
  stopSurfaces(confirm: boolean): Promise<void>;
  stopBots(confirm: boolean): Promise<void>;
  revokeDesktops(): Promise<void>;
  sendEmail(dates: AccountDates): Promise<void>;
  /** One alarm that calls `resume()`. Returns its id. */
  schedule(delayMs: number): Promise<string>;
  cancel(scheduleId: string): Promise<unknown>;
  now(): number;
}

export class AccountDeletion {
  /** The attempt of this instance. A second request joins it. */
  private running: Promise<void> | null = null;

  constructor(private readonly p: AccountDeletionPorts) {}

  /** True from the first write until the User keeps the account. */
  get stopped(): boolean {
    return this.row() !== undefined;
  }

  /**
   * No use of a Secret. One exception, until each Bot confirmed its stop: the stop of a Run on a Computer needs the key
   * of the Computer.
   */
  allowsSecret(name: string): boolean {
    const row = this.row();
    return !row || (row.step !== STOPPED && name.startsWith(INSTABOX_KEY_SECRET));
  }

  /** Start, or continue now. Throws if the account still gives access: then the User must not see a success. */
  async start(): Promise<AccountDates> {
    if (!this.row()) {
      const startedAt = this.p.now();
      this.p.db
        .insert(schema.accountDeletion)
        .values({
          id: "account",
          step: ACCOUNT_STOP_STEPS[0],
          startedAt,
          deleteAt: startedAt + ACCOUNT_DELETION_DAYS * DAY_MS,
        })
        .run();
      logEvent("info", "account.deletion_started", { userId: this.p.userId });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, REQUEST_LIMIT_MS);
    });
    await Promise.race([this.run(), limit]);
    clearTimeout(timer);
    const row = this.row()!;
    if (row.step === ACCOUNT_STOP_STEPS[0]) throw codedError("conflict", STOP_IS_LATE);
    return datesOf(row);
  }

  /** The alarm. */
  async resume(): Promise<void> {
    const row = this.row();
    if (!row || row.step === STOPPED) return;
    // The running attempt used up this alarm: set the next one, in case the attempt never ends.
    if (this.running) await this.arm(WATCHDOG_MS);
    else await this.run();
  }

  /** On start: a crash between the first write and the first alarm leaves a row without an alarm. */
  async recover(): Promise<void> {
    const row = this.p.db.select().from(schema.accountDeletion).where(isNull(schema.accountDeletion.scheduleId)).get();
    if (row && row.step !== STOPPED && !this.running) await this.arm(RETRY_BASE_MS);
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
      const row = this.row();
      if (!row || row.step === STOPPED) return;
      const step = row.step as AccountStopStep;
      await this.arm(WATCHDOG_MS);
      try {
        await this.steps[step](row);
      } catch (error) {
        logEvent("warn", "account.stop_step_failed", { userId, step, ...errorFields(error) });
        if (step !== "email" || row.attempts + 1 < EMAIL_ATTEMPTS) {
          this.update({ attempts: row.attempts + 1 });
          await this.arm(Math.min(RETRY_BASE_MS * 2 ** row.attempts, RETRY_MAX_MS));
          return;
        }
        // The sign-in page still shows the date.
        logEvent("error", "account.deletion_email_lost", { userId });
      }
      const next = ACCOUNT_STOP_STEPS[ACCOUNT_STOP_STEPS.indexOf(step) + 1];
      this.update({ step: next ?? STOPPED, attempts: 0 });
      if (next) continue;
      const alarm = this.row()?.scheduleId;
      this.update({ scheduleId: null });
      if (alarm) await this.p.cancel(alarm);
      logEvent("info", "account.stopped", { userId });
      return;
    }
  }

  private readonly steps: Record<AccountStopStep, (row: typeof schema.accountDeletion.$inferSelect) => Promise<void>> =
    {
      access: (row) => this.p.endAccess(datesOf(row)),
      hub: () => this.p.stopHub(),
      surfaces: () => this.p.stopSurfaces(false),
      bots: () => this.p.stopBots(false),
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
          await this.p.stopBots(false);
          throw error;
        }
      },
      confirm: async () => {
        await this.p.stopSurfaces(true);
        await this.p.stopBots(true);
      },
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
}

let access: AccountAccess | null = null;

export function registerAccountAccess(next: AccountAccess): void {
  access = next;
}

export function accountAccess(): AccountAccess {
  if (!access) throw new Error("No account access is registered");
  return access;
}
