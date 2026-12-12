import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

/** Dev-only component gallery: `vp dev` in packages/ui, then open /?s=<section> or /?screen=<id>. */
export default defineConfig({
  root: "gallery",
  plugins: [react(), tailwindcss()],
  resolve: { extensions: [".web.tsx", ".web.ts", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"] },
  server: { port: 5199, strictPort: true },
});
