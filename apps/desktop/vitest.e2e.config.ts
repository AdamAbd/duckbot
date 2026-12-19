import { defineConfig } from "vite-plus";

// Headless Linux Desktop E2E: local backend (workerd + emulate) + Desktop Vite SPA + agent-browser.
// Run with `vp run desktop#e2e:linux`. Not part of `vp test` (it boots servers).
export default defineConfig({
  test: {
    include: ["e2e/**/*.e2e.ts"],
    setupFiles: ["../web/e2e/setup.ts"],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
