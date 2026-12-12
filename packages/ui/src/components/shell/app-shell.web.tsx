import { cn } from "cn";
import { ChevronLeft, X } from "lucide-react";
import { Button } from "../ui/button";
import { TooltipProvider } from "../ui/tooltip";
import type { AppShellProps, AppSidebarProps, ColumnProps, RightPanelProps } from "./app-shell.types";

/** Sidebar = Rail (52) + Contacts Panel (268), `sidebar` fill, right border. */
export function AppSidebar({ rail, panel, className }: AppSidebarProps) {
  return (
    <aside
      data-slot="app-sidebar"
      className={cn("flex h-full shrink-0 border-r border-sidebar-border bg-sidebar", className)}
    >
      {rail}
      {panel}
    </aside>
  );
}

/**
 * Desktop app shell (Figma `Page Shell / App`): sidebar, main (Top Bar, content, Composer area)
 * and at most one 400 px right panel.
 */
export function AppShell({ sidebar, topBar, children, composer, rightPanel, className }: AppShellProps) {
  return (
    <TooltipProvider delayDuration={400}>
      <div
        data-slot="app-shell"
        className={cn("flex h-dvh w-full overflow-hidden bg-background text-foreground", className)}
      >
        {sidebar}
        <main className="flex min-w-0 flex-1 flex-col">
          {topBar}
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          {composer ? <div className="flex shrink-0 justify-center px-10 pt-2 pb-4">{composer}</div> : null}
        </main>
        {rightPanel}
      </div>
    </TooltipProvider>
  );
}

/** The centred 640 column (`size/chat-column`) for chat and pages. */
export function Column({ children, className }: ColumnProps) {
  return <div className={cn("mx-auto flex w-full max-w-chat-column flex-col gap-4", className)}>{children}</div>;
}

/** Scrolling content area with the Figma padding (16 / 40) around a 640 column. */
export function PageContent({ children, className }: ColumnProps) {
  return (
    <div data-slot="page-content" className="min-h-0 flex-1 overflow-y-auto px-10 py-4">
      <Column className={cn("flex flex-col gap-6", className)}>{children}</Column>
    </div>
  );
}

/** The one right panel (400, `size/panel`): left border, header, scrolling body, optional footer. */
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
      className={cn("flex h-full w-panel shrink-0 flex-col border-l border-border bg-background", className)}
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
