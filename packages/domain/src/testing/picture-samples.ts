/** Tests only: small generated pictures with metadata. The place is a point in the ocean, and no real photo is here. */

type Part = string | readonly number[] | Uint8Array;
export const bytesOf = (...parts: Part[]): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : [...p])));
const big = (n: number, size = 4) => Array.from({ length: size }, (_, i) => (n >>> (8 * (size - 1 - i))) & 0xff);
const little = (n: number) => big(n).reverse();

/** These strings are in each sample with a place. */
export const PLACE = "PLACE-CANARY";
/** The latitude 12° 34' 56" as three Exif fractions. */
export const LATITUDE = [12, 34, 56].flatMap((n) => [...big(n), ...big(1)]);

/** Exif data with an orientation, a camera, and a GPS list with a latitude. */
export function placeExif(orientation: number): Uint8Array {
  const entry = (tag: number, type: number, count: number, value: readonly number[]) => [
    ...big(tag, 2),
    ...big(type, 2),
    ...big(count),
    ...value,
  ];
  const camera = PLACE + "\0\0\0\0";
  // The first list is at 8 and has 3 entries. Then the camera (16 bytes), and the GPS list with 2 entries.
  const cameraAt = 8 + 2 + 3 * 12 + 4;
  const gpsAt = cameraAt + 16;
  const latitudeAt = gpsAt + 2 + 2 * 12 + 4;
  return bytesOf(
    "MM",
    [0, 42, ...big(8), 0, 3],
    entry(0x010f, 2, 16, big(cameraAt)),
    entry(0x0112, 3, 1, [0, orientation, 0, 0]),
    entry(0x8825, 4, 1, big(gpsAt)),
    big(0),
    camera,
    [0, 2],
    entry(1, 2, 2, [78, 0, 0, 0]),
    entry(2, 5, 3, big(latitudeAt)),
    big(0),
    LATITUDE,
  );
}
export const PLACE_XMP = `<x:xmpmeta><exif:GPSLatitude>12,34.9N</exif:GPSLatitude>${PLACE}</x:xmpmeta>`;

const segment = (marker: number, ...parts: Part[]) => {
  const data = bytesOf(...parts);
  return bytesOf([0xff, marker], big(data.length + 2, 2), data);
};
/** The start of a JPEG file. Put it in place of the first two bytes of a real one to add a place. */
export const jpegPlace = (orientation: number) =>
  bytesOf(
    [0xff, 0xd8],
    segment(0xe1, "Exif\0\0", placeExif(orientation)),
    segment(0xe1, "http://ns.adobe.com/xap/1.0/\0", PLACE_XMP),
    segment(0xed, "Photoshop 3.0\0", PLACE),
    segment(0xfe, PLACE),
  );

/** 640 × 480 in the frame. Its scan has FF 00 and a restart marker. A second picture comes after the end. */
export function jpegSample(orientation = 6): Uint8Array<ArrayBuffer> {
  const start = jpegPlace(orientation);
  return bytesOf(
    start,
    segment(0xe0, "JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0]),
    segment(0xe2, "ICC_PROFILE\0", [1, 1], "COLORS"),
    segment(0xe2, "MPF\0", PLACE),
    segment(0xdb, [0, 1, 2, 3]),
    segment(0xc2, [8, 0x01, 0xe0, 0x02, 0x80, 1, 1, 0x11, 0]),
    segment(0xda, [1, 1, 0, 0, 0, 0]),
    [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4],
    // Between two scans.
    segment(0xe1, "Exif\0\0", placeExif(orientation)),
    segment(0xda, [1, 1, 0, 0, 0, 0]),
    [5, 6],
    [0xff, 0xd9],
    start,
    "ftypmp42",
    PLACE,
  );
}

const pngChunk = (type: string, ...parts: Part[]) => {
  const data = bytesOf(...parts);
  // The checksum is not correct. Only the tests of `eXIf` need a correct one.
  return bytesOf(big(data.length), type, data, [0, 0, 0, 0]);
};
export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The parts of a PNG with a place. They go after IHDR (33 bytes). */
export const pngPlace = (orientation: number) =>
  bytesOf(
    pngChunk("eXIf", placeExif(orientation)),
    pngChunk("tEXt", "Comment\0", PLACE),
    pngChunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0", PLACE_XMP),
    pngChunk("zzZz", PLACE),
  );
export const pngSample = (orientation = 6) =>
  bytesOf(
    PNG_SIGNATURE,
    pngChunk("IHDR", [0, 0, 4, 0], [0, 0, 3, 0], [8, 6, 0, 0, 0]),
    pngPlace(orientation),
    pngChunk("gAMA", [0, 0, 1, 2]),
    pngChunk("IDAT", "PIXELS"),
    pngChunk("IEND"),
    PLACE,
  );

export const webpChunk = (type: string, ...parts: Part[]) => {
  const data = bytesOf(...parts);
  return bytesOf(type, little(data.length), data, data.length % 2 ? [0] : []);
};
export const webpFile = (...chunks: Uint8Array[]) => {
  const body = bytesOf("WEBP", ...chunks);
  return bytesOf("RIFF", little(body.length), body);
};
/** 300 × 200, with one still picture and one frame of an animation. The flags say Exif, XMP, and a color profile. */
export const webpSample = (orientation = 6) =>
  bytesOf(
    webpFile(
      webpChunk("VP8X", [0x2c, 0, 0, 0, 0x2b, 1, 0, 199, 0, 0]),
      webpChunk("ICCP", "COLORS!"),
      webpChunk("ANMF", new Uint8Array(16), webpChunk("VP8L", "FRAME"), webpChunk("XMP ", PLACE)),
      webpChunk("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x2c, 1, 200, 0], "PIXELS"),
      webpChunk("EXIF", "Exif\0\0", placeExif(orientation)),
      webpChunk("XMP ", PLACE_XMP),
      webpChunk("ZZZZ", PLACE),
    ),
    PLACE,
  );

export const hasBytes = (all: Uint8Array, part: Part) =>
  String.fromCharCode(...all).includes(String.fromCharCode(...bytesOf(part)));
/** True: the file has a place in one of the forms above. */
export const hasPlace = (all: Uint8Array) =>
  [PLACE, "GPSLatitude", LATITUDE, [0x88, 0x25]].some((part) => hasBytes(all, part));
