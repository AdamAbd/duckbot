import { defineConfig } from "vite-plus";

// The live tests, for the owner only (docs/testing.md "Live AI Gateway test" and "Decision Model comparison"). They call
// paid vendors, so they are not part of `vp test`, `web#e2e`, or CI. Run with `vp run web#gateway:live` or
// `vp run web#decision:live`.
export default defineConfig({
  test: {
    include: ["scripts/**/*.live.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
    retry: 0,
  },
});
