import { ChevronRightIcon } from "lucide-react-native";
import { Pressable, View, type ViewProps } from "react-native";
import { Icon, Text, TextClassContext, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";
import { Collapsible, CollapsibleContent, useCollapsible } from "./collapsible.native";

const Trace = createBox("w-full min-w-0 flex-col gap-2");

const STATUS_TEXT = {
  default: "text-muted-foreground",
  running: "text-muted-foreground",
  error: "text-destructive",
  pending: "text-muted-foreground opacity-60",
} as const;

function TraceLine({ className, children, status, ...props }: BoxProps & { status?: "running" | "error" | "pending" }) {
  return (
    <View className={cn("max-w-full min-w-0 shrink flex-row items-center gap-2", className)} {...(props as ViewProps)}>
      <TextClassContext.Provider value={STATUS_TEXT[status ?? "default"]}>
        {textChildren(children)}
      </TextClassContext.Provider>
    </View>
  );
}

const TraceIcon = createBox("size-4 shrink-0 items-center justify-center");

function TraceTitle({ className, children }: BoxProps) {
  return (
    <Text numberOfLines={1} className={cn("min-w-0 shrink", className)}>
      {children}
    </Text>
  );
}

function TraceDescription({ className, children }: BoxProps) {
  return <Text className={cn("shrink-0 text-muted-foreground opacity-70", className)}>{children}</Text>;
}

function TraceCollapsible({ className, children, ...props }: BoxProps) {
  return (
    <Collapsible className={cn("w-full min-w-0 flex-col", className)} {...props}>
      {children}
    </Collapsible>
  );
}

function TraceCollapsibleTrigger({ className, children }: BoxProps) {
  const { open, setOpen } = useCollapsible();
  return (
    <Pressable
      aria-expanded={open}
      onPress={() => setOpen(!open)}
      className={cn("max-w-full min-w-0 flex-row items-center gap-1 self-start rounded-control", className)}
    >
      {textChildren(children)}
      <TraceIcon>
        <Icon as={ChevronRightIcon} className={cn("text-muted-foreground", open && "rotate-90")} />
      </TraceIcon>
    </Pressable>
  );
}

function TraceCollapsibleContent({ className, children }: BoxProps) {
  return (
    <CollapsibleContent>
      <View className={cn("mt-2 mb-1 ml-[7px] min-w-0 border-l border-border pr-1 pl-4", className)}>
        <TextClassContext.Provider value="text-muted-foreground leading-[22.75px]">
          {textChildren(children)}
        </TextClassContext.Provider>
      </View>
    </CollapsibleContent>
  );
}

export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
};
