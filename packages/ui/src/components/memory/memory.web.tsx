import { cn } from "../../lib/cn";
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
} from "lucide-react";
import { ThreadCard } from "../card/thread-card";
import { ListRow } from "../list/list";
import { ChoiceSection } from "../page/page";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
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
  const [Icon, label] = ACTIVITY[kind];
  return (
    <ListRow
      className={className}
      media={<Icon className="size-4" aria-label={label} />}
      title={<span className="min-w-0 wrap-anywhere">{title}</span>}
      description={
        detail ? <span className={cn("line-clamp-1 wrap-anywhere", waiting && "text-warning")}>{detail}</span> : null
      }
      value={<span className="text-xs text-muted-foreground tabular-nums">{time}</span>}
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
      headerAside={count === undefined ? null : <span className="text-muted-foreground">{changesLabel(count)}</span>}
    >
      <div className="flex flex-col">
        {changes.map((c, i) => {
          const Icon = KIND_ICON[c.kind];
          return (
            <div key={c.id}>
              {i > 0 ? <Separator /> : null}
              <div className="flex items-center gap-3 py-2">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={KIND_LABEL[c.kind]} />
                <span className="min-w-0 flex-1">{c.text}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Undo"
                  loading={pendingIds.includes(c.id)}
                  loadingLabel="Undoing…"
                  onClick={() => onUndo?.(c.id)}
                >
                  <RotateCcw />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </ThreadCard>
  );
}

export function ExportFormat({ value = "markdown", onValueChange, className }: ExportFormatProps) {
  return (
    <ChoiceSection
      className={cn(
        "[&>legend]:sr-only sm:[&_label:has([aria-checked=true])]:bg-muted sm:[&_label:has([aria-checked=true])]:border-ring/50",
        className,
      )}
      legend="Format"
      value={value}
      onValueChange={(v) => onValueChange?.(v as ExportFormatValue)}
      options={[
        { value: "markdown", title: "Markdown", description: "Easy to read" },
        { value: "json", title: "JSON", description: "For other apps" },
      ]}
    />
  );
}
