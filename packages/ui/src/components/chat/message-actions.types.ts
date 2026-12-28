import type { ReactNode } from "react";
import type { MessageSender } from "./model";

export type MessageActionId =
  | "react"
  | "reply"
  | "copy"
  | "copy-part"
  | "select-text"
  | "read-aloud"
  | "edit"
  | "steps"
  | "retry";

/**
 * Where an action shows. `bar`: the icons beside the bubble. `more`: the More menu of the bar.
 * `touch`: the menu after press and hold. `selection`: the bar or menu for selected text.
 */
export type MessageActionPlace = "bar" | "more" | "touch" | "selection";

/** The marked paragraph (`copy-part`) or the selected words (`selection`). */
export interface MessagePart {
  text: string;
  html?: string;
}

/** One reaction on a message. */
export interface MessageReaction {
  emoji: string;
  /** Full text for a screen reader, for example `Chief of Staff reacted 👍`. */
  label: string;
  /** From the User, maybe with others in one stack: a press on it removes the reaction of the User. */
  mine: boolean;
  /** Groups, Channels and Threads: how many of them reacted with this emoji. `mine` then has a dark border. */
  count?: number;
  /** It waits for the connection, so it is faded. */
  waiting?: boolean;
}

/** What the quick emojis and the emoji picker need. */
export interface ReactionPicker {
  quick: readonly string[];
  recent: readonly string[];
  /** The emoji of the User that is on now. */
  selected: string | null;
  /** The emoji that is on now: remove it. */
  onPick: (emoji: string) => void;
}

/** One entry of the action list of a message. The bar and all menus read the same list, in this order. */
export interface MessageAction {
  id: MessageActionId;
  label: string;
  places: readonly MessageActionPlace[];
  /** One key that starts the action while the message has the focus, for example `c`. */
  shortcut?: string;
  /** Only for `react`, which opens the quick emojis and not `onAction`. On touch they are above the message. */
  picker?: ReactionPicker;
  /** The action moves the focus to another control, so the closed menu does not take it back. */
  movesFocus?: boolean;
  /** Without `part`: the full message. `select-text` has no handler, because the part itself opens the selection. */
  onAction?: (part?: MessagePart) => void;
}

export interface MessageActionsProps {
  sender: MessageSender;
  actions: readonly MessageAction[];
  /** The bubble. */
  children: ReactNode;
  /** The reactions on the bottom edge of the bubble. */
  reactions?: readonly MessageReaction[] | undefined;
  /** Native only: the text for `Select text`. Web reads it from the bubble. */
  text?: string | undefined;
  className?: string;
}

export interface MessageSelectionProps {
  /**
   * Only the entries with the place `selection` show. If all words are in one message, its own actions for this place
   * show too.
   */
  actions: readonly MessageAction[];
  /** The message list. */
  children: ReactNode;
  className?: string;
}
