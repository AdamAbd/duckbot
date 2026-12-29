import type { BotDeletion } from "@duckbot/domain";
import type { ChannelDO } from "../channels/channel-do";
import type { HarnessEnv } from "../env";
import type { GroupDO } from "../groups/group-do";
import { errorFields, logEvent } from "../observability/log";
import { D1_PLACES, LAST_TABLES, R2_FOLDERS, RELEASE_SHARED_CLIENTS, requireUserId } from "./account-inventory";

/**
 * The end of `Delete account` (M42): after the final date, remove all data of one User for ever. `AccountDeletion` runs
 * these steps with its saved step, its alarm, and its retries. Each alarm does one small part, so a large account never
 * reaches a limit of one call. Each part is safe to repeat: it always takes what is left.
 * docs/architecture/cloudflare.md, "Account Removal", has the same list. `account-inventory.ts` has each place.
 */
export const ACCOUNT_REMOVE_STEPS = [
  /** Nothing goes away yet: compare the dates, and make sure that all work stopped. */
  "removing",
  /** Vendors: the accounts at Composio, and the sign-ins of MCP servers. As `Disconnect`. */
  "remove-apps",
  /** `GroupDO` and `ChannelDO`, with their rows. Before the Bots, so that a Bot has nothing to leave. */
  "remove-surfaces",
  /** Each Bot, with the steps of `BotDeletions`. Also Vectorize, which needs the IDs in the `BotAgent`. */
  "remove-bots",
  /** R2: each folder of the User, and the uploads of a data download. After the Bots, because they write files. */
  "remove-files",
  /** KV. Needs rows of D1 for its keys. */
  "remove-keys",
  /** D1, without the rows of the sign-in. */
  "remove-rows",
  /** Empty each `BotAgent`, `GroupDO`, `ChannelDO`, and the `DesktopRelay`. No row in D1 leads to them now. */
  "remove-objects",
  /** D1, one transaction: the sign-in and the User. From here, the email can make a new account. */
  "remove-user",
  /** The `UserHub` itself, with this state and its alarm. */
  "remove-hub",
] as const;
export type AccountRemoveStep = (typeof ACCOUNT_REMOVE_STEPS)[number];
export const isRemove = (step: string): step is AccountRemoveStep =>
  (ACCOUNT_REMOVE_STEPS as readonly string[]).includes(step);

/** A vendor or a computer that does not answer cannot hold the removal for ever. With the delays: about 2.5 hours. */
export const OUTSIDE_ATTEMPTS = 12;
/** Below the 15 minutes of one alarm. A call that never ends counts as a failure. */
const STEP_LIMIT_MS = 600_000;
/** One alarm: far below the limits of one call, also on the free plan of Cloudflare. */
const FILE_PAGES = 10;
const KEY_PAGE = 18;
const ROWS = 500;
const ROW_PAGES = 40;
const OBJECTS = 10;

export interface RemovedObject {
  kind: "bot" | "group" | "channel";
  id: string;
}
export interface RemovalDates {
  startedAt: number;
  deleteAt: number;
}
type Erasable = { eraseForAccount(): Promise<void> };

export interface AccountRemovalPorts {
  userId: string;
  env: Pick<HarnessEnv, "DB" | "R2" | "KV">;
  /** Stops all work again. Throws if something did not confirm it. */
  stop(startedAt: number): Promise<void>;
  /** Throws if a vendor did not confirm. The others are done. */
  endConnections(): Promise<void>;
  deleteBot(botId: string): Promise<BotDeletion>;
  bot(botId: string): Promise<Erasable>;
  group(groupId: string): Promise<Erasable & Pick<GroupDO, "stopWork" | "destroyGroup">>;
  channel(channelId: string): Promise<Erasable & Pick<ChannelDO, "stopWork" | "destroyChannel">>;
  relay(): Erasable;
  deleteDownloads(): Promise<void>;
  composioHook(): string | null;
  /** The objects that are not empty yet. Saved in the `UserHub`, because their rows in D1 go away before them. */
  objects(): RemovedObject[];
  saveObjects(objects: RemovedObject[]): void;
  /** Deletes the storage and the alarm of the `UserHub`. Nothing can be saved after it. */
  destroyHub(): Promise<void>;
  now(): number;
}

/** The dates in D1 and in the `UserHub` are not the same, so nobody knows if the User wants the removal. */
export class RemovalDatesError extends Error {
  override name = "RemovalDatesError";
}

export class AccountRemoval {
  constructor(private readonly p: AccountRemovalPorts) {}

