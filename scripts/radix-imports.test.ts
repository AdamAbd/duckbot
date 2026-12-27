import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

/**
 * Radix UI leaves one component at a time (ADR 0014). These files in `packages/ui/src/components/ui` still import it.
 * Remove a name when you migrate its component. Never add one: build new components on Base UI.
 */
const STILL_ON_RADIX = [
  "accordion",
  "alert-dialog",
  "aspect-ratio",
  "attachment",
  "avatar",
  "badge",
  "breadcrumb",
  "bubble",
  "button",
  "button-group",
  "checkbox",
  "collapsible",
  "context-menu",
  "dialog",
  "dropdown-menu",
  "hover-card",
  "item",
  "label",
  "marker",
  "menubar",
  "navigation-menu",
  "popover",
  "progress",
  "radio-group",
  "scroll-area",
  "select",
  "separator",
  "sheet",
  "sidebar",
  "slider",
  "switch",
  "tabs",
  "toggle",
  "toggle-group",
  "tooltip",
].map((name) => `packages/ui/src/components/ui/${name}.web.tsx`);

const RADIX_IMPORT = /["'](?:radix-ui|@radix-ui\/[^"']+)(?:\/[^"']*)?["']/;
const root = fileURLToPath(new URL("..", import.meta.url));

it("imports Radix UI only in the components that wait for their migration", () => {
  const importers = ["apps", "packages"].flatMap((group) =>
    readdirSync(join(root, group)).flatMap((name) => {
      const src = join(group, name, "src");
      let files: string[];
      try {
        files = readdirSync(join(root, src), { recursive: true, encoding: "utf8" });
      } catch {
        return [];
      }
      return files
        .filter((file) => /\.[cm]?tsx?$/.test(file) && RADIX_IMPORT.test(readFileSync(join(root, src, file), "utf8")))
        .map((file) => join(src, file));
    }),
  );
  expect(new Set(importers)).toEqual(new Set(STILL_ON_RADIX));
});
