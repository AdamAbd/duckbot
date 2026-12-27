import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { ChevronLeft, PanelLeft, X } from "lucide-react";
import { Button } from "../ui/button";
import { TooltipProvider } from "../ui/tooltip";
import type { AppShellProps, AppSidebarProps, ColumnProps, RightPanelProps } from "./app-shell.types";

/** Sidebar = Rail (52) + Contacts Panel (268), on the canvas. */
export function AppSidebar({ rail, panel, className, desktop, onToggle }: AppSidebarProps) {
  return (
    <aside
      data-slot="app-sidebar"
      data-desktop={desktop}
      data-collapsed={desktop && !panel ? "true" : undefined}
      className={cn("peer flex h-full shrink-0 bg-sidebar", desktop && "flex-col", className)}
    >
      {desktop ? (
        <>
          <div
            data-slot="desktop-titlebar"
            data-tauri-drag-region=""
            className={cn(
              "flex h-13 shrink-0 select-none items-center gap-4 text-sm font-semibold",
              desktop === "macos" ? "pl-[88px]" : "pl-4",
              !panel && "absolute inset-x-0 top-0 z-10",
            )}
          >
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={panel ? "Hide sidebar" : "Show sidebar"}
              aria-expanded={!!panel}
              onClick={onToggle}
            >
              <PanelLeft />
            </Button>
            <span data-tauri-drag-region="">Duck Bot</span>
          </div>
          <div className={cn("flex min-h-0 flex-1", !panel && "mt-13")}>
            {rail}
            {panel}
          </div>
        </>
      ) : (
        <>
          {rail}
          {panel}
        </>
      )}
    </aside>
  );
}

/**
 * App shell (Figma Solid Layers): a neutral canvas with the sidebar, one solid work panel (Top Bar,
 * content, Composer area) and at most one 400 px right panel. Narrow windows have no canvas margin.
 */
export function AppShell({ sidebar, topBar, children, composer, rightPanel, dimMain, className }: AppShellProps) {
  return (
    <TooltipProvider delayDuration={400}>
      <div
        data-slot="app-shell"
        className={cn("flex h-dvh w-full overflow-hidden bg-sidebar text-foreground", className)}
      >
        {sidebar}
        <div className="flex min-w-0 flex-1 peer-data-[collapsed=true]:pt-13 md:gap-2 md:pt-2 md:pr-2 md:pb-2 md:peer-data-[collapsed=true]:pt-13">
          <main className="relative flex min-w-0 flex-1 flex-col overflow-clip bg-background md:rounded-2xl md:border">
            {topBar}
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
            {composer ? <div className="flex shrink-0 justify-center px-10 pt-2 pb-4">{composer}</div> : null}
            {dimMain ? (
              <div
                aria-hidden="true"
                data-slot="main-backdrop"
                className="pointer-events-none absolute inset-0 z-40 bg-alpha-black-10"
              />
            ) : null}
          </main>
          {rightPanel}
        </div>
      </div>
    </TooltipProvider>
  );
}

/** The centred 640 column (`size/chat-column`) for chat and pages. */
export function Column({ children, className }: ColumnProps) {
  return <div className={cn("mx-auto flex w-full max-w-chat-column flex-col gap-4", className)}>{children}</div>;
}

export function PageTarget({ children }: Pick<ColumnProps, "children">) {
  const card = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(true);
  useEffect(() => {
    card.current?.scrollIntoView({ block: "center", behavior: "instant" });
    const timer = setTimeout(() => setHighlight(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div ref={card} className={cn("rounded-surface", highlight && "ring-2 ring-ring ring-offset-2")}>
      {children}
    </div>
  );
}

export function PageContent({ children, className }: ColumnProps) {
  return (
    <div data-slot="page-content" className="min-h-0 flex-1 overflow-y-auto px-10 py-4">
      <Column className={cn("flex flex-col gap-6", className)}>{children}</Column>
    </div>
  );
}

/** The one right panel (400, `size/panel`): a second solid panel with a header, scrolling body, optional footer. */
export function RightPanel({
  title,
  description,
  header,
  onClose,
  onBack,
  children,
  footer,
  className,
}: RightPanelProps) {
  return (
    <aside
      data-slot="right-panel"
      className={cn(
        "flex h-full w-panel shrink-0 flex-col overflow-clip border-l bg-background md:rounded-2xl md:border",
        className,
      )}
    >
      {header ?? (
        <div className="flex h-header shrink-0 items-center gap-2 px-4">
          {onBack ? (
            <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={onBack}>
              <ChevronLeft />
            </Button>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col">
            {title ? <h2 className="truncate text-sm font-medium">{title}</h2> : null}
            {description ? <p className="truncate text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {onClose ? (
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
              <X />
            </Button>
          ) : null}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer ? <div className="shrink-0 p-4">{footer}</div> : null}
    </aside>
  );
}
