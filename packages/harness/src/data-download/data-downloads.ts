import * as schema from "@duckbot/db/user-hub";
import { chatFileKey, DATA_DOWNLOAD_TTL_MS, dataDownloadFolder, type DataDownload } from "@duckbot/domain";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type { HarnessEnv } from "../env";
import { RPC_ERROR } from "../hub/errors";
import { redactLikelySecrets } from "../memory/memory-store";
import { errorFields, logEvent, redactSecrets } from "../observability/log";
import { deleteStoredFiles } from "../surfaces/stored-files";
import { escapeHtml, REPORT_PATH } from "../team/report";
import {
  BOT_TABLES,
  CHANNEL_TABLES,
  GROUP_TABLES,
  HUB_TABLES,
  type BotTable,
  type ChannelTable,
  type ExportPage,
  type GroupTable,
} from "./tables";
import { crc32, zipLayout, type ZipLayout } from "./zip";

/**
 * `Download your data` (M42): one ZIP file with the data of the account, made in the background by the `UserHub`.
 *
 * 1. Collect: each step reads one page of one table, or one file, removes the Secret values, and saves the result as
 *    one object ("piece") in R2 with its size and checksum.
 * 2. Write: with all sizes known, each byte of the ZIP file has a fixed place (`zip.ts`). Each step makes one part of
 *    an R2 multipart upload from the pieces.
 *
 * Each step is small and safe to repeat, and its result is saved before the next one. An alarm is set before the work,
 * so a stop of the Durable Object continues from the last step. Nothing keeps the complete file in memory.
 */
const SLICE_MS = 10_000;
const SLICE_STEPS = 20;
/** Reads of R2 in one alarm. One part can need many small pieces. */
const SLICE_READS = 500;
const READS_AT_ONCE = 5;
/** All parts except the last one must have the same size, of 5 MiB or more. R2 permits 10,000 parts. */
const PART_BYTES = 8 * 1024 * 1024;
const MAX_PARTS = 10_000;
/** A longer list continues in a new entry, so no entry comes near the 4 GiB of a ZIP file without ZIP64. */
const ENTRY_BYTES = 1024 ** 3;

const WATCHDOG_MS = 120_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 3_600_000;
/** Approximately 10 minutes with the waits. Then the User gets the failure. */
export const MAX_ATTEMPTS = 8;
/** R2 ended this upload already: its message has this code or text. */
const NO_UPLOAD = /10024|does not exist/;

type Source =
  | { kind: "table"; of: "bot" | "group" | "channel" | "hub"; id: string; table: string; path: string }
  /** Each object of a folder in R2. */
  | { kind: "folder"; prefix: string; path: string }
  /** The reports of a Bot. Not one source for each: the plan is one row in SQLite. */
  | { kind: "reports"; botId: string; path: string }
  | { kind: "json"; value: unknown; path: string }
  | { kind: "text"; value: string; path: string }
  /** The list of the entries before it, with the number of records. */
  | { kind: "contents"; path: string };

interface Position {
  phase: "collect" | "write" | "finish";
  /** Index in the plan. */
  source: number;
  /** Place in the table (number) or in the folder (key). */
  after: number | string | null;
  /** The entry that is not complete. */
  entry: number | null;
  /** Number of entries that the source has already. */
  volume: number;
  /** Number of the next piece. */
  piece: number;
  /** Next part of the upload, from 1. */
  part: number;
}

const START: Position = { phase: "collect", source: 0, after: null, entry: null, volume: 0, piece: 0, part: 1 };

type DownloadRow = typeof schema.dataDownloads.$inferSelect;
type EntryRow = typeof schema.dataDownloadEntries.$inferSelect;

