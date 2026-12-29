import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import {
  D1_PLACES,
  DURABLE_OBJECTS,
  KV_KEYS,
  R2_FOLDERS,
  requireUserId,
} from "../../../../packages/harness/src/account/account-inventory";
import {
  ACCOUNT_REMOVE_STEPS,
  AccountRemoval,
  type AccountRemovalPorts,
} from "../../../../packages/harness/src/account/account-removal";
import { FakeR2 } from "../../../../packages/harness/src/testing/fake-r2";
import { tableNames } from "../../../../packages/harness/src/testing/do-sqlite";
import { testD1 } from "./test-d1";

it("requires a removal decision for each table, storage prefix and Durable Object", () => {
  const { d1 } = testD1();
  expect(tableNames(d1)).toEqual(Object.keys(D1_PLACES).sort());
  const root = resolve(import.meta.dirname, "../../../..");
  const inventory =
    readFileSync(resolve(root, "docs/architecture/cloudflare.md"), "utf8")
      .split("## Account Removal")[1]
      ?.split("\n## ")[0] ?? "";
  for (const name of [
    ...Object.keys(D1_PLACES),
    ...Object.keys(DURABLE_OBJECTS),
    ...Object.keys(KV_KEYS),
    ...Object.keys(R2_FOLDERS),
  ])
    expect(inventory).toContain("`" + name + "`");
  for (const dir of ["apps/web/src", "packages/harness/src", "packages/domain/src"]) {
    const base = resolve(root, dir);
    for (const file of readdirSync(base, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file.includes("testing/")) continue;
      const source = readFileSync(resolve(base, file), "utf8");
      for (const [, prefix] of source.matchAll(
        /`([\w-]+)\/\$\{(?:encodeURIComponent\()?(?:this\.(?:ids\.)?|input\.|p\.)?userId[)}]/g,
      ))
        expect(Object.keys(R2_FOLDERS), file).toContain(prefix);
      for (const [, prefix] of source.matchAll(/\bKV\.(?:put|get|delete)\(\s*`([\w-]+):/g))
        expect(Object.keys(KV_KEYS), file).toContain(prefix);
    }
  }
  for (const id of ["", " ", "a/b", "a:b"]) expect(() => requireUserId(id)).toThrow();
});

it("retries a failed page and removes only the exact User, even with a shared ID prefix", async () => {
  const { binding, d1 } = testD1();
  const r2 = new FakeR2();
  const keys = new Set<string>();
  const dates = { startedAt: 100, deleteAt: 604800100 };
  const userId = "abc";
  for (const id of [userId, "abcd"]) {
    d1.prepare(
      "INSERT INTO user (id,name,email,email_verified,created_at,updated_at,deletion_started_at,deletion_at) VALUES (?,?,?,1,1,1,?,?)",
    ).run(id, id, id + "@example.test", dates.startedAt, dates.deleteAt);
    for (const folder of Object.values(R2_FOLDERS)) for (let i = 0; i < 5; i++) await r2.put(folder(id) + i, id);
    keys.add("computer-agents:" + id);
    keys.add("computer-agents:" + id + ":local");
  }
  const other = d1.prepare("SELECT * FROM user WHERE id='abcd'").get();
  const keep = [...r2.objects].filter(([key]) => key.includes("/abcd/"));
  const done = vi.fn(async () => {});
  const ports: AccountRemovalPorts = {
    userId,
    env: {
      DB: binding,
      R2: r2,
      KV: {
        list: async ({ prefix }: { prefix: string }) => ({
          keys: [...keys].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
          list_complete: true,
        }),
        delete: async (key: string) => void keys.delete(key),
      },
    } as unknown as AccountRemovalPorts["env"],
    now: () => dates.deleteAt,
    stop: done,
    endConnections: done,
    relay: () => ({ eraseForAccount: done }),
    deleteDownloads: done,
    destroyHub: done,
    objects: () => [],
    saveObjects: () => {},
    composioHook: () => null,
    bot: vi.fn(),
    group: vi.fn(),
    channel: vi.fn(),
    deleteBot: vi.fn(),
  };
  const removal = new AccountRemoval(ports);
  await expect(removal.run("remove-files", { ...dates, deleteAt: 1 }, 0)).rejects.toThrow();
  expect(r2.objects.size).toBe(60);
  for (const step of ACCOUNT_REMOVE_STEPS) {
    if (step === "remove-files" || step === "remove-keys" || step === "remove-rows") {
      const offline = () => {
        throw new Error("offline");
      };
      const fail =
        step === "remove-files"
          ? vi.spyOn(r2, "delete").mockImplementationOnce(offline)
          : step === "remove-keys"
            ? vi.spyOn(ports.env.KV, "delete").mockImplementationOnce(offline)
            : vi.spyOn(binding, "prepare").mockImplementationOnce(offline);
      await expect(removal.run(step, dates, 0)).rejects.toThrow("offline");
      fail.mockRestore();
    }
    if (step === "remove-hub") {
      done.mockRejectedValueOnce(new Error("alarm lost"));
      await expect(removal.run(step, dates, 0)).rejects.toThrow("alarm lost");
      expect(d1.prepare("SELECT user_id FROM pending_hub_removal").all()).toEqual([{ user_id: userId }]);
    }
    let complete = false;
    for (let i = 0; i < 10 && !complete; i++) complete = await new AccountRemoval(ports).run(step, dates, 1);
    expect(complete, step).toBe(true);
  }
  expect(d1.prepare("SELECT * FROM user").all()).toEqual([other]);
  expect(d1.prepare("SELECT user_id FROM pending_hub_removal").all()).toEqual([]);
  expect([...r2.objects]).toEqual(keep);
  expect([...keys]).toEqual(["computer-agents:abcd", "computer-agents:abcd:local"]);
});
