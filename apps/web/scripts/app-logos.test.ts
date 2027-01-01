import { expect, it } from "vite-plus/test";
import { logoPng } from "./app-logos";

it.each([
  "<script>alert(1)</script>",
  '<g onclick="alert(1)"/>',
  "<foreignObject/>",
  '<image href="https://example.org/a"/>',
])("rejects active SVG content %s", async (body) => {
  await expect(logoPng(Buffer.from(`<svg>${body}</svg>`))).rejects.toThrow("Unsafe App logo");
});
