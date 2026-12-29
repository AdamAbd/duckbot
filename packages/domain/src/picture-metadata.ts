import { exifOrientation, pictureInfo, type PictureInfo } from "./picture-info";

/**
 * Removes what a picture says about its place, its time, and its camera (Exif, XMP, IPTC, comments). Each format has a
 * list of the parts that stay, so an unknown part goes away. The pixels do not change. The color profile and the
 * orientation stay.
 */

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const text = (value: string) => Uint8Array.from(value, (c) => c.charCodeAt(0));

function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

function uint32(value: number, little = false): Uint8Array {
  const bytes = new Uint8Array(4);
  viewOf(bytes).setUint32(0, value, little);
  return bytes;
}

/** Exif data with only the orientation. `null`: the picture shows as it is. */
function orientationOnly(orientation: number | undefined): Uint8Array | null {
  if (!orientation || orientation < 2 || orientation > 8) return null;
  return Uint8Array.from([77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
}

// ------------------------------------------------------------------------ PNG

const PNG_PARTS = new Set(
  "IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT pHYs acTL fcTL fdAT".split(" "),
);

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function cleanPng(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const view = viewOf(bytes);
  const parts = [bytes.subarray(0, 8)];
  let orientation: number | undefined;
  let hasData = false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) return null;
    const type = ascii(bytes, at + 4, 4);
    if (type === "eXIf") orientation ??= exifOrientation(view, at + 8, end - 4);
    if (type === "IDAT") hasData = true;
    if (PNG_PARTS.has(type)) parts.push(bytes.subarray(at, end));
    // Nothing after the end belongs to the picture.
    if (type === "IEND") {
      if (!hasData) return null;
      const exif = orientationOnly(orientation);
      if (exif) {
        const body = join([text("eXIf"), exif]);
        // After the signature and IHDR.
        parts.splice(2, 0, uint32(exif.length), body, uint32(crc32(body)));
      }
      return join(parts);
    }
    at = end;
  }
  return null;
}

// ----------------------------------------------------------------------- JPEG

/** The tables, the frames, the scans, JFIF, the color profile, and the color model of Adobe. */
function staysInJpeg(bytes: Uint8Array, marker: number, start: number): boolean {
  if (marker === 0xe0) return ascii(bytes, start, 5) === "JFIF\0";
  if (marker === 0xe2) return ascii(bytes, start, 12) === "ICC_PROFILE\0";
  if (marker === 0xee) return ascii(bytes, start, 5) === "Adobe";
  return marker >= 0xc0 && marker <= 0xdf;
}

function cleanJpeg(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const view = viewOf(bytes);
  const parts: Uint8Array[] = [];
  let orientation: number | undefined;
  let hasData = false;
  let at = 2;
  // Until the end marker. A phone can put a second picture or a video after it, with its own place.
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) break;
    if (at + 4 > bytes.length) return null;
    const start = at + 4;
    let end = at + 2 + view.getUint16(at + 2);
    if (end < start || end > bytes.length) return null;
    if (marker === 0xe1) orientation = exifOrientation(view, start, end) ?? orientation;
    if (marker === 0xda) {
      hasData = true;
      // The data of the scan. FF 00 is a byte of the data, and D0 to D7 are in the data.
      while (end < bytes.length) {
        const next = bytes[end + 1];
        if (bytes[end] === 0xff && next !== 0 && next !== 0xff && !(next! >= 0xd0 && next! <= 0xd7)) break;
        end += 1;
      }
    }
    if (staysInJpeg(bytes, marker, start)) parts.push(bytes.subarray(at, end));
    at = end;
  }
  if (!hasData) return null;
  const tiff = orientationOnly(orientation);
  // JFIF must be first, and Exif comes after it.
  const first = parts[0]?.[1] === 0xe0 ? 1 : 0;
  if (tiff) parts.splice(first, 0, Uint8Array.from([0xff, 0xe1, 0, 8 + tiff.length]), text("Exif\0\0"), tiff);
  return join([Uint8Array.of(0xff, 0xd8), ...parts, Uint8Array.of(0xff, 0xd9)]);
}

// ----------------------------------------------------------------------- WebP

const WEBP_PARTS = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF", "ICCP"]);
const FRAME_PARTS = new Set(["VP8 ", "VP8L", "ALPH"]);
const HAS_EXIF = 0x08;
const HAS_XMP = 0x04;

/** `null`: the content stops too early. */
function webpParts(bytes: Uint8Array, start: number): { type: string; data: Uint8Array }[] | null {
  const view = viewOf(bytes);
  const parts = [];
  let at = start;
  while (at + 8 <= bytes.length) {
    const end = at + 8 + view.getUint32(at + 4, true);
    if (end > bytes.length) return null;
    parts.push({ type: ascii(bytes, at, 4), data: bytes.subarray(at + 8, end) });
    at = end + (end % 2 === start % 2 ? 0 : 1);
  }
  return parts;
}

const webpPart = (type: string, data: Uint8Array) =>
  join([text(type), uint32(data.length, true), data, new Uint8Array(data.length % 2)]);

function cleanWebp(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  // The header has the length of the picture. Data after it does not belong to the picture.
  const all = webpParts(bytes.subarray(0, 8 + viewOf(bytes).getUint32(4, true)), 12);
  if (!all?.some(({ type }) => type === "VP8 " || type === "VP8L" || type === "ANMF")) return null;
  const exif = all.find(({ type }) => type === "EXIF")?.data;
  // Only the extended format (VP8X) can have an orientation.
  const tiff = exif && all[0]!.type === "VP8X" ? orientationOnly(exifOrientation(viewOf(exif), 0, exif.length)) : null;
  const parts: Uint8Array[] = [];
  for (const { type, data } of all) {
    if (!WEBP_PARTS.has(type)) continue;
    if (type === "VP8X") {
      if (data.length < 10) return null;
      const header = data.slice();
      header[0] = (header[0]! & ~(HAS_EXIF | HAS_XMP)) | (tiff ? HAS_EXIF : 0);
      parts.push(webpPart(type, header));
    } else if (type === "ANMF") {
      const inside = data.length < 16 ? null : webpParts(data, 16);
      if (!inside) return null;
      const frame = inside.filter((p) => FRAME_PARTS.has(p.type)).map((p) => webpPart(p.type, p.data));
      parts.push(webpPart(type, join([data.subarray(0, 16), ...frame])));
    } else parts.push(webpPart(type, data));
  }
  if (tiff) parts.push(webpPart("EXIF", tiff));
  const body = join([text("WEBP"), ...parts]);
  return join([text("RIFF"), uint32(body.length, true), body]);
}

/** The picture without its metadata. `null`: not a complete PNG, JPEG, or WebP picture. */
export function withoutMetadata(
  bytes: Uint8Array,
): { bytes: Uint8Array<ArrayBuffer>; mime: PictureInfo["mime"] } | null {
  const mime = pictureInfo(bytes)?.mime;
  if (!mime) return null;
  const clean = { "image/png": cleanPng, "image/jpeg": cleanJpeg, "image/webp": cleanWebp }[mime](bytes);
  return clean && { bytes: clean, mime };
}
