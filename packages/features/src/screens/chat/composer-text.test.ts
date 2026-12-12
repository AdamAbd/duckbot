import { describe, expect, it } from "vite-plus/test";
import { composerText } from "./composer-text";

describe("composerText", () => {
  it("unescapes Markdown escapes and collapses autolinks", () => {
    expect(composerText("/secret E2E\\_TOOL\\_TOKEN api.example.com")).toBe("/secret E2E_TOOL_TOKEN api.example.com");
    expect(composerText("/send [dana@example.com](mailto:dana@example.com) hi")).toBe("/send dana@example.com hi");
    expect(composerText("see [https://a.co](https://a.co)")).toBe("see https://a.co");
  });
  it("keeps real links and formatting", () => {
    expect(composerText("[docs](https://a.co) **bold**")).toBe("[docs](https://a.co) **bold**");
  });
});