export interface DataDownloadPorts {
  db: DrizzleSqliteDODatabase<typeof schema>;
  userId: string;
  env: Pick<HarnessEnv, "DB" | "R2">;
  botPage(botId: string, table: BotTable, after: number): Promise<ExportPage>;
  groupPage(groupId: string, table: GroupTable, after: number): Promise<ExportPage>;
  channelPage(channelId: string, table: ChannelTable, after: number): Promise<ExportPage>;
  hubPage(table: keyof typeof HUB_TABLES, after: number): ExportPage;
  /** All Secret values and tokens that Duck Bot can open. It throws if a store does not answer. */
  secrets(): Promise<string[]>;
  /** The Desk item. The Surface shows the Toast (`DataDownloadWatch`). */
  tell(id: string, result: "ready" | "failed"): Promise<void>;
  /** `expired`: the item stays without its button. `gone`: the item goes away. */
  closeDesk(id: string, why: "expired" | "gone"): void;
  /** One alarm that calls `resume(id)`. Returns its id. */
  schedule(delayMs: number, id: string): Promise<string>;
  cancel(scheduleId: string): Promise<unknown>;
  now(): number;
}

const MAX_NAME = 100;
/** A report opens for each person with its link. The report itself is in the file. */
const REPORT_LINK = new RegExp(`(${REPORT_PATH.replace(/\/+$/, "")}/)[\\w-]+`, "g");

/** Reports have HTML, and CSV files have double quotes. `redactSecrets` knows the forms of JSON and of addresses. */
function withWrittenForms(values: readonly string[]): string[] {
  const forms = values.flatMap((v) => [v, escapeHtml(v), v.replaceAll('"', '""')]);
  // The longest first: a value can be a part of another value.
  return [...new Set(forms)].sort((a, b) => b.length - a.length);
}

/** A name for a file or a folder in the ZIP file: no path, no control character. The end of a file name stays. */
export function safeName(name: string): string {
  const clean = name
    // eslint-disable-next-line no-control-regex -- control characters must not be in a file name.
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const end = /\.\w{1,10}$/.exec(clean)?.[0] ?? "";
  return (clean.length > MAX_NAME ? clean.slice(0, MAX_NAME - end.length) + end : clean) || "file";
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/json": "json",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
};
const isText = (type = "") => type.startsWith("text/") || type.startsWith("application/json");

/** Each string and each name of a field. The value is JSON. */
function cleanValue(value: unknown, clean: (text: string) => string): unknown {
  if (typeof value === "string") return clean(value);
  if (Array.isArray(value)) return value.map((v) => cleanValue(v, clean));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [clean(k), cleanValue(v, clean)]));
}

const encode = (text: string) => new TextEncoder().encode(text);

const README = `Your data from Duck Bot

- bots/: each Bot with its chat, files, Memory, Tasks, Routines, and Triggers
- groups/ and channels/: each Group and each Channel with its messages and files
- memory/: the Profile that all your Bots share
- contents.json: all files in this ZIP file, with the number of records

The lists are JSON files. All times are in UTC.
Secrets, keys, and sign-ins are never in this file. [secret] and [redacted] show where Duck Bot removed one.
A picture or a PDF is as you or your Bot saved it. Duck Bot does not search inside it.
`;

export class DataDownloads {
  private readonly running = new Map<string, Promise<void>>();
  private readonly layouts = new Map<string, { layout: ZipLayout; entries: EntryRow[] }>();

  constructor(private readonly p: DataDownloadPorts) {}

  // ------------------------------------------------------------------ API

  view(): DataDownload {
    const row = this.latest();
    if (!row) return { status: "none" };
    const { id } = row;
    if (row.status === "failed") return { status: "failed", id };
    if (row.status === "preparing") return { status: "preparing", id, progress: this.progress(row) };
    if (row.expiresAt! <= this.p.now()) return { status: "none" };
    return { status: "ready", id, size: row.size!, expiresAt: new Date(row.expiresAt!).toISOString() };
  }

  /** A second request during the work gets the same file. A new file replaces the old one. */
  async start(): Promise<DataDownload> {
    let view = this.view();
    if (view.status !== "preparing") {
      const old = this.p.db.select().from(schema.dataDownloads).where(ne(schema.dataDownloads.status, "removed")).all();
      for (const { id } of old) this.update(id, { status: "removed" });
      const id = `dl_${crypto.randomUUID()}`;
      this.p.db
        .insert(schema.dataDownloads)
        .values({ id, status: "preparing", position: START, createdAt: this.p.now() })
        .run();
      // Before the alarm: a small file can be ready at once, but the Surface must see the start to tell the end.
      view = this.view();
      await this.arm(id, 0);
      for (const { id: before } of old) await this.arm(before, 0);
      logEvent("info", "data_download.started", { userId: this.p.userId });
    }
    return view;
  }

