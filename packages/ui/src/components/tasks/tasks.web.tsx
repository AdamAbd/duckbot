import { cn } from "../../lib/cn";
import { useState, type DragEvent } from "react";
import { DuckAvatar } from "../brand/duck-avatar";
import { FilterSelect } from "../page/page";
import { RightPanel } from "../shell/app-shell";
import { Badge } from "../ui/badge";
import { CountBadge } from "../ui/count-badge";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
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

const DRAG_TYPE = "application/x-duckbot-task";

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
  dragId,
  onSelect,
  className,
}: TaskCardProps) {
  const Root = onSelect ? "button" : "div";
  const onDragStart = (e: DragEvent<HTMLElement>) => {
    if (!dragId) return;
    e.dataTransfer.setData(DRAG_TYPE, dragId);
    e.dataTransfer.setData("text/plain", dragId);
    e.dataTransfer.effectAllowed = "move";
  };
  return (
    <Root
      {...(onSelect ? { type: "button" as const, onClick: onSelect } : {})}
      {...(dragId ? { draggable: true, onDragStart } : {})}
      data-slot="task-card"
      data-state={state}
      data-selected={selected || undefined}
      data-task-id={dragId}
      className={cn(
        "flex w-full flex-col gap-2 rounded-surface border border-border bg-card shadow-solid-card p-3 text-left text-sm",
        selected && "border-foreground",
        dragId && "cursor-grab active:cursor-grabbing",
        className,
      )}
    >
      <span className="flex flex-col gap-1">
        <span className={cn("font-semibold", state === "done" && "text-muted-foreground")}>{title}</span>
        {attention ? (
          <span className="text-warning">{attention}</span>
        ) : detail ? (
          <span className="text-muted-foreground">{detail}</span>
        ) : null}
      </span>
      {meta.length > 0 ? <span className="text-muted-foreground">{meta.join(" · ")}</span> : null}
      {lease ? <span className="text-muted-foreground">{lease}</span> : null}
      {labels.length > 0 ? (
        <span className="flex flex-wrap gap-1">
          {labels.map((l) => (
            <Badge key={l} variant="secondary" className="text-xs">
              {l}
            </Badge>
          ))}
        </span>
      ) : null}
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <DuckAvatar character={character} size={16} />
        {bot}
      </span>
    </Root>
  );
}

export function TaskBoard({ children }: TaskBoardProps) {
  return <div className="flex flex-1 flex-row gap-3 overflow-x-auto pb-2 xl:-mx-1 xl:pb-0">{children}</div>;
}

export function BoardColumn({ label, count, onDropTask, children, className }: BoardColumnProps) {
  const [over, setOver] = useState(false);
  const accepts = (e: DragEvent<HTMLElement>) => !!onDropTask && e.dataTransfer.types.includes(DRAG_TYPE);
  return (
    <section
      data-slot="board-column"
      data-drop-target={over || undefined}
      aria-label={label}
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        if (!accepts(e)) return;
        e.preventDefault();
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (id) onDropTask?.(id);
      }}
      className={cn(
        "flex min-w-60 flex-1 flex-col gap-2 rounded-surface bg-sidebar p-2",
        over && "outline outline-1 outline-border",
        className,
      )}
    >
      <header className="flex h-7 items-center gap-2 px-1 text-sm">
        <span className="font-medium">{label}</span>
        {count ? <CountBadge count={count} /> : null}
      </header>
      {children}
    </section>
  );
}

export function TaskStatusSelect({ options, value, onValueChange }: TaskStatusSelectProps) {
  return <FilterSelect label="Status" options={[...options]} value={value} onValueChange={onValueChange} />;
}

export function TasksViewTabs({ view, onViewChange, className }: TasksViewTabsProps) {
  return (
    <Tabs value={view} onValueChange={(v) => onViewChange?.(v as TasksView)} className={className}>
      <TabsList aria-label="View">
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
      <div data-slot="task-panel" className="flex flex-col gap-4 px-4 py-2 text-sm">
        {children}
      </div>
    </RightPanel>
  );
}

export function TaskDetailRow({ label, children, className }: TaskDetailRowProps) {
  return (
    <div data-slot="task-detail-row" className={cn("flex flex-col gap-1", className)}>
      <span className="text-muted-foreground">{label}</span>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}
