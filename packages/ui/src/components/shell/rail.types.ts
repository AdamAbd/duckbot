import type { ReactNode } from "react";

/** Rail destinations in Figma order. Settings opens the Settings Modal. */
export type RailDestination = "chats" | "desk" | "tasks" | "routines";

export interface RailItemProps {
  /** Accessible name and tooltip, for example `Chats`. */
  label: string;
  icon: ReactNode;
  active?: boolean;
  onSelect?: () => void;
}

export interface RailProps {
  active?: RailDestination;
  onNavigate?: (destination: RailDestination) => void;
  /** Usage Ring slot (see `UsageRingButton`). */
  usage?: ReactNode;
  onExpand?: () => void;
  onOpenSettings?: () => void;
  /** User avatar slot (see `UserMenu`). */
  user?: ReactNode;
  className?: string;
}
