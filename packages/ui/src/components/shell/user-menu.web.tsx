import { Bell, ChevronDown, ShieldCheck, LogOut, User } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";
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

/** User avatar and name at the bottom of the sidebar with the User Menu (288): Account, Notifications, Log out. */
export function UserMenu({
  name,
  email,
  initials,
  picture,
  onAdmin,
  onAccount,
  onNotifications,
  onLogOut,
  open,
  onOpenChange,
}: UserMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Account menu"
            className="focus-line -ml-0.5 flex h-9 min-w-0 items-center gap-2.5 rounded-control px-1 text-sm font-semibold text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Avatar className="size-6.5">
              {picture ? <AvatarImage src={picture} alt="" /> : null}
              <AvatarFallback className="text-xs text-foreground">{initials}</AvatarFallback>
            </Avatar>
            <span className="truncate">{name}</span>
            <ChevronDown className="-ml-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        }
      />
      <DropdownMenuContent side="top" align="start" className="w-popover">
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
          {onAdmin ? (
            <DropdownMenuItem onSelect={onAdmin}>
              <ShieldCheck /> Admin
            </DropdownMenuItem>
          ) : null}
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
