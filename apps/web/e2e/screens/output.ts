import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

/** `SCREENS_OUT`, else a folder that git ignores. A relative path starts at `apps/web`. */
export const OUT = resolve(
  fileURLToPath(new URL("../..", import.meta.url)),
  process.env["SCREENS_OUT"] ?? "test-results/screens",
);
