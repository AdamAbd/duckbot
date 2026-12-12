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
import { Text, cn } from "./rn";

const STREAMING = [streamingMarkdownExtension()];

/** typeset-chat: 14 px with line height 1.6 (22.4). */
const BODY = "text-sm leading-[22.4px]";

function safeOpen(url: string) {
  if (/^https?:\/\//.test(url) || url.startsWith("mailto:")) void Linking.openURL(url);
}

function inline(nodes: readonly InlineNode[], key = "i"): React.ReactNode[] {
  return nodes.map((node, i) => {
    const k = `${key}.${i}`;
    switch (node.type) {
      case "text":
        return node.value;
      case "inlineCode":
        return (
          <Text key={k} className="bg-muted font-mono text-xs">
            {` ${node.value} `}
          </Text>
        );
      case "strong":
        return (
          <Text key={k} className="font-semibold">
            {inline(node.children, k)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={k} className="italic">
            {inline(node.children, k)}
          </Text>
        );
      case "strike":
        return (
          <Text key={k} className="line-through">
            {inline(node.children, k)}
          </Text>
        );
      case "link":
        return (
          <Text key={k} className="font-medium underline" onPress={() => safeOpen(node.href)}>
            {inline(node.children, k)}
          </Text>
        );
      case "image":
        return node.alt;
      case "break":
        return "\n";
      case "footnoteReference":
        return `[${node.number}]`;
      case "inlineComponent":
        return inline(node.children, k);
      default:
        return null;
    }
  });
}

const HEADING: Record<number, string> = {
  1: "text-2xl leading-[31px] font-semibold",
  2: "text-[17.5px] leading-[24.5px] font-semibold",
  3: "text-[15.75px] leading-[22.8px] font-semibold",
  4: "text-sm leading-[21px] font-semibold",
  5: "text-xs leading-[18px] font-medium text-muted-foreground",
  6: "text-xs leading-[18px] font-medium uppercase text-muted-foreground",
};

function block(node: BlockNode, key: string, first: boolean): React.ReactNode {
  const gap = first ? "" : "mt-[14px]";
  switch (node.type) {
    case "paragraph":
      return (
        <Text key={key} className={cn(BODY, gap)}>
          {inline(node.children, key)}
        </Text>
      );
    case "heading":
      return (
        <Text key={key} role="heading" className={cn(HEADING[node.depth], gap)}>
          {inline(node.children, key)}
        </Text>
      );
    case "code":
      return (
        <ScrollView
          key={key}
          horizontal
          className={cn("grow-0 rounded-surface bg-muted", first ? "" : "mt-4")}
          contentContainerClassName="px-[14px] py-[10.5px]"
        >
          <Text selectable className="font-mono text-[12.25px] leading-[18.4px]">
            {node.value.replace(/\n$/, "")}
          </Text>
        </ScrollView>
      );
    case "list":
      return (
        <View key={key} className={cn("gap-1", gap)}>
          {node.items.map((item, i) => (
            <View key={`${key}.${i}`} className="flex-row">
              <Text className={cn(BODY, "w-6 text-muted-foreground")}>
                {item.checked === undefined
                  ? node.ordered
                    ? `${(node.start ?? 1) + i}.`
                    : "•"
                  : item.checked
                    ? "☑"
                    : "☐"}
              </Text>
              <View className="flex-1">{item.children.map((c, j) => block(c, `${key}.${i}.${j}`, j === 0))}</View>
            </View>
          ))}
        </View>
      );
    case "blockquote":
      return (
        <View key={key} className={cn("border-l-2 border-border pl-[14px]", gap)}>
          {node.children.map((c, j) => block(c, `${key}.${j}`, j === 0))}
        </View>
      );
    case "table":
      return (
        <ScrollView key={key} horizontal className={cn("grow-0", gap)}>
          <View>
            <View className="flex-row border-b border-border">
              {node.header.map((cell, i) => (
                <Text key={i} className={cn(BODY, "min-w-24 px-2 py-1 font-semibold")}>
                  {inline(cell.children, `${key}.h${i}`)}
                </Text>
              ))}
            </View>
            {node.rows.map((row, r) => (
              <View key={r} className="flex-row border-b border-border">
                {row.map((cell, i) => (
                  <Text key={i} className={cn(BODY, "min-w-24 px-2 py-1")}>
                    {inline(cell.children, `${key}.${r}.${i}`)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    case "thematicBreak":
      return <View key={key} className={cn("h-px bg-border", first ? "" : "my-[14px]")} />;
    case "callout":
    case "component":
      return (
        <View key={key} className={gap}>
          {node.children.map((c, j) => block(c, `${key}.${j}`, j === 0))}
        </View>
      );
    case "footnotes":
      return (
        <View key={key} className={cn("gap-1", gap)}>
          {node.items.map((item) => (
            <View key={item.id} className="flex-row gap-1">
              <Text className="text-xs text-muted-foreground">{item.number}.</Text>
              <View className="flex-1">{item.children.map((c, j) => block(c, `${key}.${item.id}.${j}`, j === 0))}</View>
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
  streaming = false,
  className,
}: {
  source: string;
  streaming?: boolean;
  className?: string;
}) {
  const doc = React.useMemo(
    () => parseMarkdown(source, { extensions: streaming ? STREAMING : undefined, allowHtml: false }),
    [source, streaming],
  );
  return <View className={className}>{doc.children.map((node, i) => block(node, String(i), i === 0))}</View>;
}
