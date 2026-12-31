import type { ReactNode } from "react";
import type { BotTint, DuckCharacter, Viewport } from "../../lib/types";
import type { MessageAction, MessageReaction } from "./message-actions.types";
import type { MessageSender } from "./model";

/** The name of an attached file inside the text of a sent message. */
export interface MessageFileName {
  id: string;
  name: string;
  /** Offsets of the name in `text`. */
  at: readonly number[];
}

export interface BotMarkdownProps {
  /** Markdown source. */
  children: string;
  /** Shown as labels. The names are not read as Markdown. */
  fileNames?: readonly MessageFileName[];
  onOpenFile?: (id: string) => void;
  /** Hide half-typed trailing blocks while the reply streams. */
  streaming?: boolean;
  className?: string;
}

export interface ChatMessageProps {
  /** Group replies use the compact spacing of I3. */
  compact?: boolean;
  sender: MessageSender;
  /** Bot: Markdown. User: plain text. */
  text?: string;
  /** Files that the text names. */
  fileNames?: readonly MessageFileName[];
  /** Select a File Name: open the preview. */
  onOpenFile?: (id: string) => void;
  /** Custom bubble content instead of `text`. */
  children?: ReactNode;
  streaming?: boolean;
  /** Groups and Channels: small header (16–20 px duck, name, optional meta) above the first bubble of a turn. */
  header?: { name: string; character: DuckCharacter; meta?: string };
  /** Groups and Channels: the Bot Tint of the bubble. Without it (direct chat), the bubble is grey. */
  tint?: BotTint | undefined;
  viewport?: Viewport;
  /** The bar beside the bubble and the menu after press and hold. Without it, the message has no actions. */
  actions?: readonly MessageAction[];
  /** Shows only on a message with `actions`. */
  reactions?: readonly MessageReaction[] | undefined;
  className?: string;
}

export interface ChatMessageFooterProps {
  type: "waiting";
  status?: string;
  className?: string;
}

export interface ChatTurnProps {
  /** Stack of messages and cards in one turn (gap 4). Turns stack with gap 24. */
  children: ReactNode;
  className?: string;
}
