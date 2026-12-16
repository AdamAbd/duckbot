import { beforeEach, expect, it, vi } from "vite-plus/test";
import { saveFile } from "./save-file";

const fs = vi.hoisted(() => ({
  requestDirectoryPermissionsAsync: vi.fn(),
  createFileAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  deleteAsync: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system/legacy", () => ({ ...fs, StorageAccessFramework: fs }));
const file = { filename: "sample.md", content: "sample", mimeType: "text/markdown" };
beforeEach(() => {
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