  /** `Stop`: ends the work and deletes all its objects. A file that is ready stays. */
  async stop(id: string): Promise<DataDownload> {
    if (this.row(id)?.status === "preparing") {
      this.update(id, { status: "removed", attempts: 0 });
      // If the deletion stops here, the alarm continues it.
      await this.arm(id, WATCHDOG_MS);
      await this.run(id);
      logEvent("info", "data_download.stopped", { userId: this.p.userId });
    }
    return this.view();
  }

  /** The object of a file that is ready and not too old. */
  file(id: string): { key: string; name: string } | null {
    const row = this.row(id);
    if (row?.status !== "ready" || row.expiresAt! <= this.p.now()) return null;
    return { key: this.zipKey(id), name: `duck-bot-data-${new Date(row.createdAt).toISOString().slice(0, 10)}.zip` };
  }

  /** Ends the work and deletes each file and each part of this User. For the account deletion: safe to repeat. */
  async deleteAll(): Promise<void> {
    const rows = this.p.db.select().from(schema.dataDownloads).all();
    for (const { id } of rows) this.update(id, { status: "removed", hasObjects: true, attempts: 0 });
    for (const { id } of rows) {
      await this.arm(id, WATCHDOG_MS);
      await this.run(id);
      if (this.row(id)) throw new Error("The data download is not deleted");
    }
    await deleteStoredFiles(this.p.env.R2, dataDownloadFolder(this.p.userId));
  }

  /** The alarm. */
  async resume(id: string): Promise<void> {
    if (!this.row(id)) return;
    // The running work used up this alarm: set the next one, in case the work never ends.
    if (this.running.has(id)) await this.arm(id, WATCHDOG_MS);
    else await this.run(id);
  }

  /** On start: a crash between the first write and the first alarm leaves a row without an alarm. */
  async recover(): Promise<void> {
    const rows = this.p.db.select().from(schema.dataDownloads).where(isNull(schema.dataDownloads.scheduleId)).all();
    for (const row of rows) if (row.status !== "failed" || row.hasObjects) await this.arm(row.id, RETRY_BASE_MS);
  }

  // ---------------------------------------------------------------- State

  private row(id: string): DownloadRow | undefined {
    return this.p.db.select().from(schema.dataDownloads).where(eq(schema.dataDownloads.id, id)).get();
  }

  private latest(): DownloadRow | undefined {
    return this.p.db
      .select()
      .from(schema.dataDownloads)
      .where(ne(schema.dataDownloads.status, "removed"))
      .orderBy(desc(schema.dataDownloads.createdAt))
      .get();
  }

  private update(id: string, set: Partial<typeof schema.dataDownloads.$inferInsert>): void {
    this.p.db.update(schema.dataDownloads).set(set).where(eq(schema.dataDownloads.id, id)).run();
  }

  /** Exactly one alarm for each download: the new one replaces the old one. */
  private async arm(id: string, delayMs: number): Promise<void> {
    const previous = this.row(id)?.scheduleId;
    this.update(id, { scheduleId: await this.p.schedule(delayMs, id) });
    if (previous) await this.p.cancel(previous);
  }

  private folder = (id: string) => `${dataDownloadFolder(this.p.userId)}${id}/`;
  private zipKey = (id: string) => `${this.folder(id)}data.zip`;
  private pieceKey = (id: string, piece: number) => `${this.folder(id)}pieces/${piece}`;

  private entries(id: string): EntryRow[] {
    const { dataDownloadEntries: t } = schema;
    return this.p.db.select().from(t).where(eq(t.downloadId, id)).orderBy(asc(t.seq)).all();
  }

  private entry(id: string, seq: number): EntryRow | undefined {
    const { dataDownloadEntries: t } = schema;
    return this.p.db
      .select()
      .from(t)
      .where(and(eq(t.downloadId, id), eq(t.seq, seq)))
      .get();
  }

