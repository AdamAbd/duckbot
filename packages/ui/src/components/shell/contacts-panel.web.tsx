import { cn } from "../../lib/cn";
import { Hash, PanelLeft, Plus, Search } from "lucide-react";
import { AppLogo } from "../brand/app-logo";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type {
  ConnectAppsButtonProps,
  ContactsPanelProps,
  PinnedTileProps,
  SidebarRowProps,
} from "./contacts-panel.types";

function Ducks({ characters, size }: { characters: PinnedTileProps["characters"]; size: number }) {
  return characters.length === 2 ? (
    <DuckAvatarPair characters={[characters[0], characters[1]]} size={size} />
  ) : (
    <DuckAvatar character={characters[0]} size={size} />
  );
}

/** Pinned chat tile (81 wide, `radius/surface`). Active = the open chat. */
export function PinnedTile({ label, characters, active = false, badge, onSelect }: PinnedTileProps) {
  return (
    <button
      type="button"
      data-slot="pinned-tile"
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      className={cn(
        "relative flex w-[81px] shrink-0 flex-col items-center gap-1 rounded-surface px-2 pt-3 pb-2 text-center text-sm text-foreground outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50",
        active && "bg-sidebar-accent",
      )}
    >
      <Ducks characters={characters} size={52} />
      <span className="line-clamp-2 leading-5">{label}</span>
      {badge ? (
        <Badge variant="secondary" className="absolute top-2 right-1.5 h-5 min-w-5 px-1.5 tabular-nums">
          {badge}
        </Badge>
      ) : null}
    </button>
  );
}

/** One row in the Contacts Panel (Bots, Groups, Channels). Status lives in the preview line, never in a dot. */
export function SidebarRow({
  kind,
  name,
  preview,
  status = "default",
  unread = false,
  badge,
  characters,
  active = false,
  onSelect,
}: SidebarRowProps) {
  return (
    <button
      type="button"
      data-slot="sidebar-row"
      data-kind={kind}
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      className={cn(
        "flex w-full shrink-0 items-center gap-3 rounded-control px-2 text-left text-sm outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50",
        kind === "channel" ? "h-9" : "h-[52px]",
        active && "bg-sidebar-accent",
      )}
    >
      <span className="flex size-8 shrink-0 items-center justify-center">
        {kind === "channel" ? (
          <Hash className="size-4 text-muted-foreground" aria-hidden />
        ) : characters ? (
          <Ducks characters={characters} size={32} />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate text-foreground", unread && "font-medium")}>{name}</span>
        {preview && kind !== "channel" ? (
          <span className={cn("truncate", status === "failed" ? "text-destructive" : "text-muted-foreground")}>
            {preview}
          </span>
        ) : null}
      </span>
      {badge ? (
        <Badge variant="secondary" className="h-5 min-w-5 shrink-0 px-1.5 tabular-nums">
          {badge}
        </Badge>
      ) : null}
    </button>
  );
}

/** `Connect apps` footer button with real app logos. */
export function ConnectAppsButton({ apps = ["gmail", "google-calendar", "github"], onSelect }: ConnectAppsButtonProps) {
  return (
    <button
      type="button"
      data-slot="connect-apps"
      onClick={onSelect}
      className="flex h-9 shrink-0 items-center gap-5 rounded-control border border-sidebar-border bg-background px-4 text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      Connect apps
      <span className="flex items-center gap-1.5">
        {apps.map((app) => (
          <AppLogo key={app} app={app} />
        ))}
      </span>
    </button>
  );
}

/** Contacts Panel (268): title, pinned tiles, Bots, Groups, Channels, then Connect apps. */
export function ContactsPanel({
  title = "Chats",
  pinned = [],
  sections,
  onSearch,
  onCollapse,
  onConnectApps,
  onNew,
  connectApps,
  className,
}: ContactsPanelProps) {
  return (
    <div
      data-slot="contacts-panel"
      className={cn("flex h-full w-sidebar-panel shrink-0 flex-col bg-sidebar", className)}
    >
      <div className="flex h-[38px] shrink-0 items-center gap-1 pt-1.5 pr-3 pl-4">
        <h2 className="flex-1 text-sm font-semibold">{title}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Search" onClick={onSearch}>
          <Search />
        </Button>
        {onCollapse ? (
          <Button variant="ghost" size="icon-sm" aria-label="Hide sidebar" onClick={onCollapse}>
            <PanelLeft />
          </Button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
        {pinned.length > 0 ? (
          <section aria-label="Pinned" className="flex flex-col">
            <h3 className="flex h-8 shrink-0 items-center px-2 text-sm text-muted-foreground">Pinned</h3>
            <div className="flex flex-wrap gap-1">
              {pinned.map(({ id, ...tile }) => (
                <PinnedTile key={id} {...tile} />
              ))}
            </div>
          </section>
        ) : null}
        {sections
          .filter((section) => section.rows.length > 0)
          .map((section) => (
            <section key={section.label} aria-label={section.label} className="flex flex-col gap-0.5">
              <h3 className="flex h-8 shrink-0 items-center px-2 text-sm text-muted-foreground">{section.label}</h3>
              {section.rows.map(({ id, ...row }) => (
                <SidebarRow key={id} {...row} />
              ))}
            </section>
          ))}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 p-2">
        <ConnectAppsButton apps={connectApps} onSelect={onConnectApps} />
        <Button variant="outline" size="icon-lg" aria-label="New group or channel" onClick={onNew}>
          <Plus />
        </Button>
      </div>
    </div>
  );
}
