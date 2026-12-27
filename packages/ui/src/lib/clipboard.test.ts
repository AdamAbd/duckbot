import { afterEach, expect, it, vi } from "vite-plus/test";
import { copyMarkdown } from "./clipboard";

afterEach(() => vi.unstubAllGlobals());

class Item {
  constructor(readonly data: Record<string, Blob>) {}
}

it("copies Markdown as it is and as rich text", async () => {
  const write = vi.fn(async (_items: Item[]) => {});
  vi.stubGlobal("ClipboardItem", Item);
  vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
  expect(await copyMarkdown("**Hi** <img src=x>")).toBe(true);
  const { data } = write.mock.calls[0]![0][0]!;
  expect(await data["text/plain"]!.text()).toBe("**Hi** <img src=x>");
  expect(await data["text/html"]!.text()).toBe("<p><strong>Hi</strong> &lt;img src=x&gt;</p>");
});

it("copies the Markdown alone when the browser refuses rich text", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("ClipboardItem", Item);
  vi.stubGlobal("navigator", { clipboard: { write: () => Promise.reject(new Error("no")), writeText } });
  expect(await copyMarkdown("**Hi**")).toBe(true);
  expect(writeText).toHaveBeenCalledWith("**Hi**");
});
