import { Skeleton } from "../ui/skeleton";
import { Tooltip } from "@base-ui/react/tooltip";
import {
  Blocks,
  ChevronRight,
  Hash,
  Inbox,
  ListChecks,
  MessageCircle,
  PanelLeft,
  Plus,
  Repeat2,
  Search,
  Settings,
} from "lucide-react";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/cn";
import { ShellCoverContext } from "../../lib/shell-cover";
import { AppLogo } from "../brand/app-logo";
import { BrandMark } from "../brand/brand";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import { CountBadge } from "../ui/count-badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import {
  NEW_ITEMS,
  unreadLabel,
  type AppSidebarProps,
  type ConnectAppsButtonProps,
  type SidebarDestination,
  type SidebarItem,
  type SidebarLoad,
  type SidebarRowProps,
} from "./app-sidebar.types";

const ITEM =
  "focus-line rounded-control text-sm text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50";

const PREVIEW_COLOR = { default: "text-muted-foreground", approval: "text-warning", failed: "text-destructive" };

/** Give the pointer and keyboard time to cross a row. A press starts the read immediately. */
function useIntent(start?: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const press = () => {
    cancel();
    start?.();
  };
  const dwell = () => {
    cancel();
    if (start) timer.current = setTimeout(press, 200);
  };
  return {
    onPointerEnter: dwell,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onFocus: dwell,
    onBlur: cancel,
    onPointerDown: press,
    onClickCapture: cancel,
  };
}

