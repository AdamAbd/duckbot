import { z } from "zod";
import { Id, TimeZone, Timestamp } from "./ids";

/** M8: `Light`, `Dark`, or `System`. One choice per User; never per Bot. */
export const ThemeChoice = z.enum(["light", "dark", "system"]);
export type ThemeChoice = z.infer<typeof ThemeChoice>;

/** Composer on web and Desktop. `mod-enter`: `⌘ Enter` on macOS, `Ctrl Enter` on Windows and Linux. */
export const SendWith = z.enum(["enter", "mod-enter"]);
export type SendWith = z.infer<typeof SendWith>;

/** One person with one Duck Bot login (ADR 0006: no Workspace, Team, or members). */
export const User = z.object({
  id: Id,
  name: z.string().min(1).max(120),
  email: z.email(),
  timezone: TimeZone,
  /** M8 Theme (Settings > General > Theme). Applies to every Surface of the User. */
  theme: ThemeChoice.default("system"),
  sendWith: SendWith.default("enter"),
  /** More detail of the work steps, for all Bots. It never changes what a Bot can do. */
  advancedMode: z.boolean().default(false),
  /** The ID of the account picture. It changes with each new picture. None: the initials show. */
  picture: z.uuid().nullish(),
  createdAt: Timestamp,
});
export type User = z.infer<typeof User>;

export const DEFAULT_TIMEZONE = "UTC";

/** `Delete account` (M42): the account is stopped at once, and the User can keep it for this time. */
export const ACCOUNT_DELETION_DAYS = 7;

export const UpdateAccountInput = z.object({
  name: z.string().min(1).max(120).optional(),
  timezone: TimeZone.optional(),
  theme: ThemeChoice.optional(),
  sendWith: SendWith.optional(),
  advancedMode: z.boolean().optional(),
});
export type UpdateAccountInput = z.infer<typeof UpdateAccountInput>;

/** Notification kinds (harness.md#notifications). `Everything` adds `routine-result` and `channel-reply`. */
export const NotificationKind = z.enum([
  "approval-needed",
  "secret-needed",
  "missed-run",
  "run-started",
  "routine-result",
  "channel-reply",
  /** `Send a test` in Settings. */
  "test",
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const NotificationPreferences = z.object({
  /** `This browser`, `This Desktop`, or `This phone` device switch. */
  deviceEnabled: z.boolean(),
  needsYou: z.boolean().default(true),
  doneWhileAway: z.boolean().default(false),
  /** Always on: every remote-started Run must announce itself on that Desktop. */
  runStartedOnDesktop: z.literal(true).default(true),
});
export type NotificationPreferences = z.infer<typeof NotificationPreferences>;

// ---------------------------------------------------------------------------------- Theme

export type ResolvedTheme = "light" | "dark";

/**
 * The theme to paint. A stored `light` or `dark` choice always wins. `system` follows the OS
 * (`prefersDark`). Unknown values fall back to `system`.
 */
export function resolveTheme(choice: string | null | undefined, prefersDark: boolean): ResolvedTheme {
  const parsed = ThemeChoice.safeParse(choice);
  const value = parsed.success ? parsed.data : "system";
  if (value === "system") return prefersDark ? "dark" : "light";
  return value;
}

/**
 * Which choice to use now. The server value wins once it is known; before that, the locally
 * cached value (no flash on start); else `system`.
 */
export function effectiveThemeChoice(
  server: string | null | undefined,
  cached: string | null | undefined,
): ThemeChoice {
  const s = ThemeChoice.safeParse(server);
  if (s.success) return s.data;
  const c = ThemeChoice.safeParse(cached);
  return c.success ? c.data : "system";
}
