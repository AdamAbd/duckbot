import { Calendar, Hash, Inbox, ListChecks, MessageCircle, Plus, Search, Settings, X } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { ShellContext } from "../../lib/rn-shell";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar.native";
import { Badge } from "../ui/badge.native";
import { Input } from "../ui/input.native";
import { Button } from "../ui/button.native";
import { CountBadge } from "../ui/count-badge.native";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.native";
import {
  NEW_ITEMS,
  unreadLabel,
  type AppSidebarProps,
  type ConnectAppsButtonProps,
  type SidebarDestination,
  type SidebarItem,
  type SidebarRowProps,
} from "./app-sidebar.types";

function Ducks({ characters, size }: { characters: NonNullable<SidebarRowProps["characters"]>; size: number }) {
  return characters.length === 2 ? (
    <DuckAvatarPair characters={[characters[0], characters[1]]} size={size} />
  ) : (
    <DuckAvatar character={characters[0]} size={size} />
  );
}

/** Picking a chat closes the mobile sidebar drawer. */
function useSelect(onSelect?: () => void) {
  const shell = React.useContext(ShellContext);
  return () => {
    onSelect?.();
    shell?.closeSidebar();
  };
}

const PREVIEW_COLOR = { default: "text-muted-foreground", approval: "text-warning", failed: "text-destructive" };

