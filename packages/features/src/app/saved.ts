import type { Platform } from "@duckbot/data";
import { toast } from "@duckbot/ui";

/** After `Platform.saveFile`. Desktop has no list of downloads as a browser has, so it tells the place. */
export function tellSaved(kind: Platform["kind"]): void {
  toast(kind === "desktop" ? "Saved in Downloads" : "Saved");
}