  private progress(row: DownloadRow): number {
    const plan = row.plan as Source[] | null;
    const { phase, source, part } = row.position as Position;
    if (!plan) return 0;
    if (phase === "collect") return Math.floor((80 * source) / plan.length);
    const parts = row.size ? Math.ceil(row.size / partBytes(row.size)) : 1;
    return Math.min(99, 80 + Math.floor((20 * (part - 1)) / parts));
  }

  // ----------------------------------------------------------------- Work

  /** One at a time for each download. A caller that comes later runs after the work now. */
  private run(id: string): Promise<void> {
    const before = this.running.get(id) ?? Promise.resolve();
    const next = before
      .catch(() => undefined)
      .then(() => this.work(id))
      .finally(() => {
        if (this.running.get(id) === next) this.running.delete(id);
      });
    this.running.set(id, next);
    return next;
  }

  private async work(id: string): Promise<void> {
    const row = this.row(id);
    if (row?.status === "ready") {
      const left = row.expiresAt! - this.p.now();
      if (left > 0) return this.arm(id, left);
      this.update(id, { status: "removed", attempts: 0 });
    }
    if (row?.status === "preparing") await this.prepare(id);
    const now = this.row(id);
    if (now?.status === "removed" || (now?.status === "failed" && now.hasObjects)) await this.clean(id);
  }

  private async prepare(id: string): Promise<void> {
    await this.arm(id, WATCHDOG_MS);
    const until = this.p.now() + SLICE_MS;
    let secrets: string[] | null = null;
    let reads = 0;
    for (let steps = 0; ; steps += 1) {
      const row = this.row(id);
      if (row?.status !== "preparing") return;
      if (row.attempts >= MAX_ATTEMPTS) return this.fail(id);
      if (steps >= SLICE_STEPS || reads >= SLICE_READS || this.p.now() >= until) return this.arm(id, 0);
      // Counted before the step, so that a step that stops the Durable Object each time also ends.
      this.update(id, { attempts: row.attempts + 1 });
      try {
        const position = row.position as Position;
        if (position.phase === "write") reads += await this.write(row, position);
        else if (position.phase === "finish") await this.finish(row);
        else {
          secrets ??= withWrittenForms(await this.p.secrets());
          const values = secrets;
          const clean = (text: string) =>
            redactLikelySecrets(redactSecrets(text, values)).replace(REPORT_LINK, "$1[secret]");
          if (row.plan === null) {
            const plan = await this.plan(clean);
            this.commit(id, () => this.update(id, { plan, attempts: 0 }));
          } else await this.collect(row, row.plan as Source[], position, clean);
        }
      } catch (error) {
        logEvent("warn", "data_download.step_failed", {
          userId: this.p.userId,
          step: (row.position as Position).phase,
          attempt: row.attempts + 1,
          ...errorFields(error),
        });
        if (this.row(id)?.status !== "preparing") return;
        if (row.attempts + 1 >= MAX_ATTEMPTS) return this.fail(id);
        return this.arm(id, RETRY_BASE_MS * 2 ** row.attempts);
      }
    }
  }

  /** Saves the result of a step. After `Stop`, the late result of a step changes nothing. */
  private commit(id: string, save: () => void): void {
    if (this.row(id)?.status === "preparing") save();
  }

  private fail(id: string): void {
    this.update(id, { status: "failed", attempts: 0 });
    logEvent("error", "data_download.failed", { userId: this.p.userId });
  }

  /** Tells a failure, and deletes all objects of a download that ended. It tries again until each store confirms it. */
  private async clean(id: string): Promise<void> {
    await this.arm(id, WATCHDOG_MS);
    const row = this.row(id)!;
    if (row.status === "removed") this.closeDesk(row);
    const { R2 } = this.p.env;
    try {
      if (row.status === "failed") await this.p.tell(id, "failed");
      await deleteStoredFiles(R2, this.folder(id));
      if (row.uploadId)
        await R2.resumeMultipartUpload(this.zipKey(id), row.uploadId)
          .abort()
          .catch((error: unknown) => {
            const old = this.p.now() - row.createdAt > DATA_DOWNLOAD_TTL_MS;
            if (!old && !NO_UPLOAD.test(String(error))) throw error;
          });
    } catch (error) {
      logEvent("warn", "data_download.delete_failed", { userId: this.p.userId, ...errorFields(error) });
      this.update(id, { attempts: row.attempts + 1 });
      return this.arm(id, Math.min(RETRY_BASE_MS * 2 ** row.attempts, RETRY_MAX_MS));
    }
    this.layouts.delete(id);
    this.forgetWork(id);
    const { scheduleId, status } = this.row(id)!;
    if (status === "removed") {
      // Also when a new download replaced this one during the deletion.
      this.closeDesk(row);
      this.p.db.delete(schema.dataDownloads).where(eq(schema.dataDownloads.id, id)).run();
    } else this.update(id, { hasObjects: false, plan: null, uploadId: null, scheduleId: null });
    if (scheduleId) await this.p.cancel(scheduleId);
  }

