import type { ChatFile } from "./chat-files";

export interface PictureInfo {
  mime: Extract<ChatFile["mime"], `image/${string}`>;
  /** The size as the picture shows, also when the camera saved it on its side. */
  width: number;
  height: number;
}

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));

/**
 * 1 to 8, and 5 to 8 is a picture on its side. `undefined`: no orientation. The data starts with `Exif` in a JPEG, and
 * can start without it in a PNG and a WebP.
 */
export function exifOrientation(view: DataView, at: number, end: number): number | undefined {
  if (at + 8 > end) return undefined;
  const tiff = view.getUint32(at) === 0x45786966 ? at + 6 : at;
  const order = tiff + 8 > end ? 0 : view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return undefined;
  const little = order === 0x4949;
  const list = tiff + view.getUint32(tiff + 4, little);
  if (list + 2 > end) return undefined;
  const count = view.getUint16(list, little);
  for (let i = 0; i < count; i += 1) {
    const entry = list + 2 + i * 12;
    if (entry + 12 > end) break;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return undefined;
}

function jpegSize(view: DataView): [number, number] | null {
  let orientation = 1;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    // A fill byte.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const start = at + 4;
    const end = at + 2 + view.getUint16(at + 2);
    if (end < start || end > view.byteLength) return null;
    // The start of a frame. C4, C8 and CC are tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (start + 5 > end) return null;
      const [height, width] = [view.getUint16(start + 1), view.getUint16(start + 3)];
      return orientation >= 5 ? [height, width] : [width, height];
    }
    // The picture data starts, and no frame came before it.
    if (marker === 0xda) return null;
    // XMP uses the same marker, and often comes after Exif.
    if (marker === 0xe1) orientation = exifOrientation(view, start, end) ?? orientation;
    at = end;
  }
  return null;
}

function webpSize(bytes: Uint8Array, view: DataView): [number, number] | null {
  if (bytes.length < 30) return null;
  const uint24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  switch (ascii(bytes, 12, 4)) {
    case "VP8X":
      return [uint24(24) + 1, uint24(27) + 1];
    case "VP8L": {
      const bits = view.getUint32(21, true);
      return view.getUint8(20) === 0x2f ? [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1] : null;
    }
    case "VP8 ":
      return uint24(23) === 0x2a019d ? [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff] : null;
    default:
      return null;
  }
}

/** The type and the size of a picture from its own bytes. `null`: not a PNG, JPEG, or WebP picture. */
export function pictureInfo(bytes: Uint8Array): PictureInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let mime: PictureInfo["mime"];
  let size: [number, number] | null = null;
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    mime = "image/png";
    if (ascii(bytes, 12, 4) === "IHDR") size = [view.getUint32(16), view.getUint32(20)];
  } else if (bytes.length >= 4 && view.getUint16(0) === 0xffd8) {
    mime = "image/jpeg";
    size = jpegSize(view);
  } else if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    mime = "image/webp";
    size = webpSize(bytes, view);
  } else return null;
  return size && size[0] > 0 && size[1] > 0 ? { mime, width: size[0], height: size[1] } : null;
}
