import { Copy, File, Pencil, RefreshCw, X } from "lucide-react-native";
import { Image, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { NativeMarkdown } from "../../lib/rn-markdown";
import { DuckAvatar } from "../brand/duck-avatar.native";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../ui/attachment.native";
import { Bubble, BubbleContent } from "../ui/bubble.native";
import { Button } from "../ui/button.native";
import { Message, MessageContent, MessageHeader } from "../ui/message.native";
import type {
  BotMarkdownProps,
  ChatMessageFooterProps,
  ChatMessageProps,
  ChatTurnProps,
  MessageAttachmentProps,
} from "./chat-message.types";
import { attachmentNote } from "./model";

/** Bot Markdown: same `@tanstack/markdown` parser as web, drawn with native text (typeset-chat look). */
export function BotMarkdown({ children, streaming = false, className }: BotMarkdownProps) {
  return <NativeMarkdown source={children} streaming={streaming} className={className} />;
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
  viewport = "mobile",
  className,
}: ChatMessageProps) {
  const bot = sender === "bot";
  // Only cards follow, for example a Secret request: the header says who asked.
  const empty = header !== undefined && text === "" && !children;
  return (
    <Message align={bot ? "start" : "end"} className={className}>
      <MessageContent className="gap-2">
        {header ? (
          <MessageHeader className="gap-1.5 px-0">
            <DuckAvatar character={header.character} size={20} />
            <Text className="font-medium text-foreground">{header.name}</Text>
            {header.meta ? <Text className="font-normal text-muted-foreground">{header.meta}</Text> : null}
          </MessageHeader>
        ) : null}
        {empty ? null : (
          <Bubble
            variant={bot ? "secondary" : "default"}
            align={bot ? "start" : "end"}
            className={viewport === "mobile" ? "max-w-[318px]" : "max-w-[478px]"}
          >
            <BubbleContent className="rounded-bubble px-3 py-2.5">
              {children ??
                (bot ? (
                  <BotMarkdown streaming={streaming}>{text ?? ""}</BotMarkdown>
                ) : (
                  <NativeMarkdown source={text ?? ""} inverted />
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
      <View className={cn("h-7 flex-row items-center justify-end", props.className)}>
        <Text className="text-muted-foreground">{props.status ?? "Waiting…"}</Text>
      </View>
    );
  }
  if (props.type === "user-actions") {
    return (
      <View className={cn("h-7 flex-row items-center justify-end gap-1", props.className)}>
        <Button variant="ghost" size="icon-sm" aria-label="Edit" onPress={props.onEdit}>
          <Icon as={Pencil} className="text-muted-foreground" />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Copy" onPress={props.onCopy}>
          <Icon as={Copy} className="text-muted-foreground" />
        </Button>
      </View>
    );
  }
  return (
    <View className={cn("-ml-1.5 h-7 flex-row items-center gap-1", props.className)}>
      <Button variant="ghost" size="icon-sm" aria-label="Copy" onPress={props.onCopy}>
        <Icon as={Copy} className="text-muted-foreground" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Retry" onPress={props.onRetry}>
        <Icon as={RefreshCw} className="text-muted-foreground" />
      </Button>
    </View>
  );
}

/** A file in a sent message (above the bubble) or a chip in the Composer. */
export function MessageAttachment({ attachment, align = "end", onRetry, onRemove, className }: MessageAttachmentProps) {
  const row = cn("flex-row", align === "end" ? "justify-end" : "justify-start", className);
  if (attachment.kind === "image" && attachment.src && !onRemove) {
    return (
      <View className={row}>
        <Image
          source={{ uri: attachment.src }}
          accessibilityLabel={attachment.name}
          className="h-[150px] w-[200px] rounded-surface border border-border bg-muted"
          resizeMode="cover"
        />
      </View>
    );
  }
  const error = attachment.state === "error";
  const note = attachmentNote(attachment);
  return (
    <View className={row}>
      <Attachment
        size="sm"
        state={attachment.state === "uploading" ? "uploading" : error ? "error" : "done"}
        className="max-w-[260px] rounded-control pr-1"
      >
        <AttachmentMedia
          variant={attachment.kind === "image" && attachment.src ? "image" : "icon"}
          className="rounded-control"
        >
          {attachment.kind === "image" && attachment.src ? (
            <Image source={{ uri: attachment.src }} className="size-full" resizeMode="cover" />
          ) : (
            <Icon as={File} />
          )}
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle className="text-sm">{attachment.name}</AttachmentTitle>
          {note ? (
            <AttachmentDescription className={cn("text-sm", error && "text-destructive")}>{note}</AttachmentDescription>
          ) : null}
        </AttachmentContent>
        {error && onRetry ? (
          <Button size="sm" variant="outline" aria-label={`Retry ${attachment.name}`} onPress={onRetry}>
            Retry
          </Button>
        ) : null}
        {onRemove ? (
          <AttachmentActions>
            <AttachmentAction aria-label={`Remove ${attachment.name}`} onPress={onRemove}>
              <Icon as={X} />
            </AttachmentAction>
          </AttachmentActions>
        ) : null}
      </Attachment>
    </View>
  );
}

/** One turn: messages, trace and cards stacked with `spacing/1`. */
export function ChatTurn({ children, className }: ChatTurnProps) {
  return <View className={cn("flex-col gap-1", className)}>{children}</View>;
}
