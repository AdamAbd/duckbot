import { cn } from "../../lib/cn";
import { PanelLeftOpen, Calendar, Inbox, ListChecks, MessageSquare, Settings } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import type { RailDestination, RailItemProps, RailProps } from "./rail.types";

/** One 36×36 Rail button (`radius/control`). Active = `sidebar-accent` fill. */
export function RailItem({ label, icon, active = false, onSelect }: RailItemProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-slot="rail-item"
          data-active={active || undefined}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          onClick={onSelect}
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-control text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4",
            active && "bg-sidebar-accent",
          )}
        >
          {icon}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

const ITEMS: { id: RailDestination; label: string; icon: React.ReactNode }[] = [
  { id: "chats", label: "Chats", icon: <MessageSquare /> },
  { id: "desk", label: "Desk", icon: <Inbox /> },
  { id: "tasks", label: "Tasks", icon: <ListChecks /> },
  { id: "routines", label: "Routines", icon: <Calendar /> },
];

/** Icon rail of the app sidebar (52 px): Chats, Desk, Tasks, Routines, then Usage Ring, Settings, User. */
export function Rail({ active, onExpand, onNavigate, usage, onOpenSettings, user, className }: RailProps) {
  return (
    <nav
      data-slot="rail"
      aria-label="Main"
      className={cn(
        "flex h-full w-rail shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar pt-2 pb-3",
        className,
      )}
    >
      {onExpand ? <RailItem label="Show sidebar" icon={<PanelLeftOpen />} onSelect={onExpand} /> : null}
      {ITEMS.map((item) => (
        <RailItem
          key={item.id}
          label={item.label}
          icon={item.icon}
          active={active === item.id}
          onSelect={() => onNavigate?.(item.id)}
        />
      ))}
      <div className="flex-1" />
      <div className="flex flex-col items-center gap-0.5 *:size-8!">
        {usage}
        <RailItem label="Settings" icon={<Settings />} onSelect={onOpenSettings} />
        {user}
      </div>
    </nav>
  );
}
