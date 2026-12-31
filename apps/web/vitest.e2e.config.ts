import { defineConfig } from "vite-plus";

// Headless smoke test of the vertical slice: real workerd (Cloudflare Vite plugin) + emulate.
// Run with `vp run web#e2e`. Not part of `vp test` (it boots servers).
export default defineConfig({
  test: {
    include: ["e2e/**/*.e2e.ts"],
    globalSetup: ["e2e/global-setup.ts"],
    setupFiles: ["e2e/setup.ts"],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: true,
    pool: "forks",
    maxWorkers: Number(process.env["E2E_WORKERS"] ?? 4),
  },
});
