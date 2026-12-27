import type { ReactNode } from "react";
import type { MessageSender } from "./model";

export type MessageActionId = "copy" | "copy-part" | "select-text" | "edit" | "steps" | "retry";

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

/** One entry of the action list of a message. The bar and all menus read the same list, in this order. */
export interface MessageAction {
  id: MessageActionId;
  label: string;
  places: readonly MessageActionPlace[];
  /** One key that starts the action while the message has the focus, for example `c`. */
  shortcut?: string;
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
  /** Native only: the text for `Select text`. Web reads it from the bubble. */
  text?: string | undefined;
  className?: string;
}

export interface MessageSelectionProps {
  /** Only the entries with the place `selection` show. */
  actions: readonly MessageAction[];
  /** The message list. */
  children: ReactNode;
  className?: string;
}
