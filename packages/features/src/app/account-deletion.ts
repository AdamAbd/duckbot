import { queryKeys, stoppedUntil, useMe } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { UiStorage } from "./user-text";

/** The final date of a deletion that started on this device. The next sign-in page shows it. */
const DATE_KEY = "duckbot.accountDeletion";
const TOAST_ID = "account-deletion";

export const rememberDeletion = (storage: UiStorage, finalDate: string) => storage.set(DATE_KEY, finalDate);

/** `31 December` */
export const dayOf = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(new Date(iso));

/** An account that opens is not in deletion, so the date from before is not for this User. */
export function AccountDeletionSync({ storage }: { storage: UiStorage }) {
  const userId = useMe().data?.user.id;
  useEffect(() => {
    if (userId) storage.set(DATE_KEY, "");
  }, [storage, userId]);
  return null;
}

/**
 * Sign-in page (Figma 09.12 K13): the final date of the account, from the server after a sign-in, or from this device.
 * It stays until the page closes.
 */
export function useDeletionNotice(storage: UiStorage) {
  const qc = useQueryClient();
  // Only a look: a second `useMe()` below the guard loads the failed session again, and the guard then removes the page.
  const error = qc.getQueryState(queryKeys.me)?.error;
  const saved = storage.get(DATE_KEY);
  const date = stoppedUntil(error) ?? (saved && Date.parse(saved) > Date.now() ? saved : null);
  useEffect(() => {
    if (!date) return;
    toast.success(`Deletion is set for ${dayOf(date)}`, {
      id: TOAST_ID,
      description: "Sign in before then to keep it.",
      duration: Infinity,
    });
    return () => void toast.dismiss(TOAST_ID);
  }, [date]);
}
