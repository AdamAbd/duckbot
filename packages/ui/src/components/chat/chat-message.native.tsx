import { Children, isValidElement } from "react";
import { View } from "react-native";
import { Text, cn } from "../../lib/rn";
import type { BotTint } from "../../lib/types";
import { NativeMarkdown } from "../../lib/rn-markdown";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Bubble, BubbleContent } from "../ui/bubble.native";
import { Message, MessageContent, MessageHeader } from "../ui/message.native";
import type { BotMarkdownProps, ChatMessageFooterProps, ChatMessageProps, ChatTurnProps } from "./chat-message.types";
import { MessageActions } from "./message-actions.native";
import { WorkedTrace } from "./worked-trace.native";

const TINT: Record<BotTint, string> = {
  "chief-of-staff": "bg-tint-chief-of-staff",
  "research-bot": "bg-tint-research-bot",
  "code-bot": "bg-tint-code-bot",
  blue: "bg-tint-blue",
  violet: "bg-tint-violet",
  pink: "bg-tint-pink",
  cyan: "bg-tint-cyan",
  yellow: "bg-tint-yellow",
};

/** Bot Markdown: same `@tanstack/markdown` parser as web, drawn with native text (typeset-chat look). */
export function BotMarkdown({ children, fileNames, onOpenFile, streaming = false, className }: BotMarkdownProps) {
  return (
    <NativeMarkdown
      source={children}
      fileNames={fileNames}
      onOpenFile={onOpenFile}
      streaming={streaming}
      className={className}
    />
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
  viewport = "mobile",
  actions,
  reactions,
  className,
}: ChatMessageProps) {
  const bot = sender === "bot";
  // Only cards follow, for example a Secret request: the header says who asked.
  const empty = header !== undefined && text === "" && !children;
  const width = viewport === "mobile" ? "max-w-[318px]" : "max-w-[478px]";
  // With actions, press and hold opens the menu and not the text selection of the system.
  const selectable = !actions;
  const bubble = empty ? null : (
    <Bubble
      variant={bot ? "secondary" : "default"}
      align={bot ? "start" : "end"}
      className={actions ? "max-w-full" : width}
    >
      <BubbleContent className={cn("rounded-bubble px-3", compact ? "py-2" : "py-2.5", bot && tint && TINT[tint])}>
        {children ??
          (bot ? (
            <NativeMarkdown source={text ?? ""} streaming={streaming} selectable={selectable} />
          ) : (
            <NativeMarkdown
              source={text ?? ""}
              fileNames={fileNames}
              onOpenFile={onOpenFile}
              inverted
              selectable={selectable}
            />
          ))}
      </BubbleContent>
    </Bubble>
  );
  return (
    <Message align={bot ? "start" : "end"} className={className}>
      {header ? <DuckAvatar character={header.character} size={32} className="self-end" /> : null}
      <MessageContent className={compact ? "gap-0" : header ? "gap-1" : "gap-2"}>
        {header ? (
          <MessageHeader className="gap-2">
            <Text className="shrink text-xs font-medium text-muted-foreground">{header.name}</Text>
            {header.meta ? <Text className="font-normal text-muted-foreground">· {header.meta}</Text> : null}
          </MessageHeader>
        ) : null}
        {bubble && actions ? (
          <MessageActions sender={sender} actions={actions} reactions={reactions} text={text} className={width}>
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
    <View className={cn("h-7 flex-row items-center justify-end", className)}>
      <Text className="text-muted-foreground">{status}</Text>
    </View>
  );
}

/** L22 gives the Worked Trace more space than adjacent bubbles from one sender. */
export function ChatTurn({ children, className }: ChatTurnProps) {
  const hasTrace = Children.toArray(children).some((child) => isValidElement(child) && child.type === WorkedTrace);
  return <View className={cn("flex-col", hasTrace ? "gap-3" : "gap-1", className)}>{children}</View>;
}