/** One row of the list. Status lives in the preview line, never in a dot. */
export function SidebarRow({
  kind,
  name,
  preview,
  status = "default",
  time,
  unread = 0,
  characters,
  active = false,
  onIntent,
  onSelect,
}: SidebarRowProps) {
  return (
    <button
      type="button"
      data-slot="sidebar-row"
      data-kind={kind}
      aria-label={unread > 0 ? [name, time, preview, unreadLabel(unread)].filter(Boolean).join(", ") : undefined}
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      {...useIntent(active ? undefined : onIntent)}
      onClick={onSelect}
      className={cn(ITEM, "rounded-surface flex h-15 w-full shrink-0 items-center gap-2.5 pr-2.75 pl-2 text-left")}
    >
      <span className="flex size-9 shrink-0 items-center justify-center">
        {kind === "channel" ? (
          <Hash className="size-5 text-muted-foreground" aria-hidden />
        ) : characters?.length === 2 ? (
          <DuckAvatarPair characters={[characters[0], characters[1]]} size={36} />
        ) : characters ? (
          <DuckAvatar character={characters[0]} size={36} />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-foreground">{name}</span>
          {time ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time}</span> : null}
        </span>
        {preview || unread > 0 ? (
          <span className="flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate", PREVIEW_COLOR[status])}>{preview}</span>
            {unread > 0 ? <CountBadge count={unread} label={unreadLabel(unread)} /> : null}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** `Connect apps` row with real app logos. */
export function ConnectAppsButton({ apps = ["gmail", "google-calendar", "github"], onSelect }: ConnectAppsButtonProps) {
  return (
    <button
      type="button"
      data-slot="connect-apps"
      onClick={onSelect}
      className={cn(ITEM, "flex h-11 w-full shrink-0 items-center gap-2.75 px-2.75 font-semibold")}
    >
      <Blocks className="size-4.5 text-muted-foreground" aria-hidden />
      Connect apps
      <span className="ml-auto flex items-center gap-2">
        {apps.map((app) => (
          <AppLogo key={app} app={app} />
        ))}
        <ChevronRight className="ml-1.5 size-3.5 text-muted-foreground" aria-hidden />
      </span>
    </button>
  );
}

const DESTINATIONS: { id: SidebarDestination; label: string; icon: ReactNode }[] = [
  { id: "chats", label: "Chat", icon: <MessageCircle /> },
  { id: "desk", label: "Desk", icon: <Inbox /> },
  { id: "tasks", label: "Tasks", icon: <ListChecks /> },
  { id: "routines", label: "Routines", icon: <Repeat2 /> },
];

/** One main destination. The active one shows its name, the others show it in a tooltip. */
function Destination({
  label,
  icon,
  active,
  count,
  onIntent,
  onSelect,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  count: number;
  onIntent: () => void;
  onSelect: () => void;
}) {
  return (
    <Tooltip.Root disabled={active}>
      <Tooltip.Trigger
        type="button"
        delay={400}
        data-slot="sidebar-destination"
        aria-label={count ? `${label}, ${count} ${count === 1 ? "item needs" : "items need"} you` : label}
        aria-current={active ? "page" : undefined}
        {...useIntent(active ? undefined : onIntent)}
        onClick={onSelect}
        className={cn(
          ITEM,
          "relative flex h-9 items-center justify-center gap-2 font-medium [&_svg]:size-4.5",
          active
            ? "shrink-0 grow justify-start gap-2.5 px-3.25 font-semibold"
            : "w-12 min-w-9 [&_svg]:text-muted-foreground",
        )}
      >
        {icon}
        {active ? <span className="truncate">{label}</span> : null}
        {count ? (
          <CountBadge count={count} className={cn("h-4 min-w-4 px-1", !active && "absolute top-0.5 left-6.5")} />
        ) : null}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" sideOffset={6} className="z-50">
          <Tooltip.Popup
            data-slot="sidebar-tooltip"
            className="rounded-control bg-foreground px-3 py-1.5 text-xs text-background"
          >
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function RowSection({
  label,
  rows,
  pending,
  onPick,
}: {
  pending: readonly SidebarLoad[];
  label: string;
  rows: readonly SidebarItem[];
  onPick: () => void;
}) {
  const loads = pending.filter((load) => (load.label === "Bots") === (label === "Pinned"));
  if (!rows.length && !loads.length) return null;
  return (
    <section aria-label={label} className="flex flex-col gap-0.5">
      <h2 className="flex h-8 shrink-0 items-center px-2 text-xs font-semibold text-muted-foreground">{label}</h2>
      {loads.map(({ label: name, retry }) =>
        retry ? (
          <div key={name} className="flex min-h-15 shrink-0 flex-row items-center gap-2 px-2">
            <span
              role="alert"
              className="min-w-0 flex-1 text-sm text-muted-foreground"
            >{`Couldn’t load ${name}.`}</span>
            <Button aria-label={`Try again for ${name}`} onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div
            key={name}
            role="status"
            aria-label={`Loading ${name}`}
            className="flex h-15 shrink-0 flex-row items-center gap-2.5 px-2"
          >
            <Skeleton className="size-9 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-4/5 rounded-full" />
              <Skeleton className="h-4 w-3/5 rounded-full" />
            </div>
          </div>
        ),
      )}
      {rows.map(({ id, onSelect, ...row }) => (
        <SidebarRow
          key={`${row.kind}-${id}`}
          {...row}
          onSelect={() => {
            onPick();
            onSelect?.();
          }}
        />
      ))}
    </section>
  );
}

/**
 * The one sidebar of web and Desktop (300, `size/sidebar`): main destinations, Search, `Pinned`,
 * `Recent`, `Connect apps`, then User Menu, Usage Ring and Settings. When it is hidden, only the
 * button that shows it stays. In a narrow window it opens over the page and closes after a choice.
 */
export function AppSidebar({
  desktop,
  open = true,
  onOpenChange,
  active,
  onIntent,
  onNavigate,
  deskCount = 0,
  pending = [],
  pinned = [],
  recent = [],
  onNew,
  onConnectApps,
  user,
  usage,
  onOpenSettings,
  className,
}: AppSidebarProps) {
  const narrow = useIsMobile();
  const [over, setOver] = useState(false);
  const shown = narrow ? over : open;
  const covers = narrow && over;
  const toggle = useRef<HTMLButtonElement>(null);
  const setCovered = useContext(ShellCoverContext);
  const closeOver = () => setOver(false);

  // A new page under the open sidebar, for example after `New Bot`, also closes it.
  const place = `${active}/${[...pinned, ...recent].find((row) => row.active)?.id ?? ""}`;
  const [lastPlace, setLastPlace] = useState(place);
  if (place !== lastPlace) {
    setLastPlace(place);
    setOver(false);
  }
  // A wide window ends the overlay. It must not come back when the window gets narrow again.
  if (!narrow && over) setOver(false);

  useEffect(() => {
    if (!covers) return;
    setCovered?.(true);
    const button = toggle.current;
    // On the document: after a click on a title in the sidebar, no control has the focus.
    const onKeyDown = (event: KeyboardEvent) => {
      // An open menu handles Escape first and marks the event. A dialog above the sidebar has its own Escape.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]')) return;
      setOver(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      setCovered?.(false);
      // The control with the focus is gone: go to the button that opens the sidebar again.
      if (document.activeElement === document.body) button?.focus();
    };
  }, [covers, setCovered]);

  const drag = desktop ? { "data-tauri-drag-region": "" } : {};
  return (
    <>
      {covers ? (
        <div
          aria-hidden="true"
          data-slot="sidebar-backdrop"
          onClick={closeOver}
          className="fixed inset-0 z-40 bg-alpha-black-10"
        />
      ) : null}
      <aside
        data-slot="app-sidebar"
        data-desktop={desktop}
        data-collapsed={shown ? undefined : desktop ? "desktop" : "web"}
        className={cn(
          "peer flex h-full shrink-0 flex-col bg-sidebar",
          shown && "w-sidebar",
          covers && "fixed inset-y-0 left-0 z-40 max-w-full border-r shadow-lg",
          className,
        )}
      >
        <div
          data-slot={desktop ? "desktop-titlebar" : "sidebar-header"}
          {...drag}
          className={cn(
            "flex shrink-0 items-center gap-2 text-sm font-semibold select-none",
            (shown || desktop) && "h-13 pr-3",
            (shown || desktop) && (desktop === "macos" ? "pl-[88px]" : "pl-4"),
            !shown && desktop && "absolute inset-x-0 top-0 z-10",
            // On the empty left side of the Top Bar. A right panel that covers the page has its own controls there.
            !shown &&
              !desktop &&
              "absolute top-3.5 left-4 z-10 max-lg:group-has-[[data-slot=right-panel]]/shell:hidden md:top-5.5 md:left-6",
          )}
        >
          {shown || desktop ? (
            <span {...drag} className={cn("flex items-center gap-2", shown && "min-w-0 flex-1")}>
              <span aria-hidden="true" className="pointer-events-none">
                <BrandMark size={22} />
              </span>
              Duck Bot
            </span>
          ) : null}
          <Button
            ref={toggle}
            variant="ghost"
            size={shown || desktop ? "icon-sm" : "icon"}
            aria-label={shown ? "Hide sidebar" : "Show sidebar"}
            aria-expanded={shown}
            // Not `transition-all`: it also animates `order`, and the button then jumps late.
            className={cn("transition-colors", !shown && "order-first")}
            onClick={() => (narrow ? setOver(!over) : onOpenChange?.(!open))}
          >
            <PanelLeft className="text-muted-foreground" />
          </Button>
        </div>
        {shown ? (
          <>
            <nav aria-label="Main" className="flex shrink-0 gap-2.75 px-3 py-1">
              {DESTINATIONS.map((item) => (
                <Destination
                  key={item.id}
                  label={item.label}
                  icon={item.icon}
                  active={active === item.id}
                  count={item.id === "desk" ? deskCount : 0}
                  onIntent={() => onIntent?.(item.id)}
                  onSelect={() => {
                    closeOver();
                    onNavigate?.(item.id);
                  }}
                />
              ))}
            </nav>
            <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-4">
              {/* No decision exists for Search on web, so the control says that it is not available. */}
              <button
                type="button"
                data-slot="sidebar-search"
                aria-disabled="true"
                className="focus-line flex h-9 min-w-0 flex-1 cursor-default items-center gap-2 rounded-control bg-track px-3 text-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Search className="size-4" aria-hidden />
                Search or ask
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="outline" size="icon-lg" aria-label="New Bot, Group or Channel">
                      <Plus className="size-4.5" />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end">
                  {NEW_ITEMS.map((item) => (
                    <DropdownMenuItem key={item.kind} onSelect={() => onNew?.(item.kind)}>
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4.25 overflow-y-auto px-2.25 pb-2">
              <RowSection pending={pending} label="Pinned" rows={pinned} onPick={closeOver} />
              <RowSection pending={pending} label="Recent" rows={recent} onPick={closeOver} />
            </div>
            <div className="shrink-0 px-2.25 pb-2.5">
              <ConnectAppsButton onSelect={onConnectApps} />
            </div>
            <div className="mx-4 flex h-14 shrink-0 items-center gap-1.5 border-t border-sidebar-border">
              <div className="flex min-w-0 flex-1">{user}</div>
              {usage}
              <button
                type="button"
                aria-label="Settings"
                onClick={onOpenSettings}
                className={cn(ITEM, "-mr-1.5 flex size-9 shrink-0 items-center justify-center")}
              >
                <Settings className="size-4.5 text-muted-foreground" aria-hidden />
              </button>
            </div>
          </>
        ) : null}
      </aside>
    </>
  );
}
