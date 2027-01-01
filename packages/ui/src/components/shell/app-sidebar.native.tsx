import { Skeleton } from "../ui/skeleton.native";
import { Hash, X } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar.native";
import { Input } from "../ui/input.native";
import { Button } from "../ui/button.native";
import { CountBadge } from "../ui/count-badge.native";
import {
  unreadLabel,
  type AppSidebarProps,
  type ConnectAppsButtonProps,
  type SidebarItem,
  type SidebarLoad,
  type SidebarRowProps,
} from "./app-sidebar.types";

function Ducks({ characters, size }: { characters: NonNullable<SidebarRowProps["characters"]>; size: number }) {
  return characters.length === 2 ? (
    <DuckAvatarPair characters={[characters[0], characters[1]]} size={size} />
  ) : (
    <DuckAvatar character={characters[0]} size={size} />
  );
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
  onIntent,
  onSelect,
}: SidebarRowProps) {
  return (
    <Pressable
      role="button"
      aria-selected={active}
      onPressIn={active ? undefined : onIntent}
      onPress={onSelect}
      className={cn(
        "w-full shrink-0 flex-row items-center gap-2.5 rounded-control px-2 active:bg-sidebar-accent",
        "h-15",
        active && "bg-background shadow-sm ring-1 ring-border",
      )}
    >
      <View className="size-9 shrink-0 items-center justify-center">
        {kind === "channel" ? (
          <Icon as={Hash} className="size-5 text-muted-foreground" />
        ) : characters ? (
          <Ducks characters={characters} size={36} />
        ) : null}
      </View>
      <View className="min-w-0 flex-1 flex-col gap-1">
        <View className="flex-row items-baseline gap-2">
          <Text numberOfLines={1} className="min-w-0 flex-1 leading-[18px] font-semibold">
            {name}
          </Text>
          {time ? <Text className="shrink-0 text-xs leading-4 text-muted-foreground">{time}</Text> : null}
        </View>
        {preview || unread > 0 ? (
          <View className="flex-row items-center gap-2">
            <Text numberOfLines={1} className={cn("min-w-0 flex-1 leading-[18px]", PREVIEW_COLOR[status])}>
              {preview}
            </Text>
            {unread > 0 ? (
              <CountBadge count={unread} className="min-h-4.5 min-w-4.5 px-1" label={unreadLabel(unread)} />
            ) : null}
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

function RowSection({
  label,
  rows,
  pending,
}: {
  pending: readonly SidebarLoad[];
  label: string;
  rows: readonly SidebarItem[];
}) {
  const loads = pending.filter((load) => (load.label === "Bots") === (label === "Pinned"));
  if (!rows.length && !loads.length) return null;
  return (
    <View aria-label={label} className="flex-col gap-0.5">
      <Text className="h-8 px-2 text-xs leading-8 font-semibold text-muted-foreground">{label}</Text>
      {loads.map(({ label: name, retry }) =>
        retry ? (
          <View key={name} className="flex min-h-15 shrink-0 flex-row items-center gap-2 px-2">
            <Text
              role="alert"
              accessibilityLiveRegion="polite"
              className="min-w-0 flex-1 text-sm text-muted-foreground"
            >{`Couldn’t load ${name}.`}</Text>
            <Button aria-label={`Try again for ${name}`} className="min-h-11" onPress={retry}>
              Try again
            </Button>
          </View>
        ) : (
          <View
            key={name}
            accessible
            aria-label={`Loading ${name}`}
            className="flex h-15 shrink-0 flex-row items-center gap-2.5 px-2"
          >
            <Skeleton className="size-9 rounded-full" />
            <View className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-4/5 rounded-full" />
              <Skeleton className="h-4 w-3/5 rounded-full" />
            </View>
          </View>
        ),
      )}
      {rows.map(({ id, ...row }) => (
        <SidebarRow key={`${row.kind}-${id}`} {...row} />
      ))}
    </View>
  );
}

/** The conversations of the page Chats. `searching` adds the field that filters them. */
export function AppSidebar({
  pending = [],
  pinned = [],
  recent = [],
  searching = false,
  onCloseSearch,
  className,
}: AppSidebarProps) {
  const [query, setQuery] = React.useState("");
  const filter = searching ? query.trim().toLowerCase() : "";
  const matches = (row: SidebarItem) => row.name.toLowerCase().includes(filter);
  const tops = pinned.filter(matches);
  const others = recent.filter(matches);
  React.useEffect(() => {
    if (!searching) setQuery("");
  }, [searching]);
  return (
    <View className={cn("min-h-0 flex-1 flex-col", className)}>
      {searching ? (
        <View className="shrink-0 flex-row items-center gap-2 px-4 pb-2">
          <Input
            autoFocus
            aria-label="Search chats"
            placeholder="Search chats"
            value={query}
            onValueChange={setQuery}
            className="h-12 flex-1"
          />
          <Button variant="ghost" size="icon" aria-label="Close search" onPress={onCloseSearch} className="size-11">
            <Icon as={X} />
          </Button>
        </View>
      ) : null}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="min-h-0 flex-1"
        contentContainerClassName="flex-col gap-4 px-2 pt-2 pb-2"
      >
        {filter && !pending.length && !tops.length && !others.length ? (
          <Text className="p-4 text-muted-foreground">No matching chats</Text>
        ) : null}
        <RowSection pending={pending} label="Pinned" rows={tops} />
        <RowSection pending={pending} label="Recent" rows={others} />
      </ScrollView>
    </View>
  );
}
