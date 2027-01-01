import {
  BedSingle,
  Bookmark,
  Clock,
  MessageCircle,
  Minus,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Wrench,
  Zap,
} from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { ListRow } from "../list/list.native";
import { ChoiceSection } from "../page/page.native";
import { Button } from "../ui/button.native";
import { Separator } from "../ui/separator.native";
import type {
  ActivityLogKind,
  ActivityLogRowProps,
  DreamingChangeKind,
  DreamingDiffCardProps,
  ExportFormatProps,
  ExportFormatValue,
} from "./memory.types";

const ACTIVITY = {
  message: [MessageCircle, "Message"],
  run: [Play, "Run"],
  tool: [Wrench, "Tool"],
  approval: [ShieldCheck, "Approval"],
  memory: [Bookmark, "Memory"],
  routine: [Repeat, "Routine"],
  trigger: [Zap, "Trigger"],
  heartbeat: [Clock, "Heartbeat"],
  dreaming: [BedSingle, "Dreaming"],
} as const satisfies Record<ActivityLogKind, readonly [typeof Clock, string]>;

export function ActivityLogRow({ kind, time, title, detail, waiting = false, className }: ActivityLogRowProps) {
  const [icon, label] = ACTIVITY[kind];
  return (
    <ListRow
      className={className}
      media={<Icon as={icon} aria-label={label} />}
      title={title}
      description={
        detail ? (
          <Text numberOfLines={1} className={waiting ? "text-warning" : "text-muted-foreground"}>
            {detail}
          </Text>
        ) : null
      }
      value={<Text className="text-xs text-muted-foreground">{time}</Text>}
    />
  );
}

const KIND_ICON = { added: Plus, updated: Pencil, removed: Minus } as const satisfies Record<
  DreamingChangeKind,
  typeof Plus
>;
const KIND_LABEL = { added: "Added", updated: "Updated", removed: "Removed" } as const satisfies Record<
  DreamingChangeKind,
  string
>;

const changesLabel = (n: number) => (n === 1 ? "1 change" : `${n} changes`);

export function DreamingDiffCard({
  title = "While you slept",
  count,
  changes,
  error,
  onUndo,
  pendingIds = [],
  className,
}: DreamingDiffCardProps) {
  return (
    <ThreadCard
      className={className}
      title={title}
      headerAside={count === undefined ? null : <Text className="text-muted-foreground">{changesLabel(count)}</Text>}
    >
      <View className="flex-col">
        {changes.map((c, i) => (
          <View key={c.id}>
            {i > 0 ? <Separator /> : null}
            <View className="flex-row items-center gap-3 py-2">
              <Icon as={KIND_ICON[c.kind]} aria-label={KIND_LABEL[c.kind]} className="text-muted-foreground" />
              <Text className="min-w-0 flex-1">{c.text}</Text>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Undo"
                loading={pendingIds.includes(c.id)}
                loadingLabel="Undoing…"
                onPress={() => onUndo?.(c.id)}
              >
                <Icon as={RotateCcw} />
              </Button>
            </View>
          </View>
        ))}
      </View>
      {error ? (
        <Text role="alert" className="text-destructive">
          {error}
        </Text>
      ) : null}
    </ThreadCard>
  );
}

export function ExportFormat({ value = "markdown", onValueChange, className }: ExportFormatProps) {
  return (
    <ChoiceSection
      className={className}
      legend="Format"
      layout="preset"
      value={value}
      onValueChange={(v) => onValueChange?.(v as ExportFormatValue)}
      options={[
        { value: "markdown", title: "Markdown", description: "Easy to read" },
        { value: "json", title: "JSON", description: "For other apps" },
      ]}
    />
  );
}