  /** After 7 days the item stays and tells that the file is gone. In all other cases there is nothing to tell. */
  private closeDesk({ id, expiresAt }: DownloadRow): void {
    this.p.closeDesk(id, expiresAt !== null && expiresAt <= this.p.now() ? "expired" : "gone");
  }

  private forgetWork(id: string): void {
    for (const table of [schema.dataDownloadEntries, schema.dataDownloadParts])
      this.p.db.delete(table).where(eq(table.downloadId, id)).run();
  }

  // -------------------------------------------------------------- Collect

  private async all<T>(query: string, ...values: string[]): Promise<T[]> {
    return (
      await this.p.env.DB.prepare(query)
        .bind(this.p.userId, ...values)
        .all<T>()
    ).results;
  }

  /**
   * The permitted columns of D1 are here, and those of the Durable Objects are in `tables.ts`. Each query has the User.
   * A new Bot after this moment is not in the file. `clean` before `safeName`: a changed value is not found any more.
   */
  private async plan(clean: (text: string) => string): Promise<Source[]> {
    const { userId } = this.p;
    const folderName = (name: string) => safeName(clean(name));
    const time = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
    const bots = await this.all<{
      id: string;
      slug: string;
      name: string;
      role: string;
      description: string;
      status: string;
      createdAt: number;
    }>(
      "SELECT id, slug, name, role, description, status, created_at AS createdAt FROM bots WHERE user_id = ?1 AND deleting_at IS NULL ORDER BY created_at, id",
    );
    const groups = await this.all<{ id: string; name: string; archivedAt: number | null; createdAt: number }>(
      "SELECT id, name, archived_at AS archivedAt, created_at AS createdAt FROM groups WHERE user_id = ?1 ORDER BY created_at, id",
    );
    const channels = await this.all<{
      id: string;
      slug: string;
      name: string;
      description: string;
      archivedAt: number | null;
      createdAt: number;
    }>(
      "SELECT id, slug, name, description, archived_at AS archivedAt, created_at AS createdAt FROM channels WHERE user_id = ?1 ORDER BY created_at, id",
    );
    const members = await this.all<{ owner: string; botId: string }>(
      "SELECT m.group_id AS owner, m.bot_id AS botId FROM group_members m JOIN groups g ON g.id = m.group_id WHERE g.user_id = ?1 UNION ALL SELECT m.channel_id, m.bot_id FROM channel_members m JOIN channels c ON c.id = m.channel_id WHERE c.user_id = ?1",
    );
    const membersOf = (owner: string) => members.filter((m) => m.owner === owner).map((m) => m.botId);
    const tables = (of: "bot" | "group" | "channel" | "hub", id: string, list: object, folder: string): Source[] =>
      Object.keys(list).map((table) => ({ kind: "table", of, id, table, path: `${folder}${table}.json` }));
    const chatFiles = (id: string, folder: string): Source => ({
      kind: "folder",
      prefix: chatFileKey(userId, id, ""),
      path: `${folder}files/`,
    });

    return [
      { kind: "text", value: README, path: "README.txt" },
      ...tables("hub", userId, HUB_TABLES, ""),
      ...bots.flatMap(({ createdAt, ...bot }): Source[] => {
        const folder = `bots/${folderName(bot.slug)}/`;
        return [
          { kind: "json", value: { ...bot, createdAt: time(createdAt) }, path: `${folder}bot.json` },
          ...tables("bot", bot.id, BOT_TABLES, folder),
          chatFiles(bot.id, folder),
          { kind: "reports", botId: bot.id, path: `${folder}reports/` },
        ];
      }),
      ...groups.flatMap(({ id, name, archivedAt, createdAt }): Source[] => {
        const folder = `groups/${folderName(name)}-${id.slice(-8)}/`;
        const value = { id, name, bots: membersOf(id), archivedAt: time(archivedAt), createdAt: time(createdAt) };
        return [
          { kind: "json", value, path: `${folder}group.json` },
          ...tables("group", id, GROUP_TABLES, folder),
          chatFiles(id, folder),
        ];
      }),
      ...channels.flatMap(({ archivedAt, createdAt, ...channel }): Source[] => {
        const folder = `channels/${folderName(channel.slug)}/`;
        const value = {
          ...channel,
          bots: membersOf(channel.id),
          archivedAt: time(archivedAt),
          createdAt: time(createdAt),
        };
        return [
          { kind: "json", value, path: `${folder}channel.json` },
          ...tables("channel", channel.id, CHANNEL_TABLES, folder),
          chatFiles(channel.id, folder),
        ];
      }),
      { kind: "contents", path: "contents.json" },
    ];
  }

