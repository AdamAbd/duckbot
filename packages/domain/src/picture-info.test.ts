import { expect, it } from "vite-plus/test";
import { splitChatFiles, withFileNames } from "./chat-files";
import { pictureInfo } from "./picture-info";

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const png = (width: number[], height: number[]) =>
  bytes([0x89], "PNG\r\n", [0x1a, 0x0a], [0, 0, 0, 13], "IHDR", width, height, [8, 6, 0, 0, 0]);
/** 640 × 480 in the frame. */
const frame = [0xff, 0xc0, 0, 11, 8, 0x01, 0xe0, 0x02, 0x80, 1, 1, 0x11, 0];
const exif = (orientation: number) =>
  bytes(
    [0xff, 0xe1, 0, 34],
    "Exif",
    [0, 0],
    "II",
    [42, 0, 8, 0, 0, 0, 1, 0],
    [18, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0],
  );
const webp = (kind: string, data: number[]) => bytes("RIFF", [0, 0, 0, 0], "WEBP", kind, [0, 0, 0, 0], data);

it("reads the type and the size of a picture from its bytes", () => {
  expect(pictureInfo(png([0, 0, 4, 0], [0, 0, 3, 0]))).toEqual({ mime: "image/png", width: 1024, height: 768 });
  const jpeg = { mime: "image/jpeg", width: 640, height: 480 };
  // A table (C4) before the frame is not the frame.
  expect(pictureInfo(bytes([0xff, 0xd8, 0xff, 0xc4, 0, 3, 0], [0xff], frame))).toEqual(jpeg);
  expect(pictureInfo(bytes([0xff, 0xd8], [...exif(1)], frame))).toEqual(jpeg);
  // The camera was on its side.
  expect(pictureInfo(bytes([0xff, 0xd8], [...exif(6)], frame))).toEqual({ ...jpeg, width: 480, height: 640 });
  const xmp = [...bytes([0xff, 0xe1, 0, 31], "http://ns.adobe.com/xap/1.0/\0")];
  expect(pictureInfo(bytes([0xff, 0xd8], [...exif(6)], xmp, frame))).toEqual({ ...jpeg, width: 480, height: 640 });
  const size = { mime: "image/webp", width: 300, height: 200 };
  expect(pictureInfo(webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x2c, 1, 200, 0]))).toEqual(size);
  expect(pictureInfo(webp("VP8L", [0x2f, 0x2b, 0xc1, 0x31, 0, 0, 0, 0, 0, 0]))).toEqual(size);
  expect(pictureInfo(webp("VP8X", [0, 0, 0, 0, 0x2b, 1, 0, 199, 0, 0]))).toEqual(size);
});

it("refuses other content, and content that stops too early", () => {
  for (const text of ["", "ab", "<svg xmlns='http://www.w3.org/2000/svg'/>", "<html></html>", "GIF89a", "RIFF0000WAVE"])
    expect(pictureInfo(bytes(text))).toBeNull();
  expect(pictureInfo(png([0, 0, 0, 0], [0, 0, 0, 1]))).toBeNull();
  const whole = [png([0, 0, 4, 0], [0, 0, 3, 0]), bytes([0xff, 0xd8], [...exif(6)], frame), webp("VP8X", [0, 0])];
  for (const file of whole)
    for (let end = 0; end < file.length; end += 1) expect(() => pictureInfo(file.subarray(0, end))).not.toThrow();
});

it("keeps the size with the message, and reads a message without a size", () => {
  const file = { id: "00000000-0000-4000-8000-000000000001", name: "a.png", mime: "image/png" as const, size: 9 };
  const read = (message: string) => splitChatFiles(message).files[0];
  expect(read(withFileNames(["Look"], [{ ...file, width: 40, height: 30 }]))).toMatchObject({ width: 40, height: 30 });
  expect(read(withFileNames(["Look"], [file]))).toEqual(file);
  expect(read(`Look\n\n[duckbot-files:v1]${JSON.stringify([{ ...file, width: -1, height: 1e9 }])}`)).toEqual(file);
});
