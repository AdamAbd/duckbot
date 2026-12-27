import { ApiError, useMe } from "@duckbot/data";

export type SessionStatus = "loading" | "guest" | "user" | "error";

/** Session from `GET /api/me`: 401 means signed out. */
export function useSession() {
  const me = useMe();
  const status: SessionStatus = me.data
    ? "user"
    : me.isPending
      ? "loading"
      : me.error instanceof ApiError && me.error.status === 401
        ? "guest"
        : "error";
  return { status, me: me.data ?? null, error: me.error, refetch: me.refetch };
}

/** The chat with the Chief of Staff: `Go home`, and `/` when there is no last conversation. */
export function homePath(me: { bots: ReadonlyArray<{ slug: string; role: string }> } | null): string {
  const bot = me?.bots.find((b) => b.role === "chief-of-staff") ?? me?.bots[0];
  return `/chat/${bot?.slug ?? "chief-of-staff"}`;
}

/** Only same-app paths are allowed as a redirect target (no open redirects). */
export function safeRedirect(value: string | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}