  private async collect(
    row: DownloadRow,
    plan: readonly Source[],
    at: Position,
    clean: (text: string) => string,
  ): Promise<void> {
    const { id } = row;
    const { R2 } = this.p.env;
    const cleanBytes = (bytes: Uint8Array<ArrayBuffer>) => {
      const text = new TextDecoder().decode(bytes);
      const cleaned = clean(text);
      // Without a Secret value, the file stays as it is, byte for byte.
      return cleaned === text ? bytes : encode(cleaned);
    };
    const source = plan[at.source];
    if (!source) {
      this.commit(id, () => this.update(id, { position: { ...at, phase: "write" }, attempts: 0 }));
      return;
    }
    const nextSource = { source: at.source + 1, after: null, entry: null, volume: 0 };
    const skip = (to: Partial<Position>) =>
      this.commit(id, () => this.update(id, { position: { ...at, ...to }, attempts: 0 }));
    const saveOne = (path: string, bytes: Uint8Array, to: Partial<Position> = nextSource) =>
      this.savePiece(id, at, { path, bytes, records: null }, to);

    switch (source.kind) {
      case "text":
        return saveOne(source.path, encode(source.value));
      case "json":
        return saveOne(source.path, encode(`${JSON.stringify(cleanValue(source.value, clean), null, 2)}\n`));
      case "contents": {
        const files = this.entries(id).map(({ path, records, size }) => ({
          path,
          ...(records === null ? {} : { records }),
          bytes: size,
        }));
        const value = { createdAt: new Date(row.createdAt).toISOString(), files };
        return saveOne(source.path, encode(`${JSON.stringify(value, null, 2)}\n`));
      }
      case "reports": {
        const [report] = await this.all<{ id: string; title: string; key: string }>(
          "SELECT id, title, r2_key AS key FROM reports WHERE user_id = ?1 AND bot_id = ?2 AND revoked_at IS NULL AND id > ?3 ORDER BY id LIMIT 1",
          source.botId,
          String(at.after ?? ""),
        );
        if (!report) return skip(nextSource);
        const to = { after: report.id };
        const object = await R2.get(report.key);
        if (!object) return skip(to);
        const path = `${source.path}${safeName(clean(report.title))}-${report.id.slice(-8)}.html`;
        return saveOne(path, cleanBytes(new Uint8Array(await object.arrayBuffer())), to);
      }
      case "folder": {
        const startAfter = at.after === null ? {} : { startAfter: String(at.after) };
        const [found] = (await R2.list({ prefix: source.prefix, limit: 1, ...startAfter })).objects;
        if (!found) return skip(nextSource);
        const to = { after: found.key };
        const object = await R2.get(found.key);
        if (!object) return skip(to);
        const type = object.httpMetadata?.contentType;
        const bytes = new Uint8Array(await object.arrayBuffer());
        const fileId = found.key.slice(source.prefix.length);
        const name = decodeName(object.customMetadata?.["name"]);
        const file = name ? `${fileId}-${safeName(clean(name))}` : `${fileId}.${EXTENSIONS[type ?? ""] ?? "bin"}`;
        return saveOne(source.path + file, isText(type) ? cleanBytes(bytes) : bytes, to);
      }
      case "table": {
        const page = await this.page(source, Number(at.after ?? 0));
        const open = at.entry === null ? undefined : this.entry(id, at.entry);
        const records = open?.records ?? 0;
        const rows = page.rows.map((r) => JSON.stringify(cleanValue(JSON.parse(r) as unknown, clean)));
        const start = open ? (records > 0 && rows.length > 0 ? ",\n" : "") : "[\n";
        const text = start + rows.join(",\n");
        const full = (open?.size ?? 0) + text.length >= ENTRY_BYTES;
        const ends = page.next === null || full;
        const path = at.volume > 0 ? source.path.replace(/\.json$/, `-${at.volume + 1}.json`) : source.path;
        const bytes = encode(ends ? `${text}\n]\n` : text);
        const to =
          page.next === null ? nextSource : { after: page.next, entry: null, volume: at.volume + (full ? 1 : 0) };
        return this.savePiece(id, at, { path, bytes, records: rows.length, open, continues: !ends }, to);
      }
    }
  }

