import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { localState } from "./installation.ts";
import { authProviders } from "./auth-providers.ts";
import { defineConfig } from "vite-plus";

// Dev server CORS: Vite's default loopback list plus the Desktop (Tauri) webview origin.
const DEV_CORS_ORIGINS = [/^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/, "tauri://localhost"];

export default defineConfig(({ mode }) => ({
  define: {
    "import.meta.env.VITE_DUCKBOT_AUTH_PROVIDERS": JSON.stringify(
      process.env.VITE_DUCKBOT_AUTH_PROVIDERS ?? authProviders(mode).join(","),
    ),
  },
  // E2E servers each get their own dependency cache (see e2e/servers.ts).
  ...(process.env["DUCKBOT_VITE_CACHE_DIR"] ? { cacheDir: process.env["DUCKBOT_VITE_CACHE_DIR"] } : {}),
  // Preview E2E injects bindings through process.env; ignore any local .dev.vars file.
  ...(process.env["DUCKBOT_E2E_PREVIEW"] === "1" ? { envDir: false } : {}),
  server: { strictPort: true, cors: { origin: DEV_CORS_ORIGINS, exposedHeaders: ["set-auth-token"] } },
  preview: { strictPort: true, cors: { origin: DEV_CORS_ORIGINS, exposedHeaders: ["set-auth-token"] } },
  environments: {
    // workerd imports the SSR entry at startup to discover its exports; do not wait for the crawl.
    // cf uploads the server maps for Issues. No map belongs in the public assets.
    client: { build: { sourcemap: false } },
    ssr: { build: { sourcemap: true }, optimizeDeps: { holdUntilCrawlEnd: false } },
  },
  resolve: {
    tsconfigPaths: true,
    // Platform files: `name.web.tsx` wins over `name.tsx` on web (`name.native.tsx` is for Expo).
    extensions: [".web.tsx", ".web.ts", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"],
  },
  plugins: [
    cloudflare({
      ...(mode === "e2e" ? { inspectorPort: false } : {}),
      persistState: { path: localState(mode === "e2e" ? process.env.DUCKBOT_E2E_STATE : undefined) },
      viteEnvironment: { name: "ssr" },
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
}));
