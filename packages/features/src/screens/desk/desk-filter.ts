import { DeskItemType } from "@duckbot/domain";
import { useEffect } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";
import { useNavigation } from "../../navigation";

/** The Desk filters. They live in the URL: `/desk?bot=<bot>&type=<type>`. */
export interface DeskFilter {
  bot?: string;
  type?: DeskItemType;
}

/** A wrong type in the URL filters nothing. */
export function deskFilterOf(search: Readonly<Record<string, string>>): DeskFilter {
  const type = DeskItemType.safeParse(search["type"]);
  return { ...(search["bot"] ? { bot: search["bot"] } : {}), ...(type.success ? { type: type.data } : {}) };
}

/**
 * The last filters of each User since the app started. Memory only: a new start shows all of Desk,
 * so an old filter cannot hide something that needs the User.
 */
const lastFilters = new WeakMap<UserText, DeskFilter>();

/** The Desk page remembers its filters. On mobile, the sidebar is not mounted while it is closed. */
export function useRememberDeskFilter(): void {
  const { pathname, search } = useNavigation();
  const user = useUserText();
  useEffect(() => {
    // A link to one item (`?item=`) has no filters and does not change them.
    if (pathname === "/desk" && !search["item"] && user.isOpen) lastFilters.set(user, deskFilterOf(search));
  }, [pathname, search, user]);
}

export function savedDeskFilter(user: UserText, mobile: boolean) {
  const { type, ...filter } = lastFilters.get(user) ?? {};
  // On mobile, the Desk tab must not open the Approvals page.
  return type && !(mobile && type === "approval") ? { ...filter, type } : filter;
}

/** Opens Desk with the last filters, for example after a visit to chat or to a Task. */
export function useOpenDesk({ mobile = false } = {}): () => void {
  const nav = useNavigation();
  const user = useUserText();
  return () => {
    nav.navigate({ pathname: "/desk", search: savedDeskFilter(user, mobile) });
  };
}
