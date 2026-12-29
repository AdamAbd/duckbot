/**
 * The layout of a ZIP file whose content is already stored, with its sizes and checksums. Each byte of the file has a
 * fixed place, so any range can be made alone, again, and in any order. No compression: the ranges stay simple.
 */
export interface ZipEntry {
  path: string;
  crc: number;
  size: number;
}

/** A range of the file: bytes that are here, or a part of the content of one entry. */
export type ZipSlice = { bytes: Uint8Array } | { entry: number; offset: number; length: number };

const MAX_32 = 0xffff_ffff;
const MAX_16 = 0xffff;
/** File names in UTF-8. */
const FLAGS = 0x0800;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb8_8320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** CRC-32. `previous`: the result for the content before these bytes. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let c = ~previous;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** `2`: 16 bits, `4`: 32 bits, `8`: 64 bits. */
function record(...fields: Array<[size: 2 | 4 | 8, value: number]>): Uint8Array {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else if (size === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

function join(list: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(list.reduce((sum, b) => sum + b.length, 0));
  let at = 0;
  for (const bytes of list) {
    out.set(bytes, at);
    at += bytes.length;
  }
  return out;
}

export interface ZipLayout {
  size: number;
  slices(start: number, end: number): ZipSlice[];
}

/** An entry must be smaller than 4 GiB. The file can be larger, and can have more than 65,535 entries (ZIP64). */
export function zipLayout(entries: readonly ZipEntry[], at: Date): ZipLayout {
  const year = Math.max(1980, at.getUTCFullYear());
  const date = ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const segments: Array<{ start: number; end: number; bytes?: Uint8Array; entry?: number }> = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const add = (length: number, content: { bytes: Uint8Array } | { entry: number }) => {
    if (length > 0) segments.push({ start: offset, end: offset + length, ...content });
    offset += length;
  };

  entries.forEach(({ path, crc, size }, entry) => {
    if (size >= MAX_32) throw new Error("The ZIP entry is too large");
    const name = new TextEncoder().encode(path);
    const large = offset >= MAX_32;
    const common: Array<[2 | 4 | 8, number]> = [
      [2, FLAGS],
      [2, 0],
      [2, time],
      [2, date],
      [4, crc],
      [4, size],
      [4, size],
      [2, name.length],
    ];
    directory.push(
      record([4, 0x0201_4b50], [2, large ? 45 : 20], [2, large ? 45 : 20], ...common, [2, large ? 12 : 0], [2, 0]),
      record([2, 0], [2, 0], [4, 0], [4, large ? MAX_32 : offset]),
      name,
      ...(large ? [record([2, 1], [2, 8], [8, offset])] : []),
    );
    const header = join([record([4, 0x0403_4b50], [2, 20], ...common, [2, 0]), name]);
    add(header.length, { bytes: header });
    add(size, { entry });
  });

  const start = offset;
  const central = join(directory);
  add(central.length, { bytes: central });
  const count = entries.length;
  if (count >= MAX_16 || start >= MAX_32 || central.length >= MAX_32) {
    const end = offset;
    const zip64 = join([
      record([4, 0x0606_4b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count]),
      record([8, central.length], [8, start]),
      record([4, 0x0706_4b50], [4, 0], [8, end], [4, 1]),
    ]);
    add(zip64.length, { bytes: zip64 });
  }
  const few = Math.min(count, MAX_16);
  const last = record(
    [4, 0x0605_4b50],
    [2, 0],
    [2, 0],
    [2, few],
    [2, few],
    [4, Math.min(central.length, MAX_32)],
    [4, Math.min(start, MAX_32)],
    [2, 0],
  );
  add(last.length, { bytes: last });

  return {
    size: offset,
    slices(from, to) {
      const out: ZipSlice[] = [];
      for (const s of segments) {
        if (s.end <= from) continue;
        if (s.start >= to) break;
        const first = Math.max(from, s.start) - s.start;
        const end = Math.min(to, s.end) - s.start;
        out.push(
          s.bytes ? { bytes: s.bytes.subarray(first, end) } : { entry: s.entry!, offset: first, length: end - first },
        );
      }
      return out;
    },
  };
}
