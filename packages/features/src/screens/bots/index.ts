import type { FeatureRoute } from "../../app/route-frame";

/**
 * M5 Bots. A Bot chat stays `/chat/$bot` (F1). This area adds the sidebar rows (I1),
 * the `?new=bot|group|channel` dialog, and the Handoff dock (I2). It has no route of its own.
 */
export { botCharacter, pairOf, useLastConversation, useSidebarRows } from "./contacts";
export { HandoffDock, useOpenHandoffs } from "./handoff";
export { NewDialog, NewOverlay, newKindOf, type NewKind } from "./new-dialog";
export const routes: ReadonlyArray<FeatureRoute> = [];
