import { ChevronDown, ChevronRight, CircleAlert } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from "../ui/code-block.native";
import { Spinner } from "../ui/spinner.native";
import { workedTraceLabel } from "./mapping";
import type { TraceActor } from "./model";
import type { WorkRowProps, WorkedTraceProps } from "./worked-trace.types";

function Actor({ actor }: { actor: TraceActor }) {
  return (
    <View className="min-w-0 shrink flex-row items-center gap-1.5">
      {actor.kind === "bot" ? <DuckAvatar character={actor.character} size={16} /> : <AppLogo app={actor.logo} />}
      <Text numberOfLines={1} className="min-w-0 shrink text-muted-foreground">
        {actor.name} ·
      </Text>
    </View>
  );
}

function Thinking({ text }: { text: string }) {
  return (
    <View className="border-l border-border pl-3">
      <Text numberOfLines={3} className="text-muted-foreground">
        {text}
      </Text>
    </View>
  );
}

function IO({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-col gap-2">
      <Text className="text-muted-foreground">{label}</Text>
      <CodeBlock>
        <View className="absolute top-2 right-2 z-10">
          <CodeBlockCopyButton value={value} />
        </View>
        <View className="mr-12">
          <CodeBlockContent className="py-3 pr-0">{value}</CodeBlockContent>
        </View>
      </CodeBlock>
    </View>
  );
}

/**
 * One step line of a Worked Trace ("Work Row"). Failed steps are destructive with `circle-alert`.
 * In Advanced Mode a step opens to show its input and output.
 */
export function WorkRow({ step, mode = "simple" }: WorkRowProps) {
  const [open, setOpen] = useState(false);
  const failed = step.status === "error";
  const line = (
    <View
      className={cn("min-h-5 min-w-0 shrink flex-row items-center gap-2", step.status === "pending" && "opacity-60")}
    >
      {failed ? <Icon as={CircleAlert} className="text-destructive" /> : null}
      {step.status === "running" ? <Spinner className="size-4" /> : null}
      <Text numberOfLines={1} className={cn("min-w-0 shrink", failed ? "text-destructive" : "text-muted-foreground")}>
        {step.label}
      </Text>
    </View>
  );
  const canOpen = mode === "advanced" && Boolean(step.input ?? step.output);
  if (!canOpen) return line;
  return (
    <View className="flex-col gap-3">
      <Pressable
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        className="flex-row items-center gap-1 self-start rounded-control"
      >
        {line}
        <Icon as={open ? ChevronDown : ChevronRight} className="text-muted-foreground" />
      </Pressable>
      {open ? (
        <View className="flex-col gap-3">
          {step.input ? <IO label="Input" value={step.input} /> : null}
          {step.output ? <IO label="Output" value={step.output} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Worked Trace: the one quiet row per Bot work turn (chat.md).
 * Working shows only the current step and elapsed time, never thinking text.
 * Done/Stopped fold; a tap opens the steps. Failed stays open and its failed steps never fold away.
 */
export function WorkedTrace({
  state,
  steps,
  elapsedMs,
  thinkingAfter,
  children,
  actor,
  mode = "simple",
  label,
  open,
  defaultOpen,
  onOpenChange,
  className,
}: WorkedTraceProps) {
  const [innerOpen, setInnerOpen] = useState<boolean>();
  // The same row works first and can fail later, so the state decides until the User does.
  const isOpen = open ?? innerOpen ?? defaultOpen ?? state === "failed";
  const setOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  const text = label ?? workedTraceLabel({ state, steps, elapsedMs });

  if (state === "working" && actor?.kind !== "agent") {
    return (
      <View role="status" className={cn("flex-row items-center gap-2", className)}>
        <Spinner className="size-4" />
        {actor ? <DuckAvatar character={actor.character} size={16} /> : null}
        <Text className="min-w-0 shrink text-muted-foreground">{actor ? `${actor.name} · ${text}` : text}</Text>
      </View>
    );
  }

  const advanced = mode === "advanced";
  const failedSteps = steps.filter((s) => s.status === "error");
  return (
    <View className={cn("flex-col gap-2", className)}>
      <Pressable
        aria-expanded={isOpen}
        onPress={() => setOpen(!isOpen)}
        className="flex-row items-center gap-1 self-start rounded-control"
      >
        {state === "working" ? <Spinner className="size-4" /> : null}
        {actor ? <Actor actor={actor} /> : null}
        <Text className="text-muted-foreground">{text}</Text>
        <Icon as={isOpen ? ChevronDown : ChevronRight} className="text-muted-foreground" />
      </Pressable>
      {isOpen ? (
        <View className="flex-col gap-2">
          {steps.map((step) => (
            <View key={step.id} className="flex-col gap-2">
              {advanced && step.thinkingBefore ? <Thinking text={step.thinkingBefore} /> : null}
              <WorkRow step={step} mode={mode} />
            </View>
          ))}
          {advanced && thinkingAfter ? <Thinking text={thinkingAfter} /> : null}
          {children}
        </View>
      ) : failedSteps.length > 0 ? (
        <View className="flex-col gap-2">
          {failedSteps.map((step) => (
            <WorkRow key={step.id} step={step} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
