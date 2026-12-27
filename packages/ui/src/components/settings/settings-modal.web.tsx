import { useRef } from "react";
import { cn } from "../../lib/cn";
import { BookOpen, BrainCircuit, ChevronLeft, Gauge, KeyRound, Link2, Monitor, User } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/base-dialog";
import { SETTINGS_TABS, type SettingsModalProps, type SettingsTab } from "./settings-modal.types";

const ICONS = {
  account: User,
  models: BrainCircuit,
  apps: Link2,
  skills: BookOpen,
  vault: KeyRound,
  computers: Monitor,
  usage: Gauge,
} as const satisfies Record<SettingsTab, typeof User>;

export function SettingsModal({
  open,
  onOpenChange,
  tab,
  onTabChange,
  title,
  description,
  onBack,
  action,
  actionVariant = "outline",
  children,
}: SettingsModalProps) {
  const openTab = useRef<HTMLButtonElement>(null);
  const current = SETTINGS_TABS.find((t) => t.value === tab) ?? { label: "Settings", description: "" };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[min(828px,calc(100vh-2rem))] w-[880px] max-w-[calc(100%-2rem)] gap-0 overflow-hidden max-md:flex-col bg-background p-0 sm:max-w-[min(880px,calc(100%-2rem))]"
        showCloseButton
        initialFocus={openTab}
      >
        <nav
          aria-label="Settings"
          className="flex w-55 shrink-0 flex-col gap-0.5 border-r border-border bg-sidebar p-2 max-md:w-full max-md:flex-row max-md:flex-wrap max-md:border-r-0 max-md:border-b max-md:pr-12"
        >
          <p className="px-2 pt-2 pb-3 text-sm font-semibold max-md:sr-only">Settings</p>
          {SETTINGS_TABS.map((t) => {
            const Icon = ICONS[t.value];
            const active = t.value === tab;
            return (
              <button
                key={t.value}
                ref={active ? openTab : undefined}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onTabChange(t.value)}
                className={cn(
                  "flex h-8 items-center gap-2 focus-line rounded-control border border-transparent px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent",
                  active && "border-border bg-raised font-medium shadow-solid-raised hover:bg-raised",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {t.label}
              </button>
            );
          })}
        </nav>
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex shrink-0 items-start gap-2 pt-6 pb-4 pr-14 pl-6 max-md:px-4 max-md:pt-4">
            {onBack ? (
              <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={onBack} className="-ml-2">
                <ChevronLeft />
              </Button>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <DialogTitle>{title ?? current.label}</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {description ?? (title ? "" : current.description)}
              </DialogDescription>
            </div>
            {action ? (
              <Button
                variant={actionVariant}
                size="sm"
                onClick={action.onAction}
                disabled={action.disabled}
                loading={action.loading}
                loadingLabel={action.loadingLabel}
              >
                {action.label}
              </Button>
            ) : null}
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 max-md:px-4">{children}</div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
