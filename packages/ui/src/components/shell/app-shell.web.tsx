import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { usePanelLayer } from "../../lib/layers";
import { ShellCoverContext } from "../../lib/shell-cover";
import { ChevronLeft, X } from "lucide-react";
import { Button } from "../ui/button";
import { TooltipProvider } from "../ui/tooltip";
import type { AppShellProps, ColumnProps, PageContentProps, RightPanelProps } from "./app-shell.types";

/**
 * App shell (Figma Solid Layers): a neutral canvas with the sidebar, one solid work panel (Top Bar,
 * content, Composer area) and at most one 400 px right panel. Narrow windows have no canvas margin.
 * Below 1024 px there is no space for two panels, so the right panel covers the work panel.
 */
export function AppShell({ sidebar, topBar, children, composer, rightPanel, className }: AppShellProps) {
  const [covered, setCovered] = useState(false);
  return (
    <TooltipProvider delayDuration={400}>
      <div
        data-slot="app-shell"
        className={cn("group/shell flex h-dvh w-full overflow-hidden bg-sidebar text-foreground", className)}
      >
        <ShellCoverContext.Provider value={setCovered}>{sidebar}</ShellCoverContext.Provider>
        <div
          inert={covered}
          className="group/work relative flex min-w-0 flex-1 peer-data-[collapsed=desktop]:pt-13 md:gap-2 md:pt-2 md:pr-2 md:pb-2 md:peer-data-[collapsed=desktop]:pt-13 md:peer-data-collapsed:pl-2"
        >
          <main className="relative flex min-w-0 flex-1 flex-col overflow-clip bg-background max-lg:group-has-[>[data-slot=right-panel]]/work:invisible max-lg:group-has-[>[data-slot=right-panel]]/work:absolute max-lg:group-has-[>[data-slot=right-panel]]/work:inset-0 md:rounded-2xl md:border">
            {topBar}
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
            {composer ? <div className="flex shrink-0 justify-center px-10 pt-2 pb-4">{composer}</div> : null}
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
    const show = () => card.current?.scrollIntoView({ block: "center", behavior: "instant" });
    show();
    // Cards above can load later and move this one. It stays in view until the User moves the page.
    const page = card.current?.closest<HTMLElement>("[data-slot=page-content]");
    const resize = page && typeof ResizeObserver !== "undefined" ? new ResizeObserver(show) : null;
    if (page?.firstElementChild) resize?.observe(page.firstElementChild);
    const stop = () => resize?.disconnect();
    const moves = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const move of moves) window.addEventListener(move, stop, { passive: true });
    const end = () => {
      stop();
      for (const move of moves) window.removeEventListener(move, stop);
    };
    const timer = setTimeout(() => {
      setHighlight(false);
      end();
    }, 4000);
    return () => {
      clearTimeout(timer);
      end();
    };
  }, []);
  return (
    <div ref={card} className={cn("rounded-surface", highlight && "ring-2 ring-ring ring-offset-2")}>
      {children}
    </div>
  );
}

export function PageContent({ children, className }: PageContentProps) {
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
  label,
  onClose,
  onBack,
  children,
  footer,
  keyboard,
  className,
  "data-testid": testId,
}: RightPanelProps) {
  const navigation = keyboard ?? (onClose ? { page: title ?? "", onEscape: onBack ?? onClose } : undefined);
  const panel = usePanelLayer(navigation);
  return (
    <aside
      ref={panel}
      tabIndex={navigation ? -1 : undefined}
      data-slot="right-panel"
      data-testid={testId}
      aria-label={label ?? title}
      className={cn(
        navigation && "focus-line focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
        "relative flex h-full w-panel shrink-0 flex-col overflow-clip bg-background outline-none max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 md:rounded-2xl md:border",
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
