import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

export type BotPanelView = "profile" | "policy" | "memory";

/**
 * Bot Panel (400 px beside the chat; in a drawer on a phone): the Bot and the tabs Profile / Policy / Memory, or one
 * page with Back and a title. The tab is `Policy`, never `Rules`. It never opens together with the Thread Panel.
 */
export interface BotPanelProps {
  bot: string;
  character: DuckCharacter;
  view: BotPanelView;
  onViewChange?: (view: BotPanelView) => void;
  /** When set, the panel shows a page with this title and a back button. */
  drillIn?: { title: string; onBack: () => void };
  /** Shows ×. A drawer has a grabber and no ×. */
  onClose?: () => void;
  /** Web and Desktop, not in a drawer: the panel holds the focus, and `Escape` calls this. */
  onEscape?: () => void;
  children?: ReactNode;
  className?: string;
}
