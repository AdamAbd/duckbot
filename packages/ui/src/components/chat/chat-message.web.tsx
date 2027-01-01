import { Markdown } from "@tanstack/markdown/react";
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { FileText } from "lucide-react";
import { createContext, memo, useContext, useMemo, type KeyboardEvent } from "react";
import { cn } from "../../lib/cn";
import type { BotTint } from "../../lib/types";
import { FILE_NAME_TAG, markFileNames } from "../../lib/message-file-names";
import { appLogo } from "../../lib/app-logos";
import { APP_TAG, appMentions } from "../../lib/app-mentions";
import { AppLogo } from "../brand/app-logo";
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

// New chunks update the whole thread. Parse only messages whose source or rendering options changed.
const MessageMarkdown = memo(Markdown);
const STREAMING = [streamingMarkdownExtension()];

const OpenFile = createContext<((id: string) => void) | undefined>(undefined);

/** **File Name** in a bubble. Inline, so that a copy of the text has the name and no line breaks. */
function FileName({ id, name }: { id: string; name: string }) {
  const open = useContext(OpenFile);
  const onOpen = open && (() => open(id));
  return (
    <span
      data-file-name=""
      title={name}
      {...(onOpen
        ? {
            role: "button",
            tabIndex: 0,
            onClick: onOpen,
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onOpen();
            },
          }
        : {})}
      className={cn(
        "rounded-sm bg-[color-mix(in_oklab,currentColor_18%,transparent)] box-decoration-clone px-1 py-0.5 font-medium",
        onOpen && "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-current",
      )}
    >
      <FileText className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
      <bdi>{name}</bdi>
    </span>
  );
}

function AppMention({ toolkit, text }: { toolkit: string; text: string }) {
  const logo = appLogo(toolkit);
  return logo ? (
    <span className="rounded-sm bg-[color-mix(in_oklab,currentColor_18%,transparent)] box-decoration-clone px-1 py-0.5 font-medium">
      <AppLogo app={logo} size={14} className="mr-1 inline rounded-sm bg-white align-[-2px]" />
      {text}
    </span>
  ) : (
    text
  );
}

const INLINE = { [FILE_NAME_TAG]: FileName, [APP_TAG]: AppMention };

/** Bot Markdown: `@tanstack/markdown/react` inside `shadcn/typeset` with the Chat preset. */
export function BotMarkdown({ children, fileNames, onOpenFile, streaming = false, className }: BotMarkdownProps) {
  const marked = useMemo(() => (fileNames?.length ? markFileNames(children, fileNames) : null), [children, fileNames]);
  if (marked || (!streaming && children.includes("@"))) {
    return (
      <OpenFile.Provider value={onOpenFile}>
        <div data-slot="bot-markdown" className={cn("typeset typeset-chat", className)}>
          <Markdown extensions={marked ? [marked.extension, appMentions] : [appMentions]} components={INLINE}>
            {marked?.source ?? children}
          </Markdown>
        </div>
      </OpenFile.Provider>
    );
  }
  return (
    <div data-slot="bot-markdown" className={cn("typeset typeset-chat", className)}>
      <MessageMarkdown extensions={streaming ? STREAMING : undefined}>{children}</MessageMarkdown>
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
  fileNames,
  onOpenFile,
  children,
  streaming,
  header,
  compact,
  tint,
  viewport = "desktop",
  actions,
  reactions,
  className,
}: ChatMessageProps) {
  const bot = sender === "bot";
  // Only cards follow, for example a Secret request: the header says who asked.
  const empty = header !== undefined && text === "" && !children;
  // A code block or a table does not wrap, so it needs the limit of the window too.
  const width = viewport === "mobile" ? "max-w-[min(318px,100%)]" : "max-w-[min(478px,100%)]";
  const bubble = empty ? null : (
    <Bubble
      variant={bot ? "secondary" : "default"}
      align={bot ? "start" : "end"}
      className={cn(actions ? "max-w-full" : width, bot && tint && TINT[tint])}
    >
      {/* Long unbroken text (ids, JSON) wraps inside the bubble instead of being cut off. */}
      <BubbleContent
        style={{ borderRadius: "var(--radius-bubble, 24px)" }}
        className={cn(
          "min-w-0 rounded-bubble px-3.25 text-sm leading-[22.75px] [overflow-wrap:anywhere] [&_p]:whitespace-pre-line [&_p+p]:mt-2.5",
          compact ? "py-2" : "py-2.5",
        )}
      >
        {children ??
          (bot ? (
            <BotMarkdown streaming={streaming}>{text ?? ""}</BotMarkdown>
          ) : (
            <BotMarkdown className="typeset-chat-user" fileNames={fileNames} onOpenFile={onOpenFile}>
              {text ?? ""}
            </BotMarkdown>
          ))}
      </BubbleContent>
    </Bubble>
  );
  return (
    <Message data-slot="chat-message" data-sender={sender} align={bot ? "start" : "end"} className={className}>
      {header ? <DuckAvatar character={header.character} size={32} className="self-end" /> : null}
      <MessageContent className={cn(compact ? "gap-0" : header ? "gap-1" : "gap-2", actions && "@container")}>
        {header ? (
          <MessageHeader className="gap-2 font-normal">
            <span className="min-w-0 truncate text-xs font-medium">{header.name}</span>
            {header.meta ? <span className="shrink-0">· {header.meta}</span> : null}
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