/** One row of the list (Bots, Groups, Channels). Status lives in the preview line, never in a dot. */
export function SidebarRow({
  kind,
  name,
  preview,
  status = "default",
  time,
  unread = 0,
  characters,
  active = false,
  onSelect,
}: SidebarRowProps) {
  const select = useSelect(onSelect);
  return (
    <Pressable
      role="button"
      aria-selected={active}
      onPress={select}
      className={cn(
        "w-full shrink-0 flex-row items-center gap-3 rounded-control px-2 active:bg-sidebar-accent",
        "h-15",
        active && "bg-background shadow-sm ring-1 ring-border",
      )}
    >
      <View className="size-8 shrink-0 items-center justify-center">
        {kind === "channel" ? (
          <Icon as={Hash} className="text-muted-foreground" />
        ) : characters ? (
          <Ducks characters={characters} size={32} />
        ) : null}
      </View>
      <View className="min-w-0 flex-1 flex-col">
        <View className="flex-row items-baseline gap-2">
          <Text
            numberOfLines={1}
            className={cn(
              "min-w-0 flex-1",
              unread > 0 && "font-medium",
              kind === "channel" && !unread && "text-muted-foreground",
            )}
          >
            {name}
          </Text>
          {time ? <Text className="shrink-0 text-xs text-muted-foreground">{time}</Text> : null}
        </View>
        {preview || unread > 0 ? (
          <View className="flex-row items-center gap-2">
            <Text numberOfLines={1} className={cn("min-w-0 flex-1", PREVIEW_COLOR[status])}>
              {preview}
            </Text>
            {unread > 0 ? <CountBadge count={unread} label={unreadLabel(unread)} /> : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** `Connect apps` footer pill with real app logos. */
export function ConnectAppsButton({ apps = ["gmail", "google-calendar", "github"], onSelect }: ConnectAppsButtonProps) {
  return (
    <Pressable
      role="button"
      onPress={onSelect}
      className="h-12 min-w-0 flex-1 flex-row items-center justify-between gap-5 rounded-control border border-sidebar-border bg-background px-4 active:bg-muted"
    >
      <Text className="font-medium">Connect apps</Text>
      <View className="flex-row items-center gap-1.5">
        {apps.map((app) => (
          <AppLogo key={app} app={app} />
        ))}
      </View>
    </Pressable>
  );
}

const DESTINATIONS: { id: SidebarDestination; label: string; icon: React.ReactNode }[] = [
  { id: "chats", label: "Chat", icon: <Icon as={MessageCircle} className="text-sidebar-foreground" /> },
  { id: "desk", label: "Desk", icon: <Icon as={Inbox} className="text-sidebar-foreground" /> },
  { id: "tasks", label: "Tasks", icon: <Icon as={ListChecks} className="text-sidebar-foreground" /> },
  { id: "routines", label: "Routines", icon: <Icon as={Calendar} className="text-sidebar-foreground" /> },
];

/** One main destination. The active one shows its name. Picking one closes the drawer. */
function Destination({
  label,
  icon,
  active,
  count,
  onSelect,
}: {
  label: string;
  icon: React.ReactNode;
  active: boolean;
  count: number;
  onSelect: () => void;
}) {
  const select = useSelect(onSelect);
  return (
    <Pressable
      role="button"
      aria-label={count ? `${label}, ${count} ${count === 1 ? "item needs" : "items need"} you` : label}
      aria-selected={active}
      onPress={select}
      className={cn(
        "h-12 flex-row items-center justify-center gap-2 rounded-control active:bg-sidebar-accent",
        active ? "min-w-0 flex-1 bg-background px-3 shadow-sm ring-1 ring-border" : "w-14 shrink-0",
      )}
    >
      {icon}
      {active ? (
        <Text numberOfLines={1} className="font-medium">
          {label}
        </Text>
      ) : null}
      {count ? (
        <Badge variant="secondary" className="h-4 min-w-4 px-1">
          {count > 99 ? "99+" : count}
        </Badge>
      ) : null}
    </Pressable>
  );
}

function RowSection({ label, rows }: { label: string; rows: readonly SidebarItem[] }) {
  if (rows.length === 0) return null;
  return (
    <View aria-label={label} className="flex-col gap-0.5">
      <Text className="h-8 px-2 text-xs leading-8 font-semibold text-muted-foreground">{label}</Text>
      {rows.map(({ id, ...row }) => (
        <SidebarRow key={`${row.kind}-${id}`} {...row} />
      ))}
    </View>
  );
}

/** The one sidebar. On mobile it fills the drawer, so it has no button to hide it. */
export function AppSidebar({
  active,
  onNavigate,
  deskCount = 0,
  pinned = [],
  recent = [],
  onNew,
  onConnectApps,
  user,
  usage,
  onOpenSettings,
  className,
}: AppSidebarProps) {
  const [query, setQuery] = React.useState<string | null>(null);
  const filter = query?.trim().toLowerCase() ?? "";
  const matches = (row: SidebarItem) => row.name.toLowerCase().includes(filter);
  const tops = pinned.filter(matches);
  const others = recent.filter(matches);
  const connect = useSelect(onConnectApps);
  const shell = React.useContext(ShellContext);
  return (
    <View className={cn("flex-1 flex-col bg-sidebar", className)}>
      <View aria-label="Main" className="shrink-0 flex-row gap-2 px-3 pt-3">
        {DESTINATIONS.map((item) => (
          <Destination
            key={item.id}
            label={item.label}
            icon={item.icon}
            active={active === item.id}
            count={item.id === "desk" ? deskCount : 0}
            onSelect={() => onNavigate?.(item.id)}
          />
        ))}
      </View>
      <View className="shrink-0 flex-row items-center gap-2 px-3 py-3">
        {query === null ? (
          <Pressable
            role="button"
            aria-label="Search"
            onPress={() => setQuery("")}
            className="h-12 min-w-0 flex-1 flex-row items-center gap-2 rounded-control bg-sidebar-accent px-3"
          >
            <Icon as={Search} className="text-muted-foreground" />
            <Text className="text-muted-foreground">Search chats</Text>
          </Pressable>
        ) : (
          <>
            <Input
              autoFocus
              aria-label="Search chats"
              placeholder="Search chats"
              value={query}
              onValueChange={setQuery}
              className="flex-1"
            />
            <Button variant="ghost" size="icon" aria-label="Close search" onPress={() => setQuery(null)}>
              <Icon as={X} />
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="icon-lg" aria-label="New Bot, Group or Channel">
                <Icon as={Plus} />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            {NEW_ITEMS.map((item) => (
              <DropdownMenuItem
                key={item.kind}
                onSelect={() => {
                  onNew?.(item.kind);
                  shell?.closeSidebar();
                }}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="min-h-0 flex-1"
        contentContainerClassName="flex-col gap-3 px-2 pb-2"
      >
        {filter && !tops.length && !others.length ? (
          <Text className="p-4 text-muted-foreground">No matching chats</Text>
        ) : null}
        <RowSection label="Pinned" rows={tops} />
        <RowSection label="Recent" rows={others} />
      </ScrollView>
      <View className="shrink-0 flex-row p-2">
        <ConnectAppsButton onSelect={connect} />
      </View>
      <View className="mx-4 shrink-0 flex-row items-center gap-1 border-t border-sidebar-border py-2">
        {user}
        <View className="flex-1" />
        {usage}
        <Pressable
          role="button"
          aria-label="Settings"
          onPress={() => {
            shell?.closeSidebar();
            onOpenSettings?.();
          }}
          className="size-12 shrink-0 items-center justify-center rounded-control active:bg-sidebar-accent"
        >
          <Icon as={Settings} className="text-sidebar-foreground" />
        </Pressable>
      </View>
    </View>
  );
}
