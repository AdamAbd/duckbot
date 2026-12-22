import { Calendar, Inbox, ListChecks, MessageSquare, Settings } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import { Icon, cn } from "../../lib/rn";
import { ShellContext } from "../../lib/rn-shell";
import type { RailDestination, RailItemProps, RailProps } from "./rail.types";

/** One 36×36 Rail button (`radius/control`). Active = `sidebar-accent` fill. Long-press shows no tooltip on mobile. */
export function RailItem({ label, icon, active = false, onSelect }: RailItemProps) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      aria-selected={active}
      onPress={onSelect}
      className={cn(
        "size-9 shrink-0 items-center justify-center rounded-control active:bg-sidebar-accent",
        active && "bg-background shadow-sm ring-1 ring-border",
      )}
    >
      {icon}
    </Pressable>
  );
}

const ITEMS: { id: RailDestination; label: string; icon: React.ReactNode }[] = [
  { id: "chats", label: "Chats", icon: <Icon as={MessageSquare} className="text-sidebar-foreground" /> },
  { id: "desk", label: "Desk", icon: <Icon as={Inbox} className="text-sidebar-foreground" /> },
  { id: "tasks", label: "Tasks", icon: <Icon as={ListChecks} className="text-sidebar-foreground" /> },
  { id: "routines", label: "Routines", icon: <Icon as={Calendar} className="text-sidebar-foreground" /> },
];

/** Icon rail (52): Chats, Desk, Tasks, Routines, then Usage Ring, Settings, User. Picking one closes the drawer. */
export function Rail({ active, onNavigate, usage, onOpenSettings, user, className }: RailProps) {
  const shell = React.useContext(ShellContext);
  return (
    <View
      aria-label="Main"
      className={cn(
        "h-full w-rail shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar pt-2 pb-3",
        className,
      )}
    >
      {ITEMS.map((item) => (
        <RailItem
          key={item.id}
          label={item.label}
          icon={item.icon}
          active={active === item.id}
          onSelect={() => {
            onNavigate?.(item.id);
            shell?.closeSidebar();
          }}
        />
      ))}
      <View className="flex-1" />
      <View className="flex-col items-center gap-0.5">
        {usage}
        <RailItem
          label="Settings"
          icon={<Icon as={Settings} className="text-sidebar-foreground" />}
          onSelect={() => {
            shell?.closeSidebar();
            onOpenSettings?.();
          }}
        />
        {user}
      </View>
    </View>
  );
}
