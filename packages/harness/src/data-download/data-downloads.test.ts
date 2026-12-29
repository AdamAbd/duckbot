import { migrateDurableObject } from "@duckbot/db";
import * as schema from "@duckbot/db/user-hub";
import { DATA_DOWNLOAD_TTL_MS } from "@duckbot/domain";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { codedError } from "../hub/errors";
import { fakeDoStorage } from "../testing/do-sqlite";
import { FakeR2 } from "../testing/fake-r2";
import { unzip } from "../testing/unzip";
import { DataDownloads, MAX_ATTEMPTS, safeName, type DataDownloadPorts } from "./data-downloads";
import type { ExportPage } from "./tables";

/** The engine with all its real steps. The Bots, D1, and R2 are small fakes. */

const START = Date.parse("2026-12-29T10:00:00Z");
const FOLDER = "exports/user_1/";
const SECRET = "vault-value-1234";

class World {
  now = START;
  readonly storage = fakeDoStorage();
  readonly r2 = new FakeR2();
  readonly alarms = new Map<string, { at: number; id: string }>();
  readonly desk = new Map<string, string>();
  bots = [
    {
      id: "bot_1",
      slug: "chief",
      name: "Chief",
      role: "chief-of-staff",
      description: "",
      status: "active",
      createdAt: START,
    },
  ];
  /** Pages of the messages of each Bot. */
  messages: Record<string, unknown[][]> = {
    bot_1: [[{ id: "m1", text: `Hi ${SECRET}` }, { id: "m2" }], [{ id: "m3" }], []],
  };
  /** Each call to a port. It can throw. */
  before: (operation: string) => void | Promise<void> = () => undefined;
  private count = 0;
  engine: DataDownloads;

  constructor() {
    migrateDurableObject(this.storage, schema.migrations);
    this.engine = this.boot();
  }

  /** The Durable Object starts again: only its storage is left. */
  boot(): DataDownloads {
    const none = async (): Promise<ExportPage> => ({ rows: [], next: null });
    const ports: DataDownloadPorts = {
      db: drizzle(this.storage as unknown as DurableObjectStorage, { schema }),
      userId: "user_1",
      env: {
        R2: this.r2 as unknown as R2Bucket,
        DB: {
          prepare: (query: string) => ({
            bind: () => ({
              all: async () => {
                await this.before("d1");
                return { results: / FROM bots /.test(query) ? this.bots : [] };
              },
            }),
          }),
        } as unknown as D1Database,
      },
      botPage: async (id, table, after) => {
        await this.before(`page ${id} ${table} ${after}`);
        if (table !== "messages") return none();
        const pages = this.messages[id]!;
        const rows = (pages[after] ?? []).map((r) => JSON.stringify(r));
        return { rows, next: after + 1 < pages.length ? after + 1 : null };
      },
      groupPage: none,
      channelPage: none,
      hubPage: () => ({ rows: [], next: null }),
      secrets: async () => {
        await this.before("secrets");
        return ["vault", SECRET];
      },
      tell: async (id, result) => {
        await this.before("tell");
        this.desk.set(id, result);
      },
      closeDesk: (id, why) => {
        if (why === "gone") this.desk.delete(id);
        else this.desk.set(id, why);
      },
      schedule: async (delay, id) => {
        this.count += 1;
        this.alarms.set(`alarm_${this.count}`, { at: this.now + delay, id });
        return `alarm_${this.count}`;
      },
      cancel: async (id) => this.alarms.delete(id),
      now: () => this.now,
    };
    return (this.engine = new DataDownloads(ports));
  }

