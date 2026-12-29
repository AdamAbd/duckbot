import { z } from "zod";
import { PUBLISH_REPORT_TOOL } from "./collaboration";
import { APP_APPROVAL_TOOL, MCP_RUN_TOOL, mustReadApproval, SKILL_SCRIPT_TOOL, TERMINAL_TOOL } from "./proactivity";
import { deskItemNotifies, type DeskItem } from "./desk";
import { Id } from "./ids";
import { DEFAULT_WARNING_LEVEL, WarningLevel } from "./usage";
import { NotificationKind, NotificationPreferences } from "./user";

/**
 * Notifications (harness.md "Notifications"). Four kinds, four Surfaces. Payloads carry fixed
 * plain sentences and ids only: never chat text, Memory, or Secret values.
 */

/**
 * Settings -> `Notifications`, stored per User. The device switch (`deviceEnabled`)
 * lives on each device (browser permission plus its push subscription), not here.
 *
 * `Needs you` off with results on is not a choice since M43. Each read changes this pair to `Everything`,
 * also when an earlier app sends it.
 */
export const NotificationSettings = NotificationPreferences.omit({ deviceEnabled: true })
  .extend({
    /** Usage › `Warn me`: percent left of each Coding Agent limit, `null` for `Off`. */
    fiveHourWarning: WarningLevel.optional(),
    weeklyWarning: WarningLevel.optional(),
    /** The one switch of an earlier app: `true` when a limit has a level. */
    usageWarning: z.boolean().optional(),
  })
  .transform(({ fiveHourWarning, weeklyWarning, usageWarning, ...rest }) => {
    // Saved by an earlier version, there is only the switch. A new account has nothing saved.
    const start = usageWarning === false ? null : DEFAULT_WARNING_LEVEL;
    const levels = {
      fiveHourWarning: fiveHourWarning === undefined ? start : fiveHourWarning,
      weeklyWarning: weeklyWarning === undefined ? start : weeklyWarning,
    };
    return {
      ...rest,
      needsYou: rest.needsYou || rest.doneWhileAway,
      ...levels,
      usageWarning: levels.fiveHourWarning !== null || levels.weeklyWarning !== null,
    };
  });
export type NotificationSettings = z.infer<typeof NotificationSettings>;

/** The three cards of `Tell me about`, and the two saved values of each. */
export const NOTIFICATION_CHOICES = {
  "needs-you": { needsYou: true, doneWhileAway: false },
  everything: { needsYou: true, doneWhileAway: true },
  nothing: { needsYou: false, doneWhileAway: false },
} as const;
export type NotificationChoice = keyof typeof NOTIFICATION_CHOICES;

export function notificationChoice({
  needsYou,
  doneWhileAway,
}: Pick<NotificationSettings, "needsYou" | "doneWhileAway">): NotificationChoice {
  if (doneWhileAway) return "everything";
  return needsYou ? "needs-you" : "nothing";
}

export const UpdateNotificationSettingsInput = z.object({
  fiveHourWarning: WarningLevel.optional(),
  weeklyWarning: WarningLevel.optional(),
  /** Only an earlier app sends it. */
  usageWarning: z.boolean().optional(),
  needsYou: z.boolean().optional(),
  doneWhileAway: z.boolean().optional(),
});
export type UpdateNotificationSettingsInput = z.infer<typeof UpdateNotificationSettingsInput>;

/** The switch of an earlier app changes the levels only when it changes: `on` again keeps `10% left`. */
export function changeNotificationSettings(
  saved: NotificationSettings,
  { usageWarning, ...input }: UpdateNotificationSettingsInput,
): NotificationSettings {
  const level = usageWarning ? DEFAULT_WARNING_LEVEL : null;
  const levels =
    usageWarning === undefined || usageWarning === saved.usageWarning
      ? {}
      : { fiveHourWarning: level, weeklyWarning: level };
  return NotificationSettings.parse({ ...saved, ...levels, ...input });
}

export const PushSurface = z.enum(["web", "desktop", "mobile"]);

