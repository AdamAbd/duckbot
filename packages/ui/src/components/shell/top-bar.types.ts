import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";
import type { DuckState } from "../brand/duck-avatar.types";

export interface BotIdentityProps {
  /** Bot or Group name in the pill. */
  name: string;
  /** One duck for a Bot, two for a Group. */
  characters: readonly [DuckCharacter] | readonly [DuckCharacter, DuckCharacter];
  /** Click opens the Bot Panel. */
  onSelect?: () => void;
  /** M8 animated duckvatar state of a single Bot (thinking, working, waiting...). */
  state?: DuckState;
}

export interface TopBarProps {
  /** Centred identity pill. Leave empty on non-chat pages. */
  identity?: BotIdentityProps;
  /** Centred page title. For pages without an `identity`. */
  title?: string;
  /** History (`clock`) and More (`ellipsis`). Leave both empty on non-chat pages. */
  onHistory?: () => void;
  onMore?: () => void;
  /**
   * Mobile only: the hamburger on the left. Inside a mobile `AppShell` it opens the sidebar by
   * default; set this to override. Desktop ignores it.
   */
  onMenu?: () => void;
  /** Extra right-side actions (replaces History/More when given). */
  actions?: ReactNode;
  className?: string;
}
