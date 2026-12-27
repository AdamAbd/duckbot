import type { ReactNode } from "react";
import type { DuckCharacter, Viewport } from "../../lib/types";
import type { MessageAction, MessageReaction } from "./message-actions.types";
import type { ChatAttachmentData, MessageSender } from "./model";

export interface BotMarkdownProps {
  /** Markdown source. */
  children: string;
  /** Hide half-typed trailing blocks while the reply streams. */
  streaming?: boolean;
  className?: string;
}

export interface ChatMessageProps {
  sender: MessageSender;
  /** Bot: Markdown. User: plain text. */
  text?: string;
  /** Custom bubble content instead of `text`. */
  children?: ReactNode;
  streaming?: boolean;
  /** Groups and Channels: small header (16–20 px duck, name, optional meta) above the first bubble of a turn. */
  header?: { name: string; character: DuckCharacter; meta?: string };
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

export interface MessageAttachmentProps {
  attachment: ChatAttachmentData;
  /** User files align to the end, Bot files to the start. */
  align?: "start" | "end";
  onRetry?: () => void;
  onRemove?: () => void;
  className?: string;
}

export interface ChatTurnProps {
  /** Stack of messages and cards in one turn (gap 4). Turns stack with gap 24. */
  children: ReactNode;
  className?: string;
}