  private async page(source: Extract<Source, { kind: "table" }>, after: number): Promise<ExportPage> {
    const { of, id, table } = source;
    if (of === "hub") return this.p.hubPage(table as keyof typeof HUB_TABLES, after);
    try {
      if (of === "bot") return await this.p.botPage(id, table as BotTable, after);
      if (of === "group") return await this.p.groupPage(id, table as GroupTable, after);
      return await this.p.channelPage(id, table as ChannelTable, after);
    } catch (error) {
      // The User deleted the Bot, the Group, or the Channel during the work.
      if (error instanceof Error && RPC_ERROR.exec(error.message)?.[1] === "not_found") return { rows: [], next: null };
      throw error;
    }
  }

  /** The object first, and then its record with the next position. A repeat writes the same object again. */
  private async savePiece(
    id: string,
    at: Position,
    piece: {
      path: string;
      bytes: Uint8Array;
      records: number | null;
      open?: EntryRow | undefined;
      continues?: boolean;
    },
    to: Partial<Position>,
  ): Promise<void> {
    const { path, bytes, records, open, continues = false } = piece;
    await this.p.env.R2.put(this.pieceKey(id, at.piece), bytes);
    this.commit(id, () => {
      const { dataDownloadEntries: t } = schema;
      const last = this.p.db
        .select({ seq: t.seq })
        .from(t)
        .where(eq(t.downloadId, id))
        .orderBy(desc(t.seq))
        .limit(1)
        .get();
      const seq = open?.seq ?? (last?.seq ?? -1) + 1;
      if (open) {
        this.p.db
          .update(t)
          .set({
            crc: crc32(bytes, open.crc),
            size: open.size + bytes.length,
            records: (open.records ?? 0) + (records ?? 0),
            pieces: [...open.pieces, bytes.length],
          })
          .where(and(eq(t.downloadId, id), eq(t.seq, open.seq)))
          .run();
      } else {
        this.p.db
          .insert(t)
          .values({
            downloadId: id,
            seq,
            path,
            crc: crc32(bytes),
            size: bytes.length,
            records,
            firstPiece: at.piece,
            pieces: [bytes.length],
          })
          .run();
      }
      const position = { ...at, ...to, entry: continues ? seq : null, piece: at.piece + 1 };
      this.update(id, { position, attempts: 0 });
    });
  }

  // ---------------------------------------------------------------- Write

