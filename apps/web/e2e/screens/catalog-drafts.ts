import { readdirSync, readFileSync } from "node:fs";
import { ReadyDraft } from "@duckbot/data";

const root = new URL("../../../../catalog/", import.meta.url);
export const drafts = readdirSync(root)
  .filter(
    (file) => file.endsWith(".json") && file !== "model-catalog.v1.json" && file !== "vendor-policy.opencode.json",
  )
  .map((file) => ReadyDraft.parse(JSON.parse(readFileSync(new URL(file, root), "utf8"))))
  .sort((a, b) => a.place - b.place);
