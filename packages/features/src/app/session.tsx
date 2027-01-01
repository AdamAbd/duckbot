import { isSignedOut, stoppedUntil, useMe } from "@duckbot/data";

export type SessionStatus = "loading" | "guest" | "stopped" | "user" | "error";

/** Session from `GET /api/me`. `stopped`: the User deleted the account and can still keep it. */
export function useSession(fresh = false) {
  const me = useMe(fresh);
  const status: SessionStatus = me.data
    ? "user"
    : me.isPending && !me.isPaused
      ? "loading"
      : stoppedUntil(me.error)
        ? "stopped"
        : isSignedOut(me.error)
          ? "guest"
          : "error";
  return {
    status,
    checked: me.isFetchedAfterMount,
    fetching: me.isFetching,
    me: me.data ?? null,
    error: me.error,
    refetch: me.refetch,
  };
}

/** The chat with the Chief of Staff: `Go home`, and `/` when there is no last conversation. */
export function homePath(me: { bots: ReadonlyArray<{ slug: string; role: string }> } | null): string {
  const bot = me?.bots.find((b) => b.role === "chief-of-staff") ?? me?.bots[0];
  return `/chat/${bot?.slug ?? "chief-of-staff"}`;
}

const SAME_APP = "https://app.invalid";

/** Only same-app paths are allowed as a redirect target (no open redirects). */
export function safeRedirect(value: string | undefined): string | null {
  if (!value?.startsWith("/")) return null;
  try {
    // The parser reads `/\evil` and `/<tab>/evil` as another host, as a browser does.
    return new URL(value, SAME_APP).origin === SAME_APP && !value.includes("\\") ? value : null;
  } catch {
    return null;
  }
}
