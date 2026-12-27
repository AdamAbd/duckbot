import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Solid Layers (docs/roadmap/phase-3-ui.md): surfaces are solid and overlays only dim the page. */
it("has no backdrop blur in the application source", () => {
  const files = ["apps", "packages"].flatMap((group) =>
    readdirSync(join(root, group)).flatMap((name) =>
      ["src", "gallery"].flatMap((folder) => {
        const dir = join(root, group, name, folder);
        try {
          return readdirSync(dir, { recursive: true, encoding: "utf8" }).map((file) => join(dir, file));
        } catch {
          return [];
        }
      }),
    ),
  );
  const sources = files.filter((file) => /\.(css|html|tsx?)$/.test(file));
  expect(sources.length).toBeGreaterThan(100);
  expect(sources.filter((file) => /backdrop-?(filter|blur)/i.test(readFileSync(file, "utf8")))).toEqual([]);
});