  /** One part of the ZIP file. Returns the number of reads. */
  private async write(row: DownloadRow, at: Position): Promise<number> {
    const { id } = row;
    const { R2 } = this.p.env;
    let known = this.layouts.get(id);
    if (!known) {
      const entries = this.entries(id);
      known = { entries, layout: zipLayout(entries, new Date(row.createdAt)) };
      this.layouts.set(id, known);
    }
    const { layout, entries } = known;
    const { size } = layout;
    const key = this.zipKey(id);
    if (!row.uploadId) {
      const upload = await R2.createMultipartUpload(key, { httpMetadata: { contentType: "application/zip" } });
      this.commit(id, () => this.update(id, { uploadId: upload.uploadId, size, attempts: 0 }));
      // `Stop` came during the request: nobody knows this upload.
      if (this.row(id)?.uploadId !== upload.uploadId) await upload.abort();
      return 1;
    }
    const upload = R2.resumeMultipartUpload(key, row.uploadId);
    const length = partBytes(size);
    const start = (at.part - 1) * length;
    const { dataDownloadParts: t } = schema;
    if (start < size) {
      const { bytes, reads } = await this.range(id, layout, entries, start, Math.min(size, start + length));
      const { etag } = await upload.uploadPart(at.part, bytes);
      this.commit(id, () => {
        this.p.db
          .insert(t)
          .values({ downloadId: id, part: at.part, etag })
          .onConflictDoUpdate({ target: [t.downloadId, t.part], set: { etag } })
          .run();
        this.update(id, { position: { ...at, part: at.part + 1 }, attempts: 0 });
      });
      return reads + 1;
    }
    // A repeat after the last step: R2 has the file already and does not know the upload any more.
    if ((await R2.head(key))?.size !== size) {
      const parts = this.p.db.select().from(t).where(eq(t.downloadId, id)).orderBy(asc(t.part)).all();
      await upload.complete(parts.map(({ part, etag }) => ({ partNumber: part, etag })));
    }
    // Also after `Stop`: the upload is complete, so only the file must go.
    this.update(id, { uploadId: null, position: { ...at, phase: "finish" }, attempts: 0 });
    return 2;
  }

  /** The ZIP file is in R2. `Stop` can still come: then `clean` takes the Desk item away. */
  private async finish({ id, size }: DownloadRow): Promise<void> {
    await deleteStoredFiles(this.p.env.R2, this.pieceKey(id, 0).slice(0, -1));
    if (this.row(id)?.status !== "preparing") return;
    await this.p.tell(id, "ready");
    if (this.row(id)?.status !== "preparing") return;
    const expiresAt = this.p.now() + DATA_DOWNLOAD_TTL_MS;
    this.update(id, { status: "ready", expiresAt, plan: null, attempts: 0 });
    const files = this.entries(id).length;
    this.forgetWork(id);
    this.layouts.delete(id);
    await this.arm(id, DATA_DOWNLOAD_TTL_MS);
    logEvent("info", "data_download.ready", { userId: this.p.userId, bytes: size, count: files });
  }

  private async range(
    id: string,
    layout: ZipLayout,
    entries: readonly EntryRow[],
    start: number,
    end: number,
  ): Promise<{ bytes: Uint8Array; reads: number }> {
    const bytes = new Uint8Array(end - start);
    const reads: Array<{ piece: number; offset: number; length: number; to: number }> = [];
    let to = 0;
    for (const slice of layout.slices(start, end)) {
      if ("bytes" in slice) {
        bytes.set(slice.bytes, to);
        to += slice.bytes.length;
        continue;
      }
      const { firstPiece, pieces } = entries[slice.entry]!;
      let first = 0;
      const last = slice.offset + slice.length;
      for (const [i, size] of pieces.entries()) {
        const from = Math.max(slice.offset, first);
        const until = Math.min(last, first + size);
        if (from < until) {
          reads.push({ piece: firstPiece + i, offset: from - first, length: until - from, to });
          to += until - from;
        }
        first += size;
      }
    }
    for (let i = 0; i < reads.length; i += READS_AT_ONCE)
      await Promise.all(
        reads.slice(i, i + READS_AT_ONCE).map(async ({ piece, offset, length, to: place }) => {
          const object = await this.p.env.R2.get(this.pieceKey(id, piece), { range: { offset, length } });
          const content = object && new Uint8Array(await object.arrayBuffer());
          if (content?.length !== length) throw new Error("A piece of the data download is missing");
          bytes.set(content, place);
        }),
      );
    return { bytes, reads: reads.length };
  }
}

/** The part size is the same in each step, because it comes only from the size of the file. */
function partBytes(size: number): number {
  return Math.max(PART_BYTES, Math.ceil(size / MAX_PARTS));
}

function decodeName(stored: string | undefined): string | null {
  try {
    return stored ? decodeURIComponent(stored) : null;
  } catch {
    return null;
  }
}
