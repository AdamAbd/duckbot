import { cn } from "../../lib/cn";
import { Minus, Pencil, Plus } from "lucide-react";
import { ThreadCard } from "../card/thread-card";
import { ChoiceSection } from "../page/page";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import type {
  ActivityLogRowProps,
  DreamingChangeKind,
  DreamingDiffCardProps,
  ExportFormatProps,
  ExportFormatValue,
} from "./memory.types";

export function ActivityLogRow({ time, title, detail, className }: ActivityLogRowProps) {
  return (
    <div data-slot="activity-log-row" className={cn("flex items-baseline gap-3 py-2 text-sm", className)}>
      <span className="w-10 shrink-0 text-muted-foreground tabular-nums">{time}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-foreground">{title}</span>
        {detail ? <span className="text-muted-foreground">{detail}</span> : null}
      </span>
    </div>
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

export function DreamingDiffCard({
  title = "While you slept",
  description = "I tidied what I remember about you.",
  changes,
  onUndo,
  pendingIds = [],
  className,
}: DreamingDiffCardProps) {
  return (
    <ThreadCard className={className} title={title} description={description}>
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
                  size="sm"
                  loading={pendingIds.includes(c.id)}
                  loadingLabel="Undoing…"
                  onClick={() => onUndo?.(c.id)}
                >
                  Undo
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </ThreadCard>
  );
}

export function ExportFormat({ value = "markdown", onValueChange, className }: ExportFormatProps) {
  return (
    <ChoiceSection
      className={className}
      legend="Format"
      value={value}
      onValueChange={(v) => onValueChange?.(v as ExportFormatValue)}
      options={[
        { value: "markdown", title: "Markdown", description: "Easy to read and edit." },
        { value: "json", title: "JSON", description: "For other apps and scripts." },
      ]}
    />
  );
}