  /** Throws unless D1 and the `UserHub` have the same dates, and the final date is here. */
  async check({ startedAt, deleteAt }: RemovalDates): Promise<void> {
    const userId = requireUserId(this.p.userId);
    const user = await this.p.env.DB.prepare(
      "SELECT deletion_started_at AS startedAt, deletion_at AS deleteAt FROM user WHERE id = ?1",
    )
      .bind(userId)
      .first<{ startedAt: number | null; deleteAt: number | null }>();
    if (user?.startedAt === startedAt && user.deleteAt === deleteAt && this.p.now() >= deleteAt) return;
    logEvent("error", "account.removal_dates_differ", { userId });
    throw new RemovalDatesError("The dates of the removal do not agree");
  }

  /** One part of a step. True: the step is complete. */
  async run(step: AccountRemoveStep, dates: RemovalDates, attempts: number): Promise<boolean> {
    requireUserId(this.p.userId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The step needs too much time")), STEP_LIMIT_MS);
    });
    try {
      return await Promise.race([this.part(step, dates, attempts), limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async part(step: AccountRemoveStep, dates: RemovalDates, attempts: number): Promise<boolean> {
    // `remove-user` compares them itself: after it, there is no row.
    if (step !== "remove-user" && step !== "remove-hub") await this.check(dates);
    switch (step) {
      case "removing":
        return this.outside(step, attempts, () => this.p.stop(dates.startedAt));
      case "remove-apps":
        return this.outside(step, attempts, () => this.p.endConnections());
      case "remove-surfaces":
        return this.surfaces();
      case "remove-bots":
        return this.bots();
      case "remove-files":
        return this.files();
      case "remove-keys":
        return this.keys();
      case "remove-rows":
        return this.rows();
      case "remove-objects":
        return this.objects();
      case "remove-user":
        return this.user(dates);
      case "remove-hub":
        await this.p.destroyHub();
        // An alarm cannot retry after destroy(). The hourly Worker owns the remaining retry.
        await this.sql("DELETE FROM pending_hub_removal WHERE user_id = ?1")
          .run()
          .catch(() => logEvent("warn", "account.retry_cleanup_failed", {}));
        return true;
    }
  }

  private log(step: AccountRemoveStep, count: number): void {
    logEvent("info", "account.removed_part", { userId: this.p.userId, step, count });
  }

  /** Work that needs an answer from a different company or a computer. After the last try, the removal continues. */
  private async outside(step: AccountRemoveStep, attempts: number, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
    } catch (error) {
      if (attempts + 1 < OUTSIDE_ATTEMPTS) throw error;
      logEvent("error", "account.removal_without_answer", { userId: this.p.userId, step, ...errorFields(error) });
    }
    return true;
  }

  /** Each statement has the exact ID of the User as `?1`. */
  private sql(query: string, ...values: unknown[]): D1PreparedStatement {
    return this.p.env.DB.prepare(query).bind(requireUserId(this.p.userId), ...values);
  }

  private async ids(table: "bots" | "groups" | "channels", limit: number): Promise<string[]> {
    const { results } = await this.sql(`SELECT id FROM ${table} WHERE user_id = ?1 LIMIT ?2`, limit).all<{
      id: string;
    }>();
    return results.map((row) => row.id);
  }

  /** Before the row in D1 goes: after it, nobody else knows the object. */
  private remember(object: RemovedObject): void {
    const list = this.p.objects();
    if (!list.some((o) => o.kind === object.kind && o.id === object.id)) this.p.saveObjects([...list, object]);
  }

  private async surfaces(): Promise<boolean> {
    let count = 0;
    for (const kind of ["group", "channel"] as const) {
      const table = `${kind}s` as const;
      for (const id of await this.ids(table, OBJECTS - count)) {
        this.remember({ kind, id });
        if (kind === "group") {
          const group = await this.p.group(id);
          await group.stopWork();
          await group.destroyGroup();
        } else {
          const channel = await this.p.channel(id);
          await channel.stopWork();
          await channel.destroyChannel();
        }
        // The members go with it (foreign key).
        await this.sql(`DELETE FROM ${table} WHERE user_id = ?1 AND id = ?2`, id).run();
        count += 1;
      }
      if (count >= OBJECTS) break;
    }
    this.log("remove-surfaces", count);
    return count < OBJECTS;
  }

  /** One Bot for each alarm: its deletion has ten steps. A Bot that the User deleted before is also in this list. */
  private async bots(): Promise<boolean> {
    const [id] = await this.ids("bots", 1);
    if (!id) return true;
    this.remember({ kind: "bot", id });
    if ((await this.p.deleteBot(id)).status !== "deleted") throw new Error("The Bot is not deleted");
    this.log("remove-bots", 1);
    return false;
  }

  private async files(): Promise<boolean> {
    const { R2 } = this.p.env;
    let pages = 0;
    let count = 0;
    for (const folder of Object.values(R2_FOLDERS)) {
      const prefix = folder(requireUserId(this.p.userId));
      for (;;) {
        if (pages >= FILE_PAGES) {
          this.log("remove-files", count);
          return false;
        }
        pages += 1;
        // No cursor: the page before is gone, so the first page is always the rest.
        const keys = (await R2.list({ prefix })).objects.map((o) => o.key);
        if (keys.length === 0) break;
        if (!prefix.endsWith("/") || keys.some((key) => !key.startsWith(prefix)))
          throw new Error("R2 listed a file of a different folder");
        await R2.delete(keys);
        count += keys.length;
      }
    }
    this.log("remove-files", count);
    await this.p.deleteDownloads();
    return true;
  }

  private async keys(): Promise<boolean> {
    const { KV } = this.p.env;
    const { userId } = this.p;
    const hook = this.p.composioHook();
    const agents = `computer-agents:${userId}`;
    // The colon keeps the ID `abc` apart from `abcd`.
    const more = await KV.list({ prefix: `${agents}:`, limit: KEY_PAGE });
    const skills = await this.sql(
      "SELECT id, installed_at AS at FROM skills WHERE user_id = ?1 ORDER BY id LIMIT ?2",
      KEY_PAGE,
    ).all<{
      id: string;
      at: number;
    }>();
    const keys = [
      ...(hook ? [`composio-hook:${hook}`] : []),
      agents,
      ...more.keys.map((k) => k.name),
      ...skills.results.map((s) => `skill-check:${s.id}:${s.at}`),
    ];
    for (const key of keys) await KV.delete(key);
    // The next part must see the next Skills.
    if (skills.results.length > 0)
      await this.sql(
        "DELETE FROM skills WHERE user_id = ?1 AND id IN (SELECT id FROM skills WHERE user_id = ?1 ORDER BY id LIMIT ?2)",
        KEY_PAGE,
      ).run();
    this.log("remove-keys", keys.length);
    return more.list_complete && skills.results.length < KEY_PAGE;
  }

  private async rows(): Promise<boolean> {
    // `ON DELETE CASCADE` would delete data of other Users of the same app.
    await this.sql(RELEASE_SHARED_CLIENTS).run();
    let count = 0;
    let pages = 0;
    for (const [table, place] of Object.entries(D1_PLACES)) {
      if (!("rows" in place) || (LAST_TABLES as readonly string[]).includes(table)) continue;
      for (;;) {
        if (pages >= ROW_PAGES) {
          this.log("remove-rows", count);
          return false;
        }
        pages += 1;
        const { results } = await this.sql(
          `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${place.rows} LIMIT ?2) RETURNING 1`,
          ROWS,
        ).all();
        count += results.length;
        if (results.length < ROWS) break;
      }
    }
    this.log("remove-rows", count);
    return true;
  }

  private async objects(): Promise<boolean> {
    const list = this.p.objects();
    const now = list.slice(0, OBJECTS);
    for (const { kind, id } of now) await (await this.p[kind](id)).eraseForAccount();
    this.p.saveObjects(list.slice(OBJECTS));
    this.log("remove-objects", now.length);
    if (list.length > OBJECTS) return false;
    await this.p.relay().eraseForAccount();
    return true;
  }

  private async user(dates: RemovalDates): Promise<boolean> {
    const left = () => this.sql("SELECT 1 AS n FROM user WHERE id = ?1").first();
    // A restart came after the transaction.
    if (!(await left())) return true;
    await this.check(dates);
    const own = (table: string) => {
      const place = D1_PLACES[table]!;
      if (!("rows" in place)) throw new Error("This table has no rows of a User");
      return this.sql(`DELETE FROM ${table} WHERE ${place.rows}`);
    };
    const owner = await this.sql("SELECT email FROM user WHERE id = ?1").first<{ email: string }>();
    if (!owner) return true;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner.email));
    const resetId =
      "reset-tries:email:" + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    await this.p.env.DB.batch([
      this.sql(
        "INSERT OR IGNORE INTO pending_hub_removal(user_id) SELECT id FROM user WHERE id=?1 AND deletion_started_at=?2 AND deletion_at=?3",
        dates.startedAt,
        dates.deleteAt,
      ),
      this.sql(
        "DELETE FROM verification WHERE id=?2 AND EXISTS (SELECT 1 FROM user WHERE id=?1 AND email=?3)",
        resetId,
        owner.email,
      ),
      // A sign-in of the last minutes can have made new rows.
      this.sql(RELEASE_SHARED_CLIENTS),
      own("verification"),
      own("session"),
      own("account"),
      this.sql(
        "DELETE FROM user WHERE id = ?1 AND deletion_started_at = ?2 AND deletion_at = ?3",
        dates.startedAt,
        dates.deleteAt,
      ),
    ]);
    if (await left()) throw new Error("The User is not deleted");
    this.log("remove-user", 1);
    return true;
  }
}
