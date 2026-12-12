import { Bell, LogOut, User } from "lucide-react";
import { Avatar, AvatarFallback } from "../ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import type { UserMenuProps } from "./user-menu.types";

/** User avatar at the bottom of the Rail with the User Menu (288): Account, Notifications, Log out. */
export function UserMenu({
  name,
  email,
  initials,
  onAccount,
  onNotifications,
  onLogOut,
  open,
  onOpenChange,
}: UserMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="flex size-9 items-center justify-center rounded-control outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Avatar className="size-7">
            <AvatarFallback className="bg-transparent text-sm text-foreground">{initials}</AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-popover">
        <DropdownMenuLabel className="flex flex-col px-2 py-1.5 text-sm font-normal">
          <span className="font-medium text-foreground">{name}</span>
          <span className="text-muted-foreground">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onAccount}>
            <User />
            Account
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onNotifications}>
            <Bell />
            Notifications
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogOut}>
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
