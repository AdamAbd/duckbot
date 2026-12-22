import { Hash, Plus, Search, X } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { ShellContext } from "../../lib/rn-shell";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar.native";
import { Badge } from "../ui/badge.native";
import { Input } from "../ui/input.native";
import { Button } from "../ui/button.native";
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

/** Picking a chat closes the mobile sidebar drawer. */
function useSelect(onSelect?: () => void) {
  const shell = React.useContext(ShellContext);
  return () => {
    onSelect?.();
    shell?.closeSidebar();
  };
}

/** Pinned chat tile (`radius/surface`). Mobile: three per row (L1). Active = the open chat. */
export function PinnedTile({ label, characters, active = false, badge, onSelect }: PinnedTileProps) {
  const select = useSelect(onSelect);
  return (
    <Pressable
      role="button"
      aria-selected={active}
      onPress={select}
      className={cn(
        "relative min-w-[81px] flex-1 flex-col items-center gap-1 rounded-surface px-2 pt-3 pb-2 active:bg-sidebar-accent",
        active && "bg-background shadow-sm ring-1 ring-border",
      )}
    >
      <Ducks characters={characters} size={52} />
      <Text numberOfLines={2} className="text-center leading-5">
        {label}
      </Text>
      {badge ? (
        <Badge variant="secondary" className="absolute top-2 right-1.5 h-5 min-w-5 px-1.5">
          {badge}
        </Badge>
      ) : null}
    </Pressable>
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
  const select = useSelect(onSelect);
  return (
    <Pressable
      role="button"
      aria-selected={active}
      onPress={select}
      className={cn(
        "w-full shrink-0 flex-row items-center gap-3 rounded-control px-2 active:bg-sidebar-accent",
        kind === "channel" ? "h-9" : "h-[52px]",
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
        <Text
          numberOfLines={1}
          className={cn(unread && "font-medium", kind === "channel" && !unread && "text-muted-foreground")}
        >
          {name}
        </Text>
        {preview && kind !== "channel" ? (
          <Text numberOfLines={1} className={status === "failed" ? "text-destructive" : "text-muted-foreground"}>
            {preview}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <Badge variant="secondary" className="h-5 min-w-5 shrink-0 px-1.5">
          {badge}
        </Badge>
      ) : null}
    </Pressable>
  );
}

/** `Connect apps` footer pill with real app logos. */
export function ConnectAppsButton({ apps = ["gmail", "google-calendar", "github"], onSelect }: ConnectAppsButtonProps) {
  return (
    <Pressable
      role="button"
      onPress={onSelect}
      className="h-9 min-w-0 flex-1 flex-row items-center justify-between gap-5 rounded-control border border-sidebar-border bg-background px-4 active:bg-muted"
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

/** Contacts Panel: title + Search, pinned tiles, Bots, Groups, Channels, then Connect apps and `+`. */
export function ContactsPanel({
  title = "Chats",
  pinned = [],
  sections,
  onSearch,
  onConnectApps,
  onNew,
  connectApps,
  className,
}: ContactsPanelProps) {
  const [query, setQuery] = React.useState<string | null>(null);
  const filter = query?.trim().toLowerCase() ?? "";
  const matches = (name: string) => name.toLowerCase().includes(filter);
  const tiles = pinned.filter((item) => matches(item.label));
  const groups = sections
    .map((group) => ({ ...group, rows: group.rows.filter((row) => matches(row.name)) }))
    .filter((group) => group.rows.length > 0);
  const connect = useSelect(onConnectApps);
  const create = useSelect(onNew);
  return (
    <View className={cn("flex-1 flex-col bg-sidebar", className)}>
      <View className="h-12 shrink-0 flex-row items-center gap-1 pr-2 pl-4">
        {query === null ? (
          <>
            <Text role="heading" className="flex-1 font-semibold">
              {title}
            </Text>
            <Button variant="ghost" size="icon" aria-label="Search" onPress={onSearch ?? (() => setQuery(""))}>
              <Icon as={Search} className="size-5" />
            </Button>
          </>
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
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="min-h-0 flex-1"
        contentContainerClassName="flex-col gap-0.5 px-2 pb-2"
      >
        {filter && !tiles.length && !groups.length ? (
          <Text className="p-4 text-muted-foreground">No matching chats</Text>
        ) : null}
        {tiles.length > 0 ? (
          <View aria-label="Pinned" className="flex-col">
            <Text className="h-8 px-2 leading-8 text-muted-foreground">Pinned</Text>
            <View className="flex-row flex-wrap gap-1">
              {tiles.map(({ id, ...tile }) => (
                <PinnedTile key={id} {...tile} />
              ))}
            </View>
          </View>
        ) : null}
        {groups.map((section) => (
          <View key={section.label} aria-label={section.label} className="flex-col gap-0.5">
            <Text className="h-8 px-2 leading-8 text-muted-foreground">{section.label}</Text>
            {section.rows.map(({ id, ...row }) => (
              <SidebarRow key={id} {...row} />
            ))}
          </View>
        ))}
      </ScrollView>
      <View className="shrink-0 flex-row items-center justify-between gap-2 p-2">
        <ConnectAppsButton apps={connectApps} onSelect={connect} />
        <Button variant="outline" size="icon-lg" aria-label="New Bot, Group or Channel" onPress={create}>
          <Icon as={Plus} />
        </Button>
      </View>
    </View>
  );
}
