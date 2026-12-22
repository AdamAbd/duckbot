import { describe, expect, it } from "vite-plus/test";
import { composerText } from "./composer-text";

describe("composerText", () => {
  it("unescapes Markdown escapes and collapses autolinks", () => {
    expect(composerText("/secret E2E\\_TOOL\\_TOKEN api.example.com")).toBe("/secret E2E_TOOL_TOKEN api.example.com");
    expect(composerText("/send [dana@example.com](mailto:dana@example.com) hi")).toBe("/send dana@example.com hi");
    expect(composerText("see [https://a.co](https://a.co)")).toBe("see https://a.co");
  });
  it("strips trailing backslash hard breaks from tiptap markdown", () => {
    expect(composerText("first line\\\nsecond line\\\r\nthird line")).toBe("first line\nsecond line\nthird line");
  });
  it("keeps real links and valid Markdown formatting", () => {
    expect(composerText("[docs](https://a.co) **bold** *italic* `code`")).toBe(
      "[docs](https://a.co) **bold** *italic* `code`",
    );
    const block = "- one\n- two\n\n> quote\n\n```ts\nconst x = 1;\n```";
    expect(composerText(block)).toBe(block);
  });
});
