import { describe, expect, it } from "vite-plus/test";
import { unzip } from "../testing/unzip";
import { crc32, zipLayout, type ZipLayout } from "./zip";

const encode = (text: string) => new TextEncoder().encode(text);
const AT = new Date("2026-12-29T10:20:30Z");

function bytesOf(layout: ZipLayout, contents: Uint8Array[], step: number): Uint8Array {
  const out: Uint8Array[] = [];
  for (let at = 0; at < layout.size; at += step)
    for (const s of layout.slices(at, Math.min(layout.size, at + step)))
      out.push("bytes" in s ? s.bytes : contents[s.entry]!.subarray(s.offset, s.offset + s.length));
  return Uint8Array.from(Buffer.concat(out));
}

describe("ZIP layout", () => {
  it("has the standard checksum, also in pieces", () => {
    expect(crc32(encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(encode("6789"), crc32(encode("12345")))).toBe(0xcbf43926);
  });

  it("makes a file that opens, with the same bytes for each size of a range", () => {
    const files = { "README.txt": "Hello", "bots/ä 🦆/messages.json": "[]\n", empty: "" };
    const contents = Object.values(files).map(encode);
    const entries = Object.keys(files).map((path, i) => ({
      path,
      crc: crc32(contents[i]!),
      size: contents[i]!.length,
    }));
    const layout = zipLayout(entries, AT);
    const complete = bytesOf(layout, contents, layout.size);
    expect(complete).toHaveLength(layout.size);
    expect(unzip(complete)).toEqual(files);
    for (const step of [1, 7, 64]) expect(bytesOf(layout, contents, step)).toEqual(complete);
  });

  it("opens an empty file", () => {
    const layout = zipLayout([], AT);
    expect(unzip(bytesOf(layout, [], 100))).toEqual({});
  });

  it("uses ZIP64 for more than 65,535 entries", () => {
    const entries = Array.from({ length: 65_600 }, (_, i) => ({ path: `f${i}`, crc: 0, size: 0 }));
    const layout = zipLayout(entries, AT);
    expect(Object.keys(unzip(bytesOf(layout, [], layout.size)))).toHaveLength(65_600);
  });

  it("uses ZIP64 for a file of more than 4 GiB", () => {
    const GiB = 1024 ** 3;
    const entries = [0, 1, 2, 3, 4].map((i) => ({ path: `f${i}`, crc: i, size: GiB }));
    const layout = zipLayout(entries, AT);
    expect(layout.size).toBeGreaterThan(5 * GiB);
    // The end of the file: directory, ZIP64 records, and the last record that points to them.
    const tail = layout.slices(5 * GiB, layout.size).flatMap((s) => ("bytes" in s ? [Buffer.from(s.bytes)] : []));
    const end = Buffer.concat(tail);
    const start = layout.size - end.length;
    const locator = end.length - 22 - 20;
    expect(end.readUInt32LE(locator)).toBe(0x07064b50);
    const record = Number(end.readBigUInt64LE(locator + 8)) - start;
    expect(end.readUInt32LE(record)).toBe(0x06064b50);
    const directory = Number(end.readBigUInt64LE(record + 48)) - start;
    expect(end.readUInt32LE(directory)).toBe(0x02014b50);
    expect(end.readUInt32LE(end.length - 22 + 16)).toBe(0xffff_ffff);
    // The last entry starts after 4 GiB: its place is in the ZIP64 field.
    const last = end.lastIndexOf(Buffer.from("f4"), record);
    expect(end.readUInt16LE(last + 2)).toBe(1);
    const place = Number(end.readBigUInt64LE(last + 6));
    expect(layout.slices(place, place + 4)).toEqual([{ bytes: Uint8Array.of(0x50, 0x4b, 3, 4) }]);
  });

  it("refuses an entry of 4 GiB", () => {
    expect(() => zipLayout([{ path: "f", crc: 0, size: 2 ** 32 }], AT)).toThrow("too large");
  });
});
