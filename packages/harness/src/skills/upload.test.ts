import { zipSync, strToU8 } from "fflate";
import { it, expect } from "vite-plus/test";
import { toBase64 } from "./github";
import { reviewUpload } from "./upload";

const manifest = strToU8("---\nname: local\n---\nRead this.");
const folder = (text: string) =>
  reviewUpload({
    source: "upload",
    files: [
      { path: "SKILL.md", data: toBase64(manifest) },
      { path: "scripts/run.sh", data: btoa(text) },
    ],
  });
it("pins the same folder and zip to one version and changes it with the bytes", async () => {
  const first = await folder("# inert");
  const zip = zipSync({ "local/scripts/run.sh": strToU8("# inert"), "local/SKILL.md": manifest });
  const second = await reviewUpload({ source: "upload", zip: toBase64(zip) });
  expect(first.review).toMatchObject({ source: "upload", slug: "local", actionClasses: ["read", "execute"] });
  expect(first.review.commitSha).toBe(second.review.commitSha);
  expect((await folder("# changed")).review.commitSha).not.toBe(first.review.commitSha);
});
const uploadZip = (files: Record<string, Uint8Array>) =>
  reviewUpload({ source: "upload", zip: toBase64(zipSync(files)) });
it("rejects missing manifests, links and paths outside the folder", async () => {
  await expect(uploadZip({ "a.md": manifest })).rejects.toThrow("No SKILL.md");
  for (const path of ["../out", "/outside", "a/../out", "C:/win", "a\\b", "foo//file"]) {
    await expect(uploadZip({ "SKILL.md": manifest, [path]: manifest })).rejects.toThrow("inside");
  }
  const link = zipSync({ "SKILL.md": [manifest, { os: 3, attrs: 0xa1ff0000 }] });
  await expect(reviewUpload({ source: "upload", zip: toBase64(link) })).rejects.toThrow("links");
});
it("bounds file count, file size and total bytes after extraction", async () => {
  const full = new Uint8Array(256 * 1024);
  await expect(
    uploadZip({ "SKILL.md": manifest, ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => [i, manifest])) }),
  ).rejects.toThrow("50 files");
  await expect(uploadZip({ "SKILL.md": new Uint8Array(full.length + 1) })).rejects.toThrow("256 KB");
  await expect(uploadZip({ "SKILL.md": manifest, a: full, b: full, c: full, d: full })).rejects.toThrow("1 MB");
  const lie = zipSync({ "SKILL.md": new Uint8Array(full.length + 1) });
  const header = lie.length - 22 - 46 - 8;
  new DataView(lie.buffer).setUint32(header + 24, 1, true);
  await expect(reviewUpload({ source: "upload", zip: toBase64(lie) })).rejects.toThrow("incorrect");
});

it("accepts exactly 50 files with a total size of 1 MB", async () => {
  const full = new Uint8Array(256 * 1024);
  const files = {
    "SKILL.md": manifest,
    a: full,
    b: full,
    c: full,
    d: full.subarray(manifest.length),
    ...Object.fromEntries(Array.from({ length: 45 }, (_, i) => ["empty/" + i, new Uint8Array()])),
  };
  const result = await uploadZip(files);
  expect(result.review.files).toHaveLength(50);
  expect(result.review.files.reduce((sum, f) => sum + f.size, 0)).toBe(1024 * 1024);
});
