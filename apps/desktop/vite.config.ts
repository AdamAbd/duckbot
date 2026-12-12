import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

/**
 * Static SPA build for the Tauri WebView. Tauri serves `dist/` from the app bundle
 * (`tauri://localhost`). Never point the WebView at a remote URL.
 */
export default defineConfig({
  // Tauri prints Rust errors; keep Vite output readable.
  clearScreen: false,
  // Tauri `devUrl` expects this exact port.
  server: { port: 1420, strictPort: true, host: "localhost" },
  envPrefix: "VITE_",
  resolve: {
    // Platform files: `name.web.tsx` wins over `name.tsx` (`name.native.tsx` is for Expo).
    extensions: [".web.tsx", ".web.ts", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"],
  },
  build: {
    // macOS 12+ WKWebView (Safari 15+).
    target: "safari15",
    outDir: "dist",
    emptyOutDir: true,
  },
  plugins: [tailwindcss(), viteReact()],
});
