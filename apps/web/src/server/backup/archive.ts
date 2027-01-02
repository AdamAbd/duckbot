import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

export type Part =
  | { store: string; name: string; rows: Record<string, unknown>[] }
  | {
      store: "R2";
      name: string;
      offset: number;
      size: number;
      data: Uint8Array;
      metadata?: R2HTTPMetadata;
      custom?: Record<string, string>;
    };

type Identity = { installationId: string; release: string; migration: string; day: string };
type Manifest = Identity & {
  format: 1;
  id: string;
  created: number;
  parts: number;
  digest: string;
  counts: Record<string, number>;
  uncertainActions: "reconcile";
};
const root = (installation: string) => "v1/" + installation + "/";
const prefix = (m: Manifest) => root(m.installationId) + "parts/" + m.id + "/";
const marker = (m: Manifest) => root(m.installationId) + "checked/" + m.id;
const numberKey = (n: number) => String(n).padStart(10, "0");
function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error("The backup does not match.");
}

async function* keys(bucket: R2Bucket, path: string) {
  let startAfter: string | undefined;
  for (;;) {
    const page = await bucket.list({ prefix: path, startAfter, limit: 500 });
    for (const { key } of page.objects) {
      startAfter = key;
      yield key;
    }
    if (!page.truncated) return;
    requireMatch(page.objects.length);
  }
}
async function read(bucket: R2Bucket, key: string, limit: number) {
  const object = await bucket.get(key);
  requireMatch(object && object.size <= limit);
  return Buffer.from(await object.arrayBuffer());
}

function digestPart(previous: string, bytes: Uint8Array) {
  return createHash("sha256").update(previous).update(bytes).digest("hex");
}

// A file range has a single JSON header, one newline and the unmodified bytes.
// Database pages are JSON arrays. No full file or history enters memory.
function decode(raw: Buffer): Part[] {
  if (raw[0] === 91) return JSON.parse(raw.toString());
  const end = raw.indexOf(10);
  requireMatch(end > 0);
  const header = JSON.parse(raw.subarray(0, end).toString());
  const data = new Uint8Array(raw.buffer, raw.byteOffset + end + 1, raw.length - end - 1);
  requireMatch(header.store === "R2" && data.length === header.length);
  requireMatch(header.sha256 === digestPart("", data));
  delete header.sha256;
  delete header.length;
  return [{ ...header, data }];
}

export async function checked(bucket: R2Bucket, installation: string) {
  const copies: Manifest[] = [];
  const path = root(installation) + "checked/";
  for await (const key of keys(bucket, path)) {
    if (!/^[a-f0-9-]{36}$/.test(key.slice(path.length))) continue;
    const m: Manifest = JSON.parse((await read(bucket, key, 1024 * 1024)).toString());
    requireMatch(
      m.format === 1 &&
        m.installationId === installation &&
        key === marker(m) &&
        Number.isSafeInteger(m.parts) &&
        m.parts > 0,
    );
    copies.push(m);
  }
  return copies.sort((a, b) => b.created - a.created);
}
// Keep seven checked copies. Also remove the parts of a copy that a crash left without a marker.
async function prune(bucket: R2Bucket, installation: string) {
  const copies = await checked(bucket, installation);
  for (const old of copies.slice(7)) await bucket.delete(marker(old));
  const keep = new Set(copies.slice(0, 7).map((m) => m.id));
  const path = root(installation) + "parts/";
  let old: string[] = [];
  for await (const key of keys(bucket, path)) {
    if (keep.has(key.slice(path.length).split("/")[0]!)) continue;
    old.push(key);
    if (old.length === 500) {
      await bucket.delete(old);
      old = [];
    }
  }
  if (old.length) await bucket.delete(old);
}
function count(counts: Record<string, number>, part: Part) {
  const key = "rows" in part ? part.store + "/" + part.name : "R2";
  counts[key] = (counts[key] ?? 0) + ("rows" in part ? part.rows.length : Number(part.offset === 0));
}
export async function verify(bucket: R2Bucket, m: Manifest, load?: (part: Part) => void | Promise<void>) {
  const counts: Record<string, number> = {};
  let index = 0,
    digest = "";
  for await (const key of keys(bucket, prefix(m))) {
    requireMatch(index < m.parts && key === prefix(m) + numberKey(index++));
    const raw = await read(bucket, key, 16 * 1024 * 1024);
    digest = digestPart(digest, raw);
    const parts = decode(raw);
    for (const part of parts) {
      count(counts, part);
      await load?.(part);
    }
  }
  let found = 0;
  for await (const key of keys(bucket, prefix(m))) requireMatch(key === prefix(m) + numberKey(found++));
  requireMatch(found === index);
  requireMatch(index === m.parts && digest === m.digest && JSON.stringify(counts) === JSON.stringify(m.counts));
}

export async function createArchive(
  bucket: R2Bucket,
  identity: Identity,
  source: AsyncIterable<Part>,
  validate = async () => {},
) {
  const m: Manifest = {
    ...identity,
    format: 1,
    id: crypto.randomUUID(),
    created: Date.now(),
    parts: 0,
    digest: "",
    counts: {},
    uncertainActions: "reconcile",
  };
  await prune(bucket, m.installationId);
  let batch: string[] = [];
  let size = 0;
  async function write(raw: Buffer) {
    m.digest = digestPart(m.digest, raw);
    await bucket.put(prefix(m) + numberKey(m.parts++), raw);
  }
  async function flush() {
    if (!batch.length) return;
    const raw = "[" + batch.join(",") + "]";
    batch = [];
    size = 0;
    await write(Buffer.from(raw));
  }
  try {
    for await (const part of source) {
      count(m.counts, part);
      if (!("rows" in part)) {
        await flush();
        const { data, ...header } = part;
        await write(
          Buffer.concat([
            Buffer.from(JSON.stringify({ ...header, length: data.length, sha256: digestPart("", data) }) + "\n"),
            data,
          ]),
        );
        continue;
      }
      const text = JSON.stringify(part);
      if (size + text.length > 2_000_000) await flush();
      batch.push(text);
      size += text.length;
      if (size >= 2_000_000) await flush();
    }
    await flush();
    requireMatch(m.parts);
    await verify(bucket, m);
    await validate();
    const manifest = JSON.stringify(m);
    const staging = root(m.installationId) + "pending/" + m.id;
    await bucket.put(staging, manifest);
    requireMatch((await read(bucket, staging, 1024 * 1024)).toString() === manifest);
    await bucket.delete(staging);
  } catch (error) {
    for (let i = 0; i < m.parts; i++) await bucket.delete(prefix(m) + numberKey(i));
    throw error;
  }
  // A lost response to publication must never cause cleanup of a published copy.
  await validate();
  await bucket.put(marker(m), JSON.stringify(m));
  // The next backup prunes again, so a failure here does not fail a published copy.
  await prune(bucket, m.installationId).catch(() => {});
  return m;
}
