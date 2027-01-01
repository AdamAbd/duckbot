import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Children, isValidElement, useEffect, useRef, useState, type ComponentRef } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { ListCard } from "../list/list.native";
import { ActionDialog } from "../page/action-dialog.native";
import { RightPanel, TabBarSpace } from "../shell/app-shell.native";
import { Badge } from "../ui/badge.native";
import { Button } from "../ui/button.native";
import { CountBadge } from "../ui/count-badge.native";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs.native";
import type {
  BoardColumnProps,
  TaskBoardProps,
  TaskCardProps,
  TaskDetailRowProps,
  TaskPanelProps,
  TaskStatusSelectProps,
  TasksViewTabsProps,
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
      <View className="flex flex-col gap-1">
        <Text className={cn("font-semibold", state === "done" && "text-muted-foreground")}>{title}</Text>
        {attention ? (
          <Text className="text-warning">{attention}</Text>
        ) : detail ? (
          <Text className="text-muted-foreground">{detail}</Text>
        ) : null}
      </View>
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
      <View className="flex-row items-center gap-1.5">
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

/**
 * Mobile: one column fills the page, and a swipe shows the next one. The name, the count and the position stay
 * above the pages, so a screen reader keeps its place on the two buttons.
 */
export function TaskBoard({ children, column = 0, onColumnChange }: TaskBoardProps) {
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  const pages = Children.toArray(children).filter((page) => isValidElement<BoardColumnProps>(page));
  const total = pages.length;
  const current = Math.min(column, total - 1);
  const { label = "", count = 0 } = pages[current]?.props ?? {};
  const name = `${label}, column ${current + 1} of ${total}, ${count} ${count === 1 ? "Task" : "Tasks"}`;

  const place = () => pager.current?.scrollTo({ x: current * width, animated: false });
  useEffect(() => {
    pager.current?.scrollTo({ x: current * width, animated: false });
  }, [current, width]);
  // Not a live region: a Bot can change the count, and only a new column must speak.
  const spoken = useRef(current);
  useEffect(() => {
    if (spoken.current === current) return;
    spoken.current = current;
    AccessibilityInfo.announceForAccessibility(name);
  }, [current, name]);

  /** When a page is in place. TalkBack scrolls the pager without a swipe, so momentum alone is not enough. */
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const at = event.nativeEvent.contentOffset.x / width;
    const next = Math.max(0, Math.min(total - 1, Math.round(at)));
    if (next !== current && Math.abs(at - next) < 0.02) onColumnChange?.(next);
  };

  return (
    <View className="min-h-0 flex-1 flex-col gap-2">
      <View className="min-h-8 flex-row items-center gap-2">
        <View accessible role="heading" aria-label={name} className="min-w-0 flex-1 flex-row items-center gap-2">
          <Text numberOfLines={1} className="shrink font-semibold">
            {label}
          </Text>
          <CountBadge count={count} />
        </View>
        {total > 1 ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous column"
            disabled={current === 0}
            onPress={() => onColumnChange?.(current - 1)}
          >
            <Icon as={ChevronLeft} />
          </Button>
        ) : null}
        <Text aria-hidden className="font-medium text-muted-foreground">{`${current + 1} / ${total}`}</Text>
        {total > 1 ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next column"
            disabled={current === total - 1}
            onPress={() => onColumnChange?.(current + 1)}
          >
            <Icon as={ChevronRight} />
          </Button>
        ) : null}
      </View>
      {/* From edge to edge: the page has 16 px sides. */}
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        className="-mx-4 min-h-0 flex-1"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        // The first pages, or a different number of pages: only now can the pager scroll to the column.
        onContentSizeChange={place}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onMomentumScrollEnd={onScroll}
      >
        {pages.map((page, i) => (
          <View key={page.key} aria-hidden={i !== current} style={{ width: width || undefined }}>
            <ScrollView nestedScrollEnabled contentContainerClassName="gap-4 px-4 pt-1 pb-4">
              {page}
              {total > 1 ? <Text className="text-muted-foreground">Swipe to see another column.</Text> : null}
              <TabBarSpace />
            </ScrollView>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function BoardColumn({ children, className }: BoardColumnProps) {
  return (
    <View className={cn("flex-col gap-2", className)}>
      {Children.count(children) > 0 ? (
        children
      ) : (
        <Text className="text-muted-foreground">No tasks in this column.</Text>
      )}
    </View>
  );
}

/** Mobile: the Task has a button with its status. It opens a drawer with all statuses. */
export function TaskStatusSelect({ title, options, value, onValueChange }: TaskStatusSelectProps) {
  const [open, setOpen] = useState(false);
  const label = options.find((o) => o.value === value)?.label ?? value;
  return (
    <View className="flex-row">
      <Button
        variant="outline"
        className="w-full justify-between"
        aria-label={`Status, ${label}`}
        onPress={() => setOpen(true)}
      >
        <Text>{label}</Text>
        <Icon as={ChevronDown} className="text-muted-foreground" />
      </Button>
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description="Select a status."
        secondaryAction={{ label: "Cancel", onAction: () => setOpen(false) }}
      >
        <View role="radiogroup" aria-label="Status">
          <ListCard>
            {options.map((o) => (
              <Pressable
                key={o.value}
                role="radio"
                aria-checked={o.value === value}
                onPress={() => {
                  setOpen(false);
                  if (o.value !== value) onValueChange(o.value);
                }}
                className="min-h-12 flex-row items-center justify-between gap-3 px-3.5 active:bg-muted"
              >
                <Text className="shrink font-medium">{o.label}</Text>
                {o.value === value ? <Icon as={Check} /> : null}
              </Pressable>
            ))}
          </ListCard>
        </View>
      </ActionDialog>
    </View>
  );
}

export function TasksViewTabs({ view, onViewChange, className }: TasksViewTabsProps) {
  return (
    <Tabs value={view} onValueChange={(v: string) => onViewChange?.(v as TasksView)} className={className}>
      <TabsList>
        <TabsTrigger value="list">List</TabsTrigger>
        <TabsTrigger value="board">Board</TabsTrigger>
      </TabsList>
    </Tabs>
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
