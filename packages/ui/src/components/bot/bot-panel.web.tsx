import { ChevronLeft, X } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { RightPanel } from "../shell/app-shell";
import { Button } from "../ui/button";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import type { BotPanelProps, BotPanelView } from "./bot-panel.types";

export function BotPanel({
  bot,
  character,
  view,
  onViewChange,
  drillIn,
  onClose,
  onEscape,
  children,
  className,
}: BotPanelProps) {
  return (
    <RightPanel
      data-testid="bot-panel"
      label={drillIn ? drillIn.title : bot}
      className={className}
      {...(onEscape ? { keyboard: { onEscape, page: drillIn?.title ?? view } } : {})}
      header={
        <div className={`flex shrink-0 flex-col gap-5 px-6 pt-3 ${drillIn ? "pb-4" : "pb-5"}`}>
          <div className="flex h-10 items-center gap-3">
            {drillIn ? (
              <Button variant="ghost" size="icon-sm" aria-label="Back" className="-ml-1" onClick={drillIn.onBack}>
                <ChevronLeft />
              </Button>
            ) : (
              <DuckAvatar character={character} size={32} />
            )}
            <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{drillIn ? drillIn.title : bot}</h2>
            {onClose ? (
              <Button variant="ghost" size="icon-sm" aria-label="Close" className="-mr-1.5" onClick={onClose}>
                <X />
              </Button>
            ) : null}
          </div>
          {drillIn ? null : (
            <Tabs value={view} onValueChange={(v) => onViewChange?.(v as BotPanelView)}>
              <TabsList className="w-full group-data-horizontal/tabs:h-9 [&>[role=tab]]:h-full">
                <TabsTrigger value="profile">Profile</TabsTrigger>
                <TabsTrigger value="policy">Policy</TabsTrigger>
                <TabsTrigger value="memory">Memory</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
        </div>
      }
    >
      {/* The top padding leaves room for the focus rings, which a scroll area cuts off. */}
      <div className="flex flex-col gap-4 px-6 pt-1 pb-6">{children}</div>
    </RightPanel>
  );
}
