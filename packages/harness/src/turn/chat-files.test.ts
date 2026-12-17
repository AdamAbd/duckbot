import { it, expect, vi } from "vite-plus/test";
import { withChatFiles, chatFileKey, type ChatFile } from "@duckbot/domain";
import { fileContent } from "./chat-files";

const file: ChatFile = { id: "00000000-0000-4000-8000-000000000001", mime: "text/plain", name: "example.txt", size: 2 };
it("reads the file for the current Model call without storing its contents in chat", async () => {
  const text = withChatFiles("Read this", [file]);
  const read = vi.fn(async () => new TextEncoder().encode("hi").buffer);
  expect(await fileContent(text, read)).toContain("example.txt\nhi");
  expect(await fileContent(text)).not.toContain("\nhi");
  expect(read).toHaveBeenCalledOnce();
  expect(chatFileKey("a", "b", file.id)).not.toBe(chatFileKey("b", "a", file.id));
  await expect(fileContent(text, async () => null)).rejects.toThrow("unavailable");
});
it("passes image bytes as a media part", async () => {
  const text = withChatFiles("", [{ ...file, mime: "image/png" }]);
  expect(await fileContent(text, async () => new Uint8Array([1, 2]).buffer)).toContainEqual({
    type: "image",
    source: { type: "data", mimeType: "image/png", value: "AQI=" },
  });
});
it("redacts the file name and the excerpt before the Model reads them", async () => {
  const text = withChatFiles("", [{ ...file, name: "private.txt", size: 7 }]);
  const content = await fileContent(
    text,
    async () => new TextEncoder().encode("private").buffer,
    (value) => value.replaceAll("private", "[removed]"),
  );
  expect(content).toContain("[removed].txt\n[removed]");
  expect(content).not.toContain("private");
});