/** A browser Push API subscription (`PushSubscription.toJSON()`). Phase 2 adds FCM tokens. */
export const PushSubscriptionInput = z.object({
  surface: PushSurface.default("web"),
  endpoint: z.url().max(2048),
  keys: z.object({ p256dh: z.string().min(16).max(256), auth: z.string().min(8).max(64) }),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>;

export const RemovePushSubscriptionInput = z.object({ endpoint: z.url().max(2048) });

export const VapidKeyResponse = z.object({ publicKey: z.string().nullable() });

/** What the service worker receives. `approval` lets the notification Approve or Deny in place. */
export const PushPayload = z.object({
  kind: NotificationKind,
  title: z.string().max(80),
  body: z.string().max(160),
  /** Path to open on click, for example `/desk`. */
  url: z.string().startsWith("/"),
  deskItemId: Id.optional(),
  approval: z.object({ bot: z.string(), id: Id }).optional(),
});
export type PushPayload = z.infer<typeof PushPayload>;

/**
 * An App tool or an MCP tool can send an email too, and a command or a Skill script can do anything on the Computer.
 * A Report gets a public link.
 * The docked card opens their values, but a notification has no place for them.
 */
export function mustOpenApproval(toolName: string | undefined): boolean {
  return (
    mustReadApproval(toolName) ||
    toolName === APP_APPROVAL_TOOL ||
    toolName === MCP_RUN_TOOL ||
    toolName === TERMINAL_TOOL ||
    toolName === SKILL_SCRIPT_TOOL ||
    toolName === PUBLISH_REPORT_TOOL
  );
}

/**
 * The `Approve` and `Deny` buttons of a push notification. A Routine or Trigger change, a Coding
 * Agent, an email, an App tool, an MCP tool, a command, a Skill script, and a Report have none: the notification does not
 * show the values, so the User answers in Desk.
 */
export function notificationApproval(
  item: { type: string; refId: string; meta: Record<string, string> },
  bot: string,
): Pick<PushPayload, "approval"> {
  if (item.type !== "approval" || mustOpenApproval(item.meta["toolName"])) return {};
  return { approval: { bot, id: item.refId } };
}

/** Fixed sentences per kind. The Bot name is the only variable part. */
export function notificationText(kind: NotificationKind, botName: string): { title: string; body: string } {
  switch (kind) {
    case "approval-needed":
      return { title: botName, body: "Needs your approval." };
    case "secret-needed":
      return { title: botName, body: "Needs a key to continue." };
    case "missed-run":
      return { title: botName, body: "A routine didn't run." };
    case "run-started":
      return { title: botName, body: "Started a Run on this Desktop." };
  }
}

export function notificationKindForDesk(type: string): NotificationKind | null {
  switch (type) {
    case "approval":
    case "profile-proposal":
      return "approval-needed";
    case "secret-request":
      return "secret-needed";
    case "missed-run":
      return "missed-run";
    default:
      return null;
  }
}

/** The alert of a routine result or a Channel reply, for `Everything`. */
export const RESULT_BODY = "Finished something.";

/**
 * The alert of the Desktop app for one new Desk item, or `null`. `approve`: the alert can have `Approve` and
 * `Deny`, with the same rule as a push. A click on the alert only opens the item.
 */
export function desktopAlert(
  item: Pick<DeskItem, "type" | "state" | "refId" | "meta">,
  settings: Pick<NotificationSettings, "needsYou" | "doneWhileAway">,
  bot: { name: string; slug: string },
): { title: string; body: string; approve: boolean } | null {
  if (item.meta["quiet"]) return null;
  if (item.type === "routine" || item.type === "channel-reply")
    return settings.doneWhileAway ? { title: bot.name, body: RESULT_BODY, approve: false } : null;
  const kind = notificationKindForDesk(item.type);
  if (!kind || !deskItemNotifies(item) || !settings.needsYou) return null;
  return { ...notificationText(kind, bot.name), approve: !!notificationApproval(item, bot.slug).approval };
}

/**
 * Android uses FCM. The server stores iOS registrations for a future delivery service.
 * Never log a device token.
 */
export const RegisterDeviceInput = z.object({
  platform: z.enum(["android", "ios"]),
  token: z.string().min(16).max(4096),
  appVersion: z.string().max(40).optional(),
});
export type RegisterDeviceInput = z.infer<typeof RegisterDeviceInput>;

export const RemoveDeviceInput = z.object({ token: z.string().min(16).max(4096) });
export type RemoveDeviceInput = z.infer<typeof RemoveDeviceInput>;
