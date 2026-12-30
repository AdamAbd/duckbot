import { inflateSync } from "fflate";
import type { SkillUpload } from "@duckbot/domain";
import { crc32 } from "../data-download/zip";
import { SKILL_LIMITS, SkillSourceError, makeReview } from "./github";

const { maxFiles, maxFileBytes, maxTotalBytes } = SKILL_LIMITS;
function refuse(reason = "Choose a valid .zip file without encryption."): never {
  throw new SkillSourceError(reason, 400);
}
function checkPath(path: string) {
  if (
    new TextEncoder().encode(path).length > 300 ||
    /[\\:]/.test(path) ||
    Array.from(path).some((c) => c.charCodeAt(0) < 32) ||
    path.split("/").some((p) => !p || p === "." || p === ".." || p === "__proto__")
  )
    refuse("Keep each path inside the Skill folder.");
}
function decode(data: string) {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}

type Entry = { path: string; size: number; read: () => Uint8Array };
/** Read ZIP metadata before inflation. A filename alone cannot distinguish a link from a file. */
function* archive(bytes: Uint8Array): Generator<Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const name = (i: number, n: number) =>
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(i, i + n));
  let end = bytes.length - 22;
  while (end >= 0 && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < 0 || u32(end + 4) !== 0 || u16(end + 8) !== u16(end + 10)) refuse();
  const start = u32(end + 16);
  if (start + u32(end + 12) !== end) refuse();
  let i = start;
  for (let n = u16(end + 10); n > 0; n--) {
    if (u32(i) !== 0x02014b50) refuse();
    const flags = u16(i + 8),
      method = u16(i + 10),
      crc = u32(i + 16),
      packed = u32(i + 20),
      size = u32(i + 24);
    const length = u16(i + 28),
      attrs = u32(i + 38),
      local = u32(i + 42);
    const path = name(i + 46, length);
    const dir = path.endsWith("/");
    const kind = attrs >>> 28;
    if ((kind !== 0 && kind !== (dir ? 4 : 8)) || attrs & 0x400)
      refuse("Remove links and special files from this Skill.");
    if (
      flags & 1 ||
      (method !== 0 && method !== 8) ||
      u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags ||
      u16(local + 8) !== method ||
      u16(local + 26) !== length ||
      name(local + 30, length) !== path
    )
      refuse();
    const offset = local + 30 + length + u16(local + 28);
    if (offset + packed > start) refuse();
    i += 46 + length + u16(i + 30) + u16(i + 32);
    if (dir) {
      checkPath(path.slice(0, -1));
      if (size) refuse();
      continue;
    }
    yield {
      path,
      size,
      read: () => {
        const raw = bytes.subarray(offset, offset + packed);
        // The extra byte detects a false size even when inflateSync truncates its output.
        const out = method === 0 ? raw : inflateSync(raw, { out: new Uint8Array(size + 1) });
        if (out.length !== size || crc32(out) !== crc)
          refuse("The .zip file has incorrect file sizes or damaged data.");
        return out;
      },
    };
  }
  if (i !== end) refuse();
}
function* entries(input: SkillUpload): Generator<Entry> {
  if ("zip" in input) yield* archive(decode(input.zip));
  else
    for (const { path, data } of input.files) {
      const bytes = decode(data);
      yield { path, size: bytes.length, read: () => bytes };
    }
}
export async function reviewUpload(input: SkillUpload) {
  const files = new Map<string, Uint8Array>();
  let total = 0;
  try {
    for (const entry of entries(input)) {
      checkPath(entry.path);
      if (files.has(entry.path)) refuse("Remove duplicate file paths.");
      if (files.size >= maxFiles) refuse("Choose up to 50 files.");
      if (entry.size > maxFileBytes) refuse("Each file must be 256 KB or smaller.");
      total += entry.size;
      if (total > maxTotalBytes) refuse("Choose a Skill up to 1 MB.");
      files.set(entry.path, entry.read());
    }
  } catch (error) {
    if (error instanceof SkillSourceError) throw error;
    refuse();
  }
  const paths = [...files.keys()].sort();
  const root = paths[0]?.split("/")[0] + "/";
  const prefix = paths.every((p) => p.startsWith(root)) ? root : "";
  if (!files.has(prefix + "SKILL.md"))
    refuse("No SKILL.md. Add a SKILL.md file with the steps, then choose the files again.");
  const normalized = new Map<string, Uint8Array>();
  for (const path of paths) {
    const rel = path.slice(prefix.length);
    if ([...normalized.keys()].some((file) => rel.startsWith(file + "/"))) refuse("Remove duplicate file paths.");
    normalized.set(rel, files.get(path)!);
  }
  const payload = makeReview(
    normalized,
    { source: "upload", repo: "Upload", path: "", ref: null, commitSha: "" },
    "Uploaded Skill",
  );
  // Sort paths before hashing. Match the 40-character version field of installed Skills.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload.files)));
  payload.review.commitSha = Array.from(new Uint8Array(digest, 0, 20), (b) => b.toString(16).padStart(2, "0")).join("");
  return payload;
}
