import { Bell, LogOut, User } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar.native";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.native";
import type { UserMenuProps } from "./user-menu.types";

/** User avatar at the bottom of the sidebar with the User Menu (288): Account, Notifications, Log out. */
export function UserMenu({
  name,
  email,
  initials,
  picture,
  onAccount,
  onNotifications,
  onLogOut,
  open,
  onOpenChange,
}: UserMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger>
        <Pressable
          role="button"
          aria-label="Account menu"
          className="size-9 items-center justify-center rounded-control active:bg-sidebar-accent"
        >
          <Avatar className="size-7 border border-border">
            <AvatarImage src={picture} />
            <AvatarFallback className="bg-transparent">{initials}</AvatarFallback>
          </Avatar>
        </Pressable>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-popover">
        <DropdownMenuLabel>
          <View className="flex-col">
            <Text className="font-medium">{name}</Text>
            <Text className="text-muted-foreground">{email}</Text>
          </View>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onAccount}>
            <Icon as={User} />
            Account
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onNotifications}>
            <Icon as={Bell} />
            Notifications
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogOut}>
          <Icon as={LogOut} />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
