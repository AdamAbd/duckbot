import type { MobileAccountButtonProps, MobileCreateMenuProps, MobileTabBarProps } from "./mobile-shell.types";

/** Web and Desktop have the sidebar (`AppSidebar`). */
export function MobileTabBar(_props: MobileTabBarProps) {
  return null;
}

/** Web and Desktop have the menu of `+` in the sidebar. */
export function MobileCreateMenu(_props: MobileCreateMenuProps) {
  return null;
}

/** Web and Desktop have the `UserMenu` in the sidebar. */
export function MobileAccountButton(_props: MobileAccountButtonProps) {
  return null;
}
