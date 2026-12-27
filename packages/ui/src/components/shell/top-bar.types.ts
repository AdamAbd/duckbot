import type { ReactNode } from "react";
import type { AppLogoName, DuckCharacter } from "../../lib/types";
import type { DuckState } from "../brand/duck-avatar.types";

/** The raised pill (48): who the User talks to. One duck is a Bot, two are a Group, none is a Channel. */
export interface BotIdentityProps {
  /** Bot, Group or Channel name. A long name is shortened. */
  name: string;
  characters?: readonly [DuckCharacter] | readonly [DuckCharacter, DuckCharacter];
  /** Quiet second line: the Model of a Bot, or the number of Bots in a Group. */
  detail?: string;
  /** Model logo before `detail`. */
  logo?: AppLogoName;
  /** Click opens the Bot Panel. Without it, the pill is not a button. */
  onSelect?: () => void;
  /** M8 animated duckvatar state of a single Bot (thinking, working, waiting...). */
  state?: DuckState;
}

export interface TopBarProps {
  /** The raised pill of a conversation: in the centre, on mobile beside Back. */
  identity?: BotIdentityProps;
  /** Centred page title. For pages without an `identity`. */
  title?: string;
  /** Work (`monitor`) and More (`ellipsis`): a Bot chat only. On mobile they share one pill. */
  onWork?: () => void;
  /** The Work Panel is open. */
  workOpen?: boolean;
  onMore?: () => void;
  /** Mobile only: Back on the left. Conversations use it. */
  onBack?: () => void;
  /**
   * Mobile only: the hamburger on the left, when there is no Back. Inside a mobile `AppShell` it
   * opens the sidebar by default; set this to override. Desktop ignores it.
   */
  onMenu?: () => void;
  /** The view switch of a page (`TasksViewTabs`), on the left. On mobile after the hamburger. */
  leading?: ReactNode;
  /** Extra right-side actions (replaces Work/More when given). */
  actions?: ReactNode;
  className?: string;
}
