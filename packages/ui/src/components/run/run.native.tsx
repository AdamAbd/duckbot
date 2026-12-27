import { FileCode } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { WorkedTrace } from "../chat/worked-trace.native";
import { Badge } from "../ui/badge.native";
import { Button } from "../ui/button.native";
import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockLine, CodeBlockTitle } from "../ui/code-block.native";
import { Separator } from "../ui/separator.native";
import type { CodingAgentRunProps, DiffLineKind, SurfaceOutputProps } from "./run.types";

const LINE_VARIANT = { context: "default", added: "added", removed: "removed" } as const satisfies Record<
  DiffLineKind,
  "default" | "added" | "removed"
>;

export function CodingAgentRun({
  agent,
  mode,
  state,
  steps,
  elapsedMs,
  place,
  file,
  diff,
  output,
  onOpenRun,
  className,
}: CodingAgentRunProps) {
  return (
    <View className={cn("w-full flex-col gap-3", className)}>
      <WorkedTrace
        state={state}
        steps={steps}
        elapsedMs={elapsedMs}
        actor={{ kind: "agent", name: agent.name, logo: agent.logo }}
        mode={mode}
      >
        {!diff?.length && output && output.length > 0 ? (
          <CodeBlock accessibilityLabel={`${agent.name} output`}>
            <CodeBlockContent>
              {output.map((line, i) => (
                <CodeBlockLine key={i}>{line}</CodeBlockLine>
              ))}
            </CodeBlockContent>
          </CodeBlock>
        ) : null}
      </WorkedTrace>
      {place ? <Text className="text-muted-foreground">{place}</Text> : null}
      {diff && diff.length > 0 ? (
        <CodeBlock>
          {file ? (
            <CodeBlockHeader>
              <Icon as={FileCode} className="text-muted-foreground" />
              <CodeBlockTitle>{file}</CodeBlockTitle>
            </CodeBlockHeader>
          ) : null}
          <CodeBlockContent>
            {diff.map((line, i) => (
              <CodeBlockLine key={i} variant={LINE_VARIANT[line.kind]}>
                {line.text}
              </CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      ) : null}
      {onOpenRun ? (
        <View className="flex-row">
          <Button variant="outline" onPress={onOpenRun}>
            Open Run
          </Button>
        </View>
      ) : null}
    </View>
  );
}

export function SurfaceOutput({ metrics, items, secondaryAction, primaryAction, className }: SurfaceOutputProps) {
  return (
    <View className={cn("w-full flex-col gap-3", className)}>
      <View className="flex-row gap-3">
        {metrics.map((m) => (
          <View
            key={m.label}
            className="min-w-0 flex-1 flex-col gap-1 rounded-surface border border-border bg-card p-4"
          >
            <Text numberOfLines={1} className="text-muted-foreground">
              {m.label}
            </Text>
            <Text className="text-2xl font-semibold tracking-tight">{m.value}</Text>
          </View>
        ))}
      </View>
      {items && items.length > 0 ? (
        <View className="flex-col rounded-surface border border-border bg-card px-4 py-1.5">
          {items.map((item, i) => (
            <View key={item.id}>
              {i > 0 ? <Separator /> : null}
              <View className="h-9 flex-row items-center gap-2">
                <Text numberOfLines={1} className="min-w-0 flex-1">
                  {item.label}
                </Text>
                {item.badge ? <Badge variant="outline">{item.badge}</Badge> : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {secondaryAction || primaryAction ? (
        <View className="flex-row justify-end gap-2">
          {secondaryAction ? (
            <Button
              variant="outline"
              onPress={secondaryAction.onAction}
              disabled={secondaryAction.disabled}
              loading={secondaryAction.loading}
              loadingLabel={secondaryAction.loadingLabel}
            >
              {secondaryAction.label}
            </Button>
          ) : null}
          {primaryAction ? (
            <Button
              onPress={primaryAction.onAction}
              disabled={primaryAction.disabled}
              loading={primaryAction.loading}
              loadingLabel={primaryAction.loadingLabel}
            >
              {primaryAction.label}
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
