import { defineConfig } from "vite-plus";

// Pictures of every feature group in light and dark (docs/testing.md "Pictures of every feature
// group"). Run with `SCREENS_OUT=<folder> vp run web#screens`. Each file has its own servers and
// ports, so the files run at the same time.
export default defineConfig({
  test: {
    include: ["e2e/screens/**/*.screens.ts"],
    setupFiles: ["e2e/setup.ts"],
    globalSetup: ["e2e/screens/manifest.ts"],
    testTimeout: 180_000,
    hookTimeout: 240_000,
    fileParallelism: true,
    maxWorkers: 4,
  },
});
