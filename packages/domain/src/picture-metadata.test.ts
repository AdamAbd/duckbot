import { describe, expect, it } from "vite-plus/test";
import { pictureInfo } from "./picture-info";
import { withoutMetadata } from "./picture-metadata";
import {
  bytesOf,
  hasBytes,
  hasPlace,
  jpegSample,
  PLACE,
  pngSample,
  webpChunk,
  webpFile,
  webpSample,
} from "./testing/picture-samples";

const SAMPLES = [
  ["PNG", "image/png", pngSample],
  ["JPEG", "image/jpeg", jpegSample],
  ["WebP", "image/webp", webpSample],
] as const;

/** The checksum of a PNG part, one bit at a time. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

describe.each(SAMPLES)("%s", (_name, mime, sample) => {
  it("loses the place in Exif, XMP, comments, unknown parts, and after the end", () => {
    const before = sample();
    expect(hasPlace(before)).toBe(true);
    const clean = withoutMetadata(before)!;
    expect(clean.mime).toBe(mime);
    expect(hasPlace(clean.bytes)).toBe(false);
    // The second pass finds nothing to remove.
    expect(withoutMetadata(clean.bytes)!.bytes).toEqual(clean.bytes);
  });

  it("keeps the size, and refuses a file that stops too early", () => {
    const before = sample();
    expect(pictureInfo(withoutMetadata(before)!.bytes)).toEqual(pictureInfo(before));
    for (let end = 0; end < before.length; end += 1) {
      const cut = withoutMetadata(before.subarray(0, end));
      if (cut) expect(hasPlace(cut.bytes)).toBe(false);
    }
    expect(withoutMetadata(before.subarray(0, 60))).toBeNull();
  });
});

it("a JPEG keeps its orientation, scans, tables, and colors", () => {
  const { bytes } = withoutMetadata(jpegSample(6))!;
  expect(pictureInfo(bytes)).toEqual({ mime: "image/jpeg", width: 480, height: 640 });
  for (const part of [
    "JFIF\0",
    "ICC_PROFILE\0",
    "COLORS",
    [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xda],
    [5, 6, 0xff, 0xd9],
  ])
    expect(hasBytes(bytes, part)).toBe(true);
  // JFIF is directly after the start, then Exif.
  expect([...bytes.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
  expect(hasBytes(withoutMetadata(jpegSample(1))!.bytes, "Exif")).toBe(false);
  // A wrong orientation is not copied.
  expect(hasBytes(withoutMetadata(jpegSample(99))!.bytes, "Exif")).toBe(false);
});

it("a PNG keeps its orientation with a correct checksum", () => {
  const { bytes } = withoutMetadata(pngSample(6))!;
  for (const part of ["gAMA", "PIXELS"]) expect(hasBytes(bytes, part)).toBe(true);
  const at = String.fromCharCode(...bytes).indexOf("eXIf");
  const view = new DataView(bytes.buffer);
  const end = at + 4 + view.getUint32(at - 4);
  expect(view.getUint32(end)).toBe(crc32(bytes.subarray(at, end)));
  expect(hasBytes(withoutMetadata(pngSample(1))!.bytes, "eXIf")).toBe(false);
});

it("a WebP says in its header what it has", () => {
  const flags = (orientation: number) => withoutMetadata(webpSample(orientation))!.bytes[20];
  // 20: color profile. 08: Exif. 04: XMP.
  expect([flags(6), flags(1)]).toEqual([0x28, 0x20]);
  const { bytes } = withoutMetadata(webpSample())!;
  for (const part of ["COLORS!", "FRAME", "PIXELS"]) expect(hasBytes(bytes, part)).toBe(true);
  expect(new DataView(bytes.buffer).getUint32(4, true)).toBe(bytes.length - 8);
  // The simple format has no place for Exif.
  const picture = webpChunk("VP8L", [0x2f, 0x2b, 0xc1, 0x31, 0, 0, 0, 0, 0, 0]);
  expect(withoutMetadata(webpFile(picture, webpChunk("EXIF", PLACE)))!.bytes).toEqual(webpFile(picture));
});

it("refuses other content", () => {
  for (const text of ["", "GIF89a", "<svg xmlns='http://www.w3.org/2000/svg'/>", "<html></html>", "%PDF-1.7"])
    expect(withoutMetadata(bytesOf(text))).toBeNull();
});
