import { Markdown } from "@tanstack/markdown/react";
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { cn } from "../../lib/cn";
import type { BotTint } from "../../lib/types";
import { DuckAvatar } from "../brand/duck-avatar";
import { Bubble, BubbleContent } from "../ui/bubble";
import { Message, MessageContent, MessageHeader } from "../ui/message";
import type { BotMarkdownProps, ChatMessageProps, ChatTurnProps, ChatMessageFooterProps } from "./chat-message.types";
import { MessageActions } from "./message-actions";

/** `Bubble` colors its content from the parent, so the tint uses the same selector. */
const TINT: Record<BotTint, string> = {
  "chief-of-staff": "*:data-[slot=bubble-content]:bg-tint-chief-of-staff",
  "research-bot": "*:data-[slot=bubble-content]:bg-tint-research-bot",
  "code-bot": "*:data-[slot=bubble-content]:bg-tint-code-bot",
  blue: "*:data-[slot=bubble-content]:bg-tint-blue",
  violet: "*:data-[slot=bubble-content]:bg-tint-violet",
  pink: "*:data-[slot=bubble-content]:bg-tint-pink",
  cyan: "*:data-[slot=bubble-content]:bg-tint-cyan",
  yellow: "*:data-[slot=bubble-content]:bg-tint-yellow",
};

const STREAMING = [streamingMarkdownExtension()];

/** Bot Markdown: `@tanstack/markdown/react` inside `shadcn/typeset` with the Chat preset. */
export function BotMarkdown({ children, streaming = false, className }: BotMarkdownProps) {
  return (
    <div data-slot="bot-markdown" className={cn("typeset typeset-chat", className)}>
      <Markdown extensions={streaming ? STREAMING : undefined}>{children}</Markdown>
    </div>
  );
}

/**
 * One chat message. Bot = grey or tinted bubble on the left (Markdown). User = dark bubble on the right.
 * Radius `bubble` (24): one line renders as a pill, several lines as a rounded rect.
 */
export function ChatMessage({
  sender,
  text,
  children,
  streaming,
  header,
  tint,
  viewport = "desktop",
  actions,
  reactions,
  className,
}: ChatMessageProps) {
  const bot = sender === "bot";
  // Only cards follow, for example a Secret request: the header says who asked.
  const empty = header !== undefined && text === "" && !children;
  const width = viewport === "mobile" ? "max-w-[318px]" : "max-w-[478px]";
  const bubble = empty ? null : (
    <Bubble
      variant={bot ? "secondary" : "default"}
      align={bot ? "start" : "end"}
      className={cn(actions ? "max-w-full" : width, bot && tint && TINT[tint])}
    >
      {/* Long unbroken text (ids, JSON) wraps inside the bubble instead of being cut off. */}
      <BubbleContent
        style={{ borderRadius: "var(--radius-bubble, 24px)" }}
        className="min-w-0 rounded-bubble px-3 py-2.5 text-sm leading-[22.75px] [overflow-wrap:anywhere]"
      >
        {children ??
          (bot ? (
            <BotMarkdown streaming={streaming}>{text ?? ""}</BotMarkdown>
          ) : (
            <BotMarkdown className="typeset-chat-user">{text ?? ""}</BotMarkdown>
          ))}
      </BubbleContent>
    </Bubble>
  );
  return (
    <Message data-slot="chat-message" data-sender={sender} align={bot ? "start" : "end"} className={className}>
      <MessageContent className={cn("gap-2", actions && "@container")}>
        {header ? (
          <MessageHeader className="gap-1.5 px-0 text-sm font-normal">
            <DuckAvatar character={header.character} size={20} />
            <span className="font-medium text-foreground">{header.name}</span>
            {header.meta ? <span className="text-muted-foreground">{header.meta}</span> : null}
          </MessageHeader>
        ) : null}
        {bubble && actions ? (
          // The bar has room for four icons beside the widest bubble, so it never covers the text.
          <MessageActions
            sender={sender}
            actions={actions}
            reactions={reactions}
            className={cn(width, viewport === "desktop" && "pointer-fine:max-w-[min(478px,calc(100%-8.5rem))]")}
          >
            {bubble}
          </MessageActions>
        ) : (
          bubble
        )}
      </MessageContent>
    </Message>
  );
}

/** Row under a message that the Bot did not read yet. */
export function ChatMessageFooter({ status = "Waiting…", className }: ChatMessageFooterProps) {
  return (
    <div
      data-slot="message-footer"
      className={cn("flex h-7 items-center justify-end text-sm text-muted-foreground", className)}
    >
      {status}
    </div>
  );
}

/** One turn: messages, trace and cards stacked with `spacing/1`. */
export function ChatTurn({ children, className }: ChatTurnProps) {
  return (
    <div data-slot="chat-turn" className={cn("flex flex-col gap-1", className)}>
      {children}
    </div>
  );
}
