import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

export type BotPanelView = "profile" | "policy" | "memory";

/**
 * Bot side panel (400): identity + Profile / Policy / Memory tabs, or a drill-in page (back + title).
 * The tab is `Policy`, never `Rules`. It never opens together with the Thread Panel.
 */
export interface BotPanelProps {
  bot: string;
  character: DuckCharacter;
  /** One-line Policy summary, for example `Asks before making changes`. */
  status?: string;
  view: BotPanelView;
  onViewChange?: (view: BotPanelView) => void;
  /** When set, the panel shows a drill-in page with this title and a back button. */
  drillIn?: { title: string; onBack: () => void };
  onClose?: () => void;
  children?: ReactNode;
  className?: string;
}