  /** The next alarm rings. False: no alarm is left. */
  async ring(): Promise<boolean> {
    const [next] = [...this.alarms].sort(([, a], [, b]) => a.at - b.at);
    if (!next) return false;
    const [alarm, { at, id }] = next;
    this.alarms.delete(alarm);
    this.now = Math.max(this.now, at);
    await this.engine.resume(id);
    return true;
  }
  async finish(status = "ready"): Promise<void> {
    for (let i = 0; this.engine.view().status !== status; i += 1) {
      if (i > 2000 || !(await this.ring())) throw new Error(`No ${status}: ${JSON.stringify(this.engine.view())}`);
    }
  }
  keys = () => [...this.r2.objects.keys()].filter((k) => k.startsWith(FOLDER));
  bytes() {
    const view = this.engine.view();
    if (view.status !== "ready") throw new Error("Not ready");
    const { bytes } = this.r2.objects.get(this.engine.file(view.id)!.key)!;
    expect(bytes).toHaveLength(view.size);
    return bytes;
  }
  zip = () => unzip(this.bytes());
  expectNothingLeft() {
    expect(this.keys()).toEqual([]);
    expect(this.r2.uploads.size).toBe(0);
    expect([...this.alarms]).toEqual([]);
  }
  async start(): Promise<string> {
    const view = await this.engine.start();
    if (view.status !== "preparing") throw new Error("Not started");
    return view.id;
  }
}

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("Download your data", () => {
  it("makes the file in the background and tells it one time", async () => {
    const w = new World();
    await w.r2.put("attachments/user_1/bot_1/att_1", `key ${SECRET}`, {
      httpMetadata: { contentType: "text/plain" },
      customMetadata: { name: encodeURIComponent("my notes.txt") },
    });
    await w.r2.put("attachments/user_1/bot_1/att_2", Uint8Array.of(1, 2, 3), {
      httpMetadata: { contentType: "image/png" },
    });
    const id = await w.start();
    expect(w.engine.view()).toEqual({ status: "preparing", id, progress: 0 });
    await w.finish();

    const zip = w.zip();
    expect(JSON.parse(zip["bots/chief/messages.json"]!)).toEqual([
      { id: "m1", text: "Hi [secret]" },
      { id: "m2" },
      { id: "m3" },
    ]);
    expect(JSON.parse(zip["bots/chief/tasks.json"]!)).toEqual([]);
    expect(zip["bots/chief/files/att_1-my notes.txt"]).toBe("key [secret]");
    expect(zip["bots/chief/files/att_2.png"]).toBe("\u0001\u0002\u0003");
    const { files } = JSON.parse(zip["contents.json"]!) as { files: Array<{ path: string; records?: number }> };
    expect(files.find((f) => f.path === "bots/chief/messages.json")?.records).toBe(3);
    expect([...files.map((f) => f.path), "contents.json"].sort()).toEqual(Object.keys(zip).sort());

    expect([...w.desk]).toEqual([[id, "ready"]]);
    expect(w.engine.file(id)?.name).toBe("duck-bot-data-2026-12-29.zip");
    expect(w.keys()).toEqual([`${FOLDER}${id}/data.zip`]);
  });

  it("continues after a stop of the Durable Object at each step, with the same file", async () => {
    const plain = new World();
    await plain.r2.put("attachments/user_1/bot_1/att_1", "one");
    await plain.r2.put("attachments/user_1/bot_1/att_2", "two");
    let operations = 0;
    plain.before = plain.r2.before = () => void (operations += 1);
    await plain.start();
    await plain.finish();
    const expected = plain.bytes();
    expect(plain.zip()["bots/chief/files/att_2.bin"]).toBe("two");
    expect(operations).toBeGreaterThan(40);

    for (let crash = 1; crash <= operations; crash += 1) {
      const w = new World();
      await w.r2.put("attachments/user_1/bot_1/att_1", "one");
      await w.r2.put("attachments/user_1/bot_1/att_2", "two");
      let n = 0;
      let crashed!: () => void;
      const crashes = new Promise<void>((resolve) => (crashed = resolve));
      w.before = w.r2.before = () => {
        n += 1;
        if (n !== crash) return;
        // The operation never comes back, and the memory is gone.
        w.boot();
        crashed();
        return new Promise(() => undefined);
      };
      await w.start();
      await Promise.race([w.finish(), crashes]);
      await w.finish();
      expect(Buffer.compare(w.bytes(), expected), `crash ${crash}`).toBe(0);
      expect(w.keys()).toHaveLength(1);
      expect(w.r2.uploads.size).toBe(crashLeavesUpload(w) ? 1 : 0);
    }
  });

  /** A stop between the start of the upload and its record leaves an empty upload. R2 ends it by itself. */
  const crashLeavesUpload = (w: World) => [...w.r2.uploads.values()].some((u) => u.parts.size === 0);

  it("tries a failed step again from the same step", async () => {
    const w = new World();
    const calls: string[] = [];
    let left = 3;
    w.before = (operation) => {
      calls.push(operation);
      if (operation === "page bot_1 messages 1" && left-- > 0) throw new Error("injected failure");
    };
    await w.start();
    await w.finish();
    expect(calls.filter((c) => c === "page bot_1 messages 0")).toHaveLength(1);
    expect(calls.filter((c) => c === "page bot_1 messages 1")).toHaveLength(4);
    expect(JSON.parse(w.zip()["bots/chief/messages.json"]!)).toHaveLength(3);
  });

  it.each(["secrets", "page bot_1 tasks 0", "part 1", "complete"])(
    "tells the User when `%s` always fails, and deletes all parts",
    async (broken) => {
      const w = new World();
      let fails = 0;
      w.before = w.r2.before = (operation) => {
        if (operation !== broken) return;
        fails += 1;
        throw new Error("injected failure");
      };
      const id = await w.start();
      await w.finish("failed");
      expect(fails).toBe(MAX_ATTEMPTS);
      expect([...w.desk]).toEqual([[id, "failed"]]);
      w.expectNothingLeft();
      expect(w.engine.file(id)).toBeNull();

      // `Try again`
      w.before = w.r2.before = () => undefined;
      const next = await w.start();
      expect(next).not.toBe(id);
      await w.finish();
      while (w.now < START + DATA_DOWNLOAD_TTL_MS / 2 && w.alarms.size > 1) await w.ring();
      expect([...w.desk]).toEqual([[next, "ready"]]);
    },
  );

  it("ends when one step stops the Durable Object each time", async () => {
    const w = new World();
    const id = await w.start();
    for (let i = 0; w.engine.view().status === "preparing"; i += 1) {
      expect(i).toBeLessThan(MAX_ATTEMPTS + 3);
      const crashes = new Promise<void>((resolve) => {
        w.before = (operation) => {
          if (operation !== "page bot_1 messages 0") return;
          w.boot();
          resolve();
          return new Promise(() => undefined);
        };
      });
      await Promise.race([w.ring(), crashes]);
    }
    expect(w.engine.view()).toEqual({ status: "failed", id });
    while (w.alarms.size > 0) await w.ring();
    w.expectNothingLeft();
  });

  it.each(["page bot_1 messages 1", "create", "part 1", "complete", "head", "delete", "tell"])(
    "`Stop` during `%s` ends the work and deletes all parts",
    async (during) => {
      const w = new World();
      let stopped: Promise<unknown> | undefined;
      w.before = w.r2.before = (operation) => {
        if (operation.startsWith(during)) stopped ??= w.engine.stop(id);
      };
      const id = await w.start();
      while (!stopped) await w.ring();
      expect(await stopped).toEqual({ status: "none" });
      expect(w.keys()).toEqual([]);
      expect([...w.desk]).toEqual([]);
      expect(w.engine.file(id)).toBeNull();
      w.expectNothingLeft();
    },
  );

  it("continues the deletion after `Stop` when R2 fails", async () => {
    const w = new World();
    const id = await w.start();
    let broken = true;
    let stopped: Promise<unknown> | undefined;
    w.r2.before = (operation) => {
      if (operation === "part 1") stopped = w.engine.stop(id);
      if (stopped && broken && operation.startsWith("delete")) throw new Error("injected failure");
    };
    while (!stopped) await w.ring();
    expect(await stopped).toEqual({ status: "none" });
    expect(w.keys().length).toBeGreaterThan(0);
    broken = false;
    await w.ring();
    w.expectNothingLeft();
  });

  it("tries to end the upload until R2 confirms it, or does not know it any more", async () => {
    for (const [message, tries] of [
      ["R2 is not available", 6],
      ["The specified multipart upload does not exist. (10024)", 1],
    ] as const) {
      const w = new World();
      const id = await w.start();
      let aborts = 0;
      let stopped: Promise<unknown> | undefined;
      w.r2.before = (operation) => {
        if (operation === "part 1") stopped = w.engine.stop(id);
        if (operation !== "abort") return;
        aborts += 1;
        if (aborts < 6) throw new Error(message);
      };
      while (!stopped) await w.ring();
      await stopped;
      expect(w.keys()).toEqual([]);
      while (await w.ring());
      expect(aborts).toBe(tries);
    }
  });

  it("takes the item of the failure away when a new file replaces it during the deletion", async () => {
    const w = new World();
    let next: Promise<unknown> | undefined;
    w.before = (operation) => {
      if (operation === "secrets" && !next) throw new Error("injected failure");
    };
    w.r2.before = (operation) => {
      if (operation.startsWith("list")) next ??= w.engine.start();
    };
    await w.start();
    while (!next) await w.ring();
    await next;
    await w.finish();
    while (w.alarms.size > 1) await w.ring();
    expect([...w.desk.values()]).toEqual(["ready"]);
  });

  it("gives the file for 7 days and then deletes it", async () => {
    const w = new World();
    const id = await w.start();
    await w.finish();
    const readyAt = w.now;
    expect(w.engine.view()).toMatchObject({ expiresAt: new Date(readyAt + DATA_DOWNLOAD_TTL_MS).toISOString() });
    w.now = readyAt + DATA_DOWNLOAD_TTL_MS - 1;
    expect(w.engine.file(id)).not.toBeNull();
    // The link ends at this time, also before the alarm.
    w.now += 1;
    expect(w.engine.file(id)).toBeNull();
    expect(w.engine.view()).toEqual({ status: "none" });
    // The item also stays when the deletion must try again.
    let fails = 0;
    w.r2.before = (operation) => {
      if (operation.startsWith("delete") && fails++ === 0) throw new Error("injected failure");
    };
    await w.ring();
    expect(w.keys()).toHaveLength(1);
    await w.ring();
    w.expectNothingLeft();
    expect([...w.desk]).toEqual([[id, "expired"]]);
  });

  it("has one file: a second request joins the work, and a new file replaces the old one", async () => {
    const w = new World();
    const id = await w.start();
    expect(await w.start()).toBe(id);
    await w.finish();
    // `Stop` from an old window does not delete a ready file.
    expect(await w.engine.stop(id)).toMatchObject({ status: "ready" });
    const next = await w.start();
    expect(w.engine.file(id)).toBeNull();
    await w.finish();
    while (w.alarms.size > 1) await w.ring();
    expect(w.keys()).toEqual([`${FOLDER}${next}/data.zip`]);
    expect([...w.desk]).toEqual([[next, "ready"]]);
  });

  it("deletes each file and part of the User with one call", async () => {
    for (const ready of [false, true]) {
      const w = new World();
      await w.r2.put("exports/user_10/dl_1/data.zip", "of a different User");
      await w.start();
      if (ready) await w.finish();
      else await w.ring();
      await w.r2.put(`${FOLDER}old/pieces/0`, "forgotten");
      await w.engine.deleteAll();
      await w.engine.deleteAll();
      w.expectNothingLeft();
      expect([...w.desk]).toEqual([]);
      expect(w.r2.objects.has("exports/user_10/dl_1/data.zip")).toBe(true);
    }
  });

  it("sets an alarm on start when the crash came before the first alarm", async () => {
    const w = new World();
    await w.start();
    w.alarms.clear();
    w.storage.sql.exec("UPDATE data_downloads SET schedule_id = NULL");
    await w.boot().recover();
    await w.finish();
    expect(Object.keys(w.zip())).toContain("bots/chief/messages.json");
  });

  it("continues without a Bot that the User deleted during the work", async () => {
    const w = new World();
    w.before = (operation) => {
      if (operation === "page bot_1 messages 1") throw codedError("not_found", "Bot not found");
    };
    await w.start();
    await w.finish();
    expect(JSON.parse(w.zip()["bots/chief/messages.json"]!)).toHaveLength(2);
  });

  it("makes a large file in small steps", async () => {
    const w = new World();
    const page = Array.from({ length: 500 }, (_, i) => ({ id: `m${i}`, text: "x".repeat(1000) }));
    w.messages = { bot_1: Array.from({ length: 60 }, () => page) };
    await w.start();
    let rings = 0;
    while (w.engine.view().status !== "ready") {
      await w.ring();
      rings += 1;
    }
    expect(rings).toBeGreaterThan(3);
    // No call has more than one part, and the file is much larger.
    expect(w.r2.largest).toBe(8 * 1024 * 1024);
    const view = w.engine.view();
    expect(view.status === "ready" && view.size).toBeGreaterThan(30_000_000);
    expect(JSON.parse(w.zip()["bots/chief/messages.json"]!)).toHaveLength(30_000);
  });

  it("makes names without a path", () => {
    expect(safeName("../../etc/passwd")).toBe("_.._etc_passwd");
    expect(safeName("a\u0000b\\c:d")).toBe("a_b_c_d");
    expect(safeName(" .. ")).toBe("file");
    expect(safeName("x".repeat(500))).toHaveLength(100);
    expect(safeName(`${"x".repeat(500)}.pdf`)).toMatch(/^x{96}\.pdf$/);
  });
});
