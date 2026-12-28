// @vitest-environment jsdom
import { expect, it, vi } from "vite-plus/test";
import { createTauriPlatform } from "./tauri";

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

it("gives the bytes of a picture and the text of an export to Rust", async () => {
  const { saveFile } = createTauriPlatform();
  const picture = new Blob([new Uint8Array([0, 255, 1])], { type: "image/png" });
  expect(await saveFile!({ filename: "a.png", mimeType: "image/png", content: picture })).toBe(true);
  expect(invoke).toHaveBeenLastCalledWith("save_file", { name: "a.png", data: "AP8B" });
  await saveFile!({ filename: "memory.md", mimeType: "text/markdown", content: "é" });
  expect(invoke).toHaveBeenLastCalledWith("save_file", { name: "memory.md", data: "w6k=" });
  invoke.mockRejectedValueOnce(new Error("no"));
  await expect(saveFile!({ filename: "a", mimeType: "", content: "" })).rejects.toThrow("no");
});
