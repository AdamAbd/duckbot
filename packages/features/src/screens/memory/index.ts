/**
 * Memory screens live inside the Bot Panel (`?panel=memory`), so this folder adds no page route.
 * The Bot Panel host renders `MemoryDrillView`.
 */
import type { FeatureRoute } from "../../app/route-frame";

export {
  ActivityView,
  ChangesView,
  LongTermView,
  MemoryDrillView,
  MemoryExportDialog,
  ProfileView,
  saveExport,
  useMemoryCounts,
  type MemoryDrillName,
} from "./memory-views";
export const routes: ReadonlyArray<FeatureRoute> = [];
