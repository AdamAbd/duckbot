import { defineConfig } from "vite-plus";

// Five tasks and the frame times (docs/testing.md "Task times and frame times"). Not part of
// `vp test` or `web#e2e`: the result depends on the machine. Run with `vp run web#measure`.
export default defineConfig({
  test: {
    include: ["e2e/measure/**/*.measure.ts"],
    setupFiles: ["e2e/setup.ts"],
    testTimeout: 900_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});
