import { expect, it, vi } from "vite-plus/test";
import { FakeR2 } from "../../../../../packages/harness/src/testing/fake-r2";
import { createArchive, checked, verify, type Part } from "./archive";

const identity = { installationId: "duckbot-0123456789ab", release: "1.2.3", migration: "0029", day: "2027-01-02" };
async function* source(): AsyncGenerator<Part> {
  for (let i = 0; i < 5; i++) yield { store: "BotAgent", name: "messages", rows: [{ id: i }] };
  yield { store: "R2", name: "reports/a", offset: 0, size: 2, data: new Uint8Array([1, 2]) };
}
it("reads the written copy and counts each record", async () => {
  const bucket = new FakeR2();
  const copy = await createArchive(bucket as never, identity, source());
  expect(copy.counts).toEqual({ "BotAgent/messages": 5, R2: 1 });
  const restored: Part[] = [];
  await verify(bucket as never, copy, (p) => {
    restored.push(p);
  });
  const expected: Part[] = [];
  for await (const part of source()) expected.push(part);
  expect(restored).toEqual(expected);
});
it.each(["changed", "missing", "extra"])("rejects a %s part before publication", async (fault) => {
  const bucket = new FakeR2();
  let changed = false;
  bucket.before = (op) => {
    if (changed || !op.startsWith("get ")) return;
    changed = true;
    const [key, value] = [...bucket.objects][0]!;
    if (fault === "missing") bucket.objects.delete(key);
    if (fault === "extra") bucket.objects.set(key + "x", value);
    if (fault === "changed") value.bytes[10] = 32;
  };
  await expect(createArchive(bucket as never, identity, source())).rejects.toThrow();
  expect(await checked(bucket as never, identity.installationId)).toEqual([]);
});
it("retains seven checked copies only within this installation", async () => {
  const bucket = new FakeR2();
  const other = await createArchive(bucket as never, { ...identity, installationId: "duckbot-000000000000" }, source());
  for (let i = 0; i < 9; i++) await createArchive(bucket as never, identity, source());
  expect(await checked(bucket as never, identity.installationId)).toHaveLength(7);
  await verify(bucket as never, other);
});
it("removes old and unfinished parts, also when an old copy is damaged", async () => {
  let now = 1_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now++);
  const bucket = new FakeR2();
  const parts = "v1/" + identity.installationId + "/parts/";
  const first = await createArchive(bucket as never, identity, source());
  bucket.objects.delete(parts + first.id + "/0000000000");
  await bucket.put(parts + crypto.randomUUID() + "/0000000000", "left by a crash");
  for (let i = 0; i < 8; i++) await createArchive(bucket as never, identity, source());
  const copies = await checked(bucket as never, identity.installationId);
  expect(copies).toHaveLength(7);
  expect(copies.map((copy) => copy.id)).not.toContain(first.id);
  const ids = [...bucket.objects.keys()].filter((key) => key.startsWith(parts)).map((key) => key.split("/")[3]);
  expect(new Set(ids)).toEqual(new Set(copies.map((copy) => copy.id)));
  clock.mockRestore();
});

it("checks the bytes of each file range and the counts in the manifest", async () => {
  const bucket = new FakeR2();
  const copy = await createArchive(bucket as never, identity, source());
  await expect(verify(bucket as never, { ...copy, counts: { ...copy.counts, R2: 2 } })).rejects.toThrow();
  const file = [...bucket.objects].find(([key]) => key.endsWith("/0000000001"))![1].bytes;
  const header = JSON.parse(new TextDecoder().decode(file.slice(0, file.indexOf(10))));
  expect(header.sha256).toBe("a12871fee210fb8619291eaea194581cbd2531e4b23759d225f6806923f63222");
  file[file.length - 1] = 3;
  await expect(verify(bucket as never, copy)).rejects.toThrow();
});
