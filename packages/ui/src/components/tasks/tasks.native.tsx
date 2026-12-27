import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { RightPanel } from "../shell/app-shell.native";
import { Badge } from "../ui/badge.native";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs.native";
import type {
  BoardColumnProps,
  TaskCardProps,
  TaskDetailRowProps,
  TaskPanelProps,
  TasksToolbarProps,
  TasksView,
} from "./tasks.types";

/** Mobile has no drag: the Task detail moves a Task (`dragId` and `onDropTask` are ignored). */
export function TaskCard({
  title,
  detail,
  attention,
  meta = [],
  lease,
  labels = [],
  bot,
  character,
  state = "default",
  selected = false,
  onSelect,
  className,
}: TaskCardProps) {
  const body = (
    <>
      <Text className={cn("font-medium", state === "done" && "font-normal text-muted-foreground")}>{title}</Text>
      {attention ? (
        <Text className="text-warning">{attention}</Text>
      ) : detail ? (
        <Text className="text-muted-foreground">{detail}</Text>
      ) : null}
      {meta.length > 0 ? <Text className="text-muted-foreground">{meta.join(" · ")}</Text> : null}
      {lease ? <Text className="text-muted-foreground">{lease}</Text> : null}
      {labels.length > 0 ? (
        <View className="flex-row flex-wrap gap-1">
          {labels.map((l) => (
            <Badge key={l} variant="secondary">
              <Text className="text-xs">{l}</Text>
            </Badge>
          ))}
        </View>
      ) : null}
      <View className="flex-row items-center gap-2">
        <DuckAvatar character={character} size={16} />
        <Text className="text-muted-foreground">{bot}</Text>
      </View>
    </>
  );
  const classes = cn(
    "w-full flex-col gap-2 rounded-surface border border-border bg-card shadow-solid-card p-3",
    selected && "border-foreground",
    className,
  );
  return onSelect ? (
    <Pressable role="button" onPress={onSelect} className={cn(classes, "active:bg-muted")}>
      {body}
    </Pressable>
  ) : (
    <View className={classes}>{body}</View>
  );
}

/** Mobile: columns scroll sideways (the parent puts them in a horizontal ScrollView). */
export function TaskBoard({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal nestedScrollEnabled contentContainerClassName="flex-row items-start gap-3 pb-2">
      {children}
    </ScrollView>
  );
}

export function BoardColumn({ label, count, children, className }: BoardColumnProps) {
  return (
    <View aria-label={label} className={cn("w-64 shrink-0 flex-col gap-2 rounded-surface bg-sidebar p-2", className)}>
      <View className="flex-row items-center gap-2 px-1">
        <Text className="font-medium">{label}</Text>
        {count !== undefined ? <Text className="text-muted-foreground">{count}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function TasksToolbar({ view, onViewChange, filter, className }: TasksToolbarProps) {
  return (
    <View className={cn("w-full flex-row flex-wrap items-center gap-2", className)}>
      {filter}
      <Tabs value={view} onValueChange={(v: string) => onViewChange?.(v as TasksView)} className="ml-auto">
        <TabsList>
          <TabsTrigger value="list">List</TabsTrigger>
          <TabsTrigger value="board">Board</TabsTrigger>
        </TabsList>
      </Tabs>
    </View>
  );
}

export function TaskPanel({ title, description, onClose, children, footer, className }: TaskPanelProps) {
  return (
    <RightPanel
      title={title}
      {...(description ? { description } : {})}
      {...(onClose ? { onClose } : {})}
      {...(footer ? { footer } : {})}
      {...(className ? { className } : {})}
    >
      <View className="flex-col gap-4 px-4 py-2">{children}</View>
    </RightPanel>
  );
}

export function TaskDetailRow({ label, children, className }: TaskDetailRowProps) {
  return (
    <View className={cn("flex-col gap-1", className)}>
      <Text className="text-muted-foreground">{label}</Text>
      <View className="flex-col gap-2">{children}</View>
    </View>
  );
}
