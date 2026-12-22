import type { ReactNode } from "react";
import type { DuckCharacter, Viewport } from "../../lib/types";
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
  className?: string;
}

export type ChatMessageFooterProps =
  | { type: "bot-actions"; onCopy?: () => void; onRetry?: () => void; className?: string }
  | { type: "user-actions"; onEdit?: () => void; onCopy?: () => void; className?: string }
  | { type: "waiting"; status?: string; className?: string };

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
