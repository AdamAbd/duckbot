import { defineConfig } from "vite-plus";

// The live test of AI Gateway, for the owner only (docs/testing.md "Live AI Gateway test"). It calls paid vendors, so
// it is not part of `vp test`, `web#e2e`, or CI. Run with `vp run web#gateway:live`.
export default defineConfig({
  test: {
    include: ["scripts/**/*.live.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
    retry: 0,
  },
});
