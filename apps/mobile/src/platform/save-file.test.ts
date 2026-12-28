import { beforeEach, expect, it, vi } from "vite-plus/test";
import { saveFile } from "./save-file";

const fs = vi.hoisted(() => ({
  requestDirectoryPermissionsAsync: vi.fn(),
  createFileAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  deleteAsync: vi.fn(),
  cacheDirectory: "file:///cache/",
}));
const native = vi.hoisted(() => ({
  Platform: { OS: "android" },
  Share: { share: vi.fn(), sharedAction: "sharedAction" },
}));
vi.mock("react-native", () => native);
vi.mock("expo-file-system/legacy", () => ({ ...fs, StorageAccessFramework: fs }));
const file = { filename: "sample.md", content: "sample", mimeType: "text/markdown" };
beforeEach(() => {
  native.Platform.OS = "android";
  vi.resetAllMocks();
  fs.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: true, directoryUri: "content://dir" });
  fs.createFileAsync.mockResolvedValue("content://file");
});
it("writes the selected format in the chosen directory", async () => {
  expect(await saveFile(file)).toBe(true);
  expect(fs.createFileAsync).toHaveBeenCalledWith("content://dir", "sample", "text/markdown");
  expect(fs.writeAsStringAsync).toHaveBeenCalledWith("content://file", "sample");
});
it("does not create a file after cancellation", async () => {
  fs.requestDirectoryPermissionsAsync.mockResolvedValue({ granted: false });
  expect(await saveFile(file)).toBe(false);
  expect(fs.createFileAsync).not.toHaveBeenCalled();
});
it("removes an incomplete file after a write failure", async () => {
  fs.writeAsStringAsync.mockRejectedValue(new Error("full"));
  fs.deleteAsync.mockResolvedValue(undefined);
  await expect(saveFile(file)).rejects.toThrow("Could not save");
  expect(fs.deleteAsync).toHaveBeenCalledWith("content://file", { idempotent: true });
});

it("writes the bytes of a picture, and shares it as a file on iOS", async () => {
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,AQI=";
      onload = () => {};
      readAsDataURL() {
        this.onload();
      }
    },
  );
  fs.deleteAsync.mockResolvedValue(undefined);
  const picture = { filename: "a b.png", content: new Blob(["x"]), mimeType: "image/png" };
  expect(await saveFile(picture)).toBe(true);
  expect(fs.createFileAsync).toHaveBeenCalledWith("content://dir", "a b", "image/png");
  expect(fs.writeAsStringAsync).toHaveBeenCalledWith("content://file", "AQI=", { encoding: "base64" });
  native.Platform.OS = "ios";
  native.Share.share.mockResolvedValue({ action: "sharedAction" });
  expect(await saveFile(picture)).toBe(true);
  expect(native.Share.share).toHaveBeenCalledWith({ url: "file:///cache/a%20b.png" });
  expect(fs.deleteAsync).toHaveBeenCalledWith("file:///cache/a%20b.png", { idempotent: true });
  vi.unstubAllGlobals();
});

it("shares text on iOS and keeps the export dialog open on dismissal", async () => {
  native.Platform.OS = "ios";
  native.Share.share
    .mockResolvedValueOnce({ action: "dismissedAction" })
    .mockResolvedValueOnce({ action: "sharedAction" });
  expect(await saveFile(file)).toBe(false);
  expect(await saveFile(file)).toBe(true);
  expect(native.Share.share).toHaveBeenCalledWith({ message: file.content, title: file.filename });
  expect(fs.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
});
