import { Markdown } from "@tanstack/markdown/react";
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { cn } from "../../lib/cn";
import { Copy, File, Pencil, RefreshCw, X } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../ui/attachment";
import { Bubble, BubbleContent } from "../ui/bubble";
import { Button } from "../ui/button";
import { Message, MessageContent, MessageHeader } from "../ui/message";
import type {
  BotMarkdownProps,
  ChatMessageProps,
  ChatTurnProps,
  MessageAttachmentProps,
  ChatMessageFooterProps,
} from "./chat-message.types";
import { attachmentNote } from "./model";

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
 * One chat message. Bot = grey bubble on the left (Markdown). User = dark bubble on the right.
 * Radius `bubble` (24): one line renders as a pill, several lines as a rounded rect.
 */
export function ChatMessage({
  sender,
  text,
  children,
  streaming,
  header,
  viewport = "desktop",
  className,
}: ChatMessageProps) {
  const bot = sender === "bot";
  // Only cards follow, for example a Secret request: the header says who asked.
  const empty = header !== undefined && text === "" && !children;
  return (
    <Message data-slot="chat-message" data-sender={sender} align={bot ? "start" : "end"} className={className}>
      <MessageContent className="gap-2">
        {header ? (
          <MessageHeader className="gap-1.5 px-0 text-sm font-normal">
            <DuckAvatar character={header.character} size={20} />
            <span className="font-medium text-foreground">{header.name}</span>
            {header.meta ? <span className="text-muted-foreground">{header.meta}</span> : null}
          </MessageHeader>
        ) : null}
        {empty ? null : (
          <Bubble
            variant={bot ? "secondary" : "default"}
            align={bot ? "start" : "end"}
            className={viewport === "mobile" ? "max-w-[318px]" : "max-w-[478px]"}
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
        )}
      </MessageContent>
    </Message>
  );
}

/** Row under a message: Bot actions (Copy, Retry), User actions (Edit, Copy) or `Waiting…`. */
export function ChatMessageFooter(props: ChatMessageFooterProps) {
  if (props.type === "waiting") {
    return (
      <div
        data-slot="message-footer"
        className={cn("flex h-7 items-center justify-end text-sm text-muted-foreground", props.className)}
      >
        {props.status ?? "Waiting…"}
      </div>
    );
  }
  if (props.type === "user-actions") {
    return (
      <div data-slot="message-footer" className={cn("flex h-7 items-center justify-end gap-1", props.className)}>
        <Button variant="ghost" size="icon-sm" aria-label="Edit" onClick={props.onEdit}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Copy" onClick={props.onCopy}>
          <Copy />
        </Button>
      </div>
    );
  }
  return (
    <div data-slot="message-footer" className={cn("-ml-1.5 flex h-7 items-center gap-1", props.className)}>
      <Button variant="ghost" size="icon-sm" aria-label="Copy" onClick={props.onCopy}>
        <Copy />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Retry" onClick={props.onRetry}>
        <RefreshCw />
      </Button>
    </div>
  );
}

/** A file in a sent message (above the bubble) or a chip in the Composer. */
export function MessageAttachment({ attachment, align = "end", onRetry, onRemove, className }: MessageAttachmentProps) {
  if (attachment.kind === "image" && attachment.src && !onRemove) {
    return (
      <div
        data-slot="message-attachment"
        className={cn("flex", align === "end" ? "justify-end" : "justify-start", className)}
      >
        <img
          src={attachment.src}
          alt={attachment.name}
          className="h-[150px] w-[200px] rounded-surface border border-border bg-muted object-cover"
        />
      </div>
    );
  }
  const error = attachment.state === "error";
  const note = attachmentNote(attachment);
  return (
    <div
      data-slot="message-attachment"
      className={cn("flex", align === "end" ? "justify-end" : "justify-start", className)}
    >
      <Attachment
        size="sm"
        state={attachment.state === "uploading" ? "uploading" : error ? "error" : "done"}
        className="rounded-control pr-1"
      >
        <AttachmentMedia
          variant={attachment.kind === "image" && attachment.src ? "image" : "icon"}
          className="rounded-control"
        >
          {attachment.kind === "image" && attachment.src ? <img src={attachment.src} alt="" /> : <File />}
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle className="text-sm">{attachment.name}</AttachmentTitle>
          {note ? (
            <AttachmentDescription className={cn("text-sm", error && "text-destructive")}>{note}</AttachmentDescription>
          ) : null}
        </AttachmentContent>
        {error && onRetry ? (
          <Button size="sm" variant="outline" aria-label={`Retry ${attachment.name}`} onClick={onRetry}>
            Retry
          </Button>
        ) : null}
        {onRemove ? (
          <AttachmentActions>
            <AttachmentAction aria-label={`Remove ${attachment.name}`} onClick={onRemove}>
              <X />
            </AttachmentAction>
          </AttachmentActions>
        ) : null}
      </Attachment>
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
