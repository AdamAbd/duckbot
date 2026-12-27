import { cn } from "../../lib/cn";
import { ChevronLeft, X } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import type { BotPanelProps, BotPanelView } from "./bot-panel.types";

export function BotPanel({
  bot,
  character,
  status,
  view,
  onViewChange,
  drillIn,
  onClose,
  children,
  className,
}: BotPanelProps) {
  return (
    <aside
      data-slot="bot-panel"
      aria-label={drillIn ? drillIn.title : bot}
      className={cn("flex h-full w-panel shrink-0 flex-col border-l border-border bg-background", className)}
    >
      <div className="flex h-header shrink-0 items-center gap-2 px-4">
        {drillIn ? (
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={drillIn.onBack}>
              <ChevronLeft />
            </Button>
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{drillIn.title}</h2>
          </>
        ) : (
          <span className="flex-1" />
        )}
        {onClose ? (
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        ) : null}
      </div>
      {drillIn ? null : (
        <div className="flex shrink-0 flex-col items-center gap-1 px-4 pb-4 text-center">
          <DuckAvatar character={character} size={48} />
          <h2 className="mt-2 text-sm font-semibold">{bot}</h2>
          {status ? <p className="text-sm text-muted-foreground">{status}</p> : null}
          <Tabs value={view} onValueChange={(v) => onViewChange?.(v as BotPanelView)} className="mt-3">
            <TabsList>
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="policy">Policy</TabsTrigger>
              <TabsTrigger value="memory">Memory</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">{children}</div>
    </aside>
  );
}
