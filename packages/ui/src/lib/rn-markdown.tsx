/**
 * Native Bot Markdown. Same parser as web (`@tanstack/markdown/parser` + the streaming extension),
 * so the block structure is identical; blocks map to React Native views with the `typeset-chat`
 * values (14 px, line height 1.6, 1em flow, muted code, 2 px quote rule). Why not an Expo DOM
 * component: a WebView per bubble costs ~100 ms and memory per message and cannot size itself to
 * the text without a layout jump; the AST maps 1:1 to native text, so native wins.
 */
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { parseMarkdown } from "@tanstack/markdown/parser";
import type { BlockNode, InlineNode } from "@tanstack/markdown";
import * as React from "react";
import { Linking, ScrollView, View } from "react-native";
import type { MessageFileName } from "../components/chat/chat-message.types";
import { AppLogo } from "../components/brand/app-logo.native";
import { appLogo } from "./app-logos";
import { APP_TAG, appMentions } from "./app-mentions";
import { markFileNames } from "./message-file-names";
import { Text, cn } from "./rn";

const STREAMING = [streamingMarkdownExtension()];

/** typeset-chat: 14 px with line height 1.6 (22.4). */
const BODY = "text-sm leading-[22.4px]";

function safeOpen(url: string) {
  if (/^https?:\/\//.test(url) || url.startsWith("mailto:")) void Linking.openURL(url);
}

function inline(nodes: readonly InlineNode[], key = "i", inverted = false): React.ReactNode[] {
  const fg = inverted ? "text-primary-foreground" : "";
  return nodes.map((node, i) => {
    const k = `${key}.${i}`;
    switch (node.type) {
      case "text":
        return node.value;
      case "inlineCode":
        return (
          <Text
            key={k}
            className={cn(
              "font-mono text-xs",
              inverted ? "bg-primary-foreground/15 text-primary-foreground" : "bg-card text-foreground",
            )}
          >
            {` ${node.value} `}
          </Text>
        );
      case "strong":
        return (
          <Text key={k} className={cn("font-semibold", fg)}>
            {inline(node.children, k, inverted)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={k} className={cn("italic", fg)}>
            {inline(node.children, k, inverted)}
          </Text>
        );
      case "strike":
        return (
          <Text key={k} className={cn("line-through", fg)}>
            {inline(node.children, k, inverted)}
          </Text>
        );
      case "link":
        return (
          <Text key={k} role="link" className={cn("font-medium underline", fg)} onPress={() => safeOpen(node.href)}>
            {inline(node.children, k, inverted)}
          </Text>
        );
      case "image":
        return node.alt;
      case "break":
        return "\n";
      case "footnoteReference":
        return `[${node.number}]`;
      case "inlineComponent": {
        if (node.name === APP_TAG) {
          const logo = appLogo(node.properties?.toolkit ?? "");
          return (
            <Text key={k} className={cn("font-medium", fg)}>
              {logo && (
                // React Native puts an inline view on the baseline and ignores its margins. It also cannot
                // draw one chip behind the logo and the name, so a mention has no background here.
                <View className="h-3.5 w-[18px]">
                  <AppLogo app={logo} size={14} className="translate-y-0.5 rounded-sm bg-white" />
                </View>
              )}
              {inline(node.children, k, inverted)}
            </Text>
          );
        }
        const id = node.properties?.id;
        if (id === undefined) return inline(node.children, k, inverted);
        // The nested text has the press, because React Native has no inline view.
        return (
          <OpenFile.Consumer key={k}>
            {(open) => (
              <Text
                className={cn("font-medium", inverted ? "bg-primary-foreground/20" : "bg-card", fg)}
                accessibilityRole={open && "button"}
                onPress={open && (() => open(id))}
              >
                {inline(node.children, k, inverted)}
              </Text>
            )}
          </OpenFile.Consumer>
        );
      }
      default:
        return null;
    }
  });
}

const OpenFile = React.createContext<((id: string) => void) | undefined>(undefined);

const HEADING: Record<number, string> = {
  1: "text-2xl leading-[31px] font-semibold",
  2: "text-[17.5px] leading-[24.5px] font-semibold",
  3: "text-[15.75px] leading-[22.8px] font-semibold",
  4: "text-sm leading-[21px] font-semibold",
  5: "text-xs leading-[18px] font-medium",
  6: "text-xs leading-[18px] font-medium uppercase",
};

function block(node: BlockNode, key: string, first: boolean, inverted = false, selectable = true): React.ReactNode {
  const gap = first ? "" : inverted ? "mt-[9px]" : "mt-[14px]";
  const fg = inverted ? "text-primary-foreground" : "";
  const mutedFg = inverted ? "text-primary-foreground/75" : "text-muted-foreground";
  const borderColor = inverted ? "border-primary-foreground/30" : "border-border";
  switch (node.type) {
    case "paragraph":
      return (
        <Text key={key} selectable={selectable} className={cn(BODY, fg, gap)}>
          {inline(node.children, key, inverted)}
        </Text>
      );
    case "heading":
      return (
        <Text key={key} role="heading" className={cn(HEADING[node.depth], node.depth >= 5 ? mutedFg : fg, gap)}>
          {inline(node.children, key, inverted)}
        </Text>
      );
    case "code":
      return (
        <ScrollView
          key={key}
          horizontal
          className={cn(
            "grow-0 rounded-surface",
            inverted ? "bg-primary-foreground/15" : "border border-border bg-card",
            first ? "" : inverted ? "mt-[9px]" : "mt-4",
          )}
          contentContainerClassName={inverted ? "px-[10.5px] py-[7px]" : "px-[14px] py-[10.5px]"}
        >
          <Text selectable={selectable} className={cn("font-mono text-[12.25px] leading-[18.4px]", fg)}>
            {node.value.replace(/\n$/, "")}
          </Text>
        </ScrollView>
      );
    case "list":
      return (
        <View key={key} className={cn("gap-1", gap)}>
          {node.items.map((item, i) => (
            <View key={`${key}.${i}`} className="flex-row">
              <Text className={cn(BODY, "min-w-6 pr-1", mutedFg)}>
                {item.checked === undefined
                  ? node.ordered
                    ? `${(node.start ?? 1) + i}.`
                    : "•"
                  : item.checked
                    ? "☑"
                    : "☐"}
              </Text>
              <View className="flex-1">
                {item.children.map((c, j) => block(c, `${key}.${i}.${j}`, j === 0, inverted, selectable))}
              </View>
            </View>
          ))}
        </View>
      );
    case "blockquote":
      return (
        <View key={key} className={cn("border-l-2 pl-[14px]", borderColor, gap)}>
          {node.children.map((c, j) => block(c, `${key}.${j}`, j === 0, inverted, selectable))}
        </View>
      );
    case "table":
      return (
        <ScrollView key={key} horizontal className={cn("grow-0", gap)}>
          <View>
            <View className={cn("flex-row border-b", borderColor)}>
              {node.header.map((cell, i) => (
                <Text key={i} className={cn(BODY, fg, "min-w-24 px-2 py-1 font-semibold")}>
                  {inline(cell.children, `${key}.h${i}`, inverted)}
                </Text>
              ))}
            </View>
            {node.rows.map((row, r) => (
              <View key={r} className={cn("flex-row border-b", borderColor)}>
                {row.map((cell, i) => (
                  <Text key={i} className={cn(BODY, fg, "min-w-24 px-2 py-1")}>
                    {inline(cell.children, `${key}.${r}.${i}`, inverted)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    case "thematicBreak":
      return (
        <View
          key={key}
          className={cn("h-px", inverted ? "bg-primary-foreground/30" : "bg-border", first ? "" : "my-[14px]")}
        />
      );
    case "callout":
    case "component":
      return (
        <View key={key} className={gap}>
          {node.children.map((c, j) => block(c, `${key}.${j}`, j === 0, inverted, selectable))}
        </View>
      );
    case "footnotes":
      return (
        <View key={key} className={cn("gap-1", gap)}>
          {node.items.map((item) => (
            <View key={item.id} className="flex-row gap-1">
              <Text className={cn("text-xs", mutedFg)}>{item.number}.</Text>
              <View className="flex-1">
                {item.children.map((c, j) => block(c, `${key}.${item.id}.${j}`, j === 0, inverted, selectable))}
              </View>
            </View>
          ))}
        </View>
      );
    case "html":
      return null;
    default:
      return null;
  }
}

/** Renders Markdown with the chat typeset look. `streaming` hides half-typed trailing blocks. */
export function NativeMarkdown({
  source,
  fileNames,
  onOpenFile,
  streaming = false,
  inverted = false,
  selectable = true,
  className,
}: {
  source: string;
  fileNames?: readonly MessageFileName[];
  onOpenFile?: (id: string) => void;
  streaming?: boolean;
  inverted?: boolean;
  /** `false`: press and hold belongs to the message menu. */
  selectable?: boolean;
  className?: string;
}) {
  const doc = React.useMemo(() => {
    const marked = fileNames?.length ? markFileNames(source, fileNames) : null;
    const extensions = marked
      ? [marked.extension, appMentions]
      : streaming
        ? STREAMING
        : source.includes("@")
          ? [appMentions]
          : undefined;
    return parseMarkdown(marked?.source ?? source, { extensions, allowHtml: false });
  }, [source, fileNames, streaming]);
  return (
    <OpenFile.Provider value={onOpenFile}>
      <View className={className}>
        {doc.children.map((node, i) => block(node, String(i), i === 0, inverted, selectable))}
      </View>
    </OpenFile.Provider>
  );
}
