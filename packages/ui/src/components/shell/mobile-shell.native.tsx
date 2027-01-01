import {
  Blocks,
  Hash,
  Inbox,
  ListChecks,
  MessageCircle,
  MessagesSquare,
  Plus,
  Repeat2,
  Search,
  type LucideIcon,
} from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar.native";
import { Button } from "../ui/button.native";
import { CountBadge } from "../ui/count-badge.native";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.native";
import type { SidebarDestination, SidebarRowKind } from "./app-sidebar.types";
import type { MobileAccountButtonProps, MobileCreateMenuProps, MobileTabBarProps } from "./mobile-shell.types";

const TABS: ReadonlyArray<{ id: SidebarDestination; label: string; icon: LucideIcon }> = [
  { id: "desk", label: "Desk", icon: Inbox },
  { id: "chats", label: "Chats", icon: MessageCircle },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "routines", label: "Routines", icon: Repeat2 },
];

/** A tab is 44 high, and its touch area is 48. */
const TAB_TOUCH = { top: 2, bottom: 2 };

export function MobileTabBar({ active, onIntent, onNavigate, deskCount = 0, onSearch }: MobileTabBarProps) {
  return (
    <View className="flex-row items-center gap-2.5">
      <View
        role="tablist"
        aria-label="Main"
        className="h-13 min-w-0 flex-1 flex-row items-center rounded-full border border-border bg-raised px-0.75 shadow-solid-round"
      >
        {TABS.map(({ id, label, icon }) => {
          const selected = id === active;
          const count = id === "desk" ? deskCount : 0;
          return (
            <Pressable
              key={id}
              role="tab"
              aria-selected={selected}
              aria-label={count ? `${label}, ${count} ${count === 1 ? "item needs" : "items need"} you` : label}
              hitSlop={TAB_TOUCH}
              onPressIn={selected ? undefined : () => onIntent?.(id)}
              onPress={() => onNavigate?.(id)}
              className={cn(
                "h-11 min-w-12 flex-row items-center justify-center gap-2 rounded-full active:bg-accent",
                selected ? "min-w-27 shrink bg-accent px-2" : "flex-1",
              )}
            >
              <View>
                <Icon as={icon} className={cn("size-5", !selected && "text-muted-foreground")} />
                {count ? <CountBadge count={count} className="absolute -top-2 left-2.75 min-h-4 min-w-4 px-1" /> : null}
              </View>
              {selected ? (
                <Text numberOfLines={1} className="shrink text-sm leading-[18px] font-semibold">
                  {label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <Pressable
        role="button"
        aria-label="Search chats"
        onPress={onSearch}
        className="size-13 shrink-0 items-center justify-center rounded-full border border-border bg-raised shadow-solid-round active:bg-accent"
      >
        <Icon as={Search} className="size-5" />
      </Pressable>
    </View>
  );
}

const CREATE: ReadonlyArray<{ kind: SidebarRowKind; label: string; icon: LucideIcon }> = [
  { kind: "bot", label: "New Bot", icon: MessageCircle },
  { kind: "group", label: "New group", icon: MessagesSquare },
  { kind: "channel", label: "New channel", icon: Hash },
];

const APPS = ["gmail", "google-calendar", "github"] as const;

const CREATE_ROW = "min-h-13 gap-3 rounded-none px-0";

/** Android Back and a tap outside close the menu, because it is a `Modal`. */
export function MobileCreateMenu({ onNew, onConnectApps }: MobileCreateMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label="New" className="size-10">
            <Icon as={Plus} className="size-5" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-66 rounded-[20px] bg-raised px-4 py-1">
        {CREATE.map(({ kind, label, icon }) => (
          <DropdownMenuItem key={kind} className={CREATE_ROW} onSelect={() => onNew?.(kind)}>
            <Icon as={icon} className="size-5" />
            <Text className="shrink font-semibold">{label}</Text>
          </DropdownMenuItem>
        ))}
        <View className="h-px bg-border" />
        <DropdownMenuItem className={CREATE_ROW} onSelect={onConnectApps}>
          <Icon as={Blocks} className="size-5" />
          <View className="min-w-0 flex-1 items-start">
            <Text className="font-semibold">Connect apps</Text>
          </View>
          <View className="flex-row items-center gap-2.25">
            {APPS.map((app) => (
              <AppLogo key={app} app={app} />
            ))}
          </View>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MobileAccountButton({ initials, picture, onSelect }: MobileAccountButtonProps) {
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label="Account and Settings"
      onPress={onSelect}
      className="size-11 rounded-full"
    >
      {picture ? (
        <Avatar alt="" className="size-full">
          <AvatarImage src={picture} />
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      ) : (
        <Text className="font-semibold">{initials}</Text>
      )}
    </Button>
  );
}
