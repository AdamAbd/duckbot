import { z } from "zod";
import { PUBLISH_REPORT_TOOL } from "./collaboration";
import {
  DEFAULT_QUIET_HOURS,
  QuietHours,
  APP_APPROVAL_TOOL,
  APP_TOOL,
  MCP_RUN_TOOL,
  mustReadApproval,
  SKILL_SCRIPT_TOOL,
  TERMINAL_TOOL,
} from "./proactivity";
import { deskItemNotifies, type DeskItem } from "./desk";
import { DeviceApp } from "./device";
import { Id } from "./ids";
import { DEFAULT_WARNING_LEVEL, WarningLevel } from "./usage";
import { NotificationKind, NotificationPreferences } from "./user";

/**
 * Notifications (harness.md "Notifications"). Four Surfaces. Payloads carry fixed
 * plain sentences and ids only: never chat text, Memory, or Secret values.
 */

/**
 * Settings -> `Notifications`, stored per User. The switch of each device (`deviceEnabled`) is not here:
 * the server keeps it with the registration of the device (`NotificationDevice`).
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
    /** One range for all Bots, in the Time zone of the User. The Heartbeat of each Bot has its own. */
    quietHours: QuietHours.default({ ...DEFAULT_QUIET_HOURS, enabled: false }),
    /** Only in an answer of the server: its clock is in the range now. It is never saved. */
    quietNow: z.boolean().optional(),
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
  /** Only the values that change. */
  quietHours: QuietHours.partial().optional(),
});
export type UpdateNotificationSettingsInput = z.infer<typeof UpdateNotificationSettingsInput>;

/** The switch of an earlier app changes the levels only when it changes: `on` again keeps `10% left`. */
export function changeNotificationSettings(
  saved: NotificationSettings,
  { usageWarning, quietHours, ...input }: UpdateNotificationSettingsInput,
): NotificationSettings {
  const level = usageWarning ? DEFAULT_WARNING_LEVEL : null;
  const levels =
    usageWarning === undefined || usageWarning === saved.usageWarning
      ? {}
      : { fiveHourWarning: level, weeklyWarning: level };
  return NotificationSettings.parse({
    ...saved,
    ...levels,
    ...input,
    quietHours: { ...saved.quietHours, ...quietHours },
  });
}

/**
 * What happened to `Send a test`, for each device that is on. A Desktop app that is not open cannot show it, so it is
 * in `closed`. `failed`: the push service did not take it.
 */
export const TestNotificationResult = z.object({
  sent: z.number().int().min(0),
  closed: z.number().int().min(0),
  failed: z.number().int().min(0),
});
export type TestNotificationResult = z.infer<typeof TestNotificationResult>;

export const PushSurface = z.enum(["web", "desktop", "mobile"]);

/** The switch in a registration. An earlier app sends neither, and a device that is off stays off. */
const deviceSwitch = {
  /** The last state that the device knows. The server uses it only for a new device, or with `changed`. */
  enabled: z.boolean().optional(),
  /** The User uses the switch of this device now. */
  changed: z.boolean().optional(),
};

/** The answer to a registration. An earlier server does not send `enabled`. */
export const DeviceSaved = z.object({ ok: z.literal(true), enabled: z.boolean().default(true) });

export type DeviceSaved = z.infer<typeof DeviceSaved>;

/** The answer after a token is removed. `enabled` is the last switch of the phone, if the server had the token. */
export const DeviceRemoved = z.object({ ok: z.literal(true), enabled: z.boolean().optional() });
export type DeviceRemoved = z.infer<typeof DeviceRemoved>;

/** What a device says about itself. */
export const ReportDeviceInput = z.object({
  surface: PushSurface,
  /** `blocked`: the browser or the phone refuses notifications. `unregistered`: it has no push registration. */
  state: z.enum(["on", "off", "blocked", "unregistered"]),
  /** With `blocked`: the last switch that the device knows, for a device that the server does not know. */
  enabled: z.boolean().optional(),
  /** The User uses the switch of this device now. Without it, the saved state of the server stays. */
  changed: z.boolean().optional(),
});
export type ReportDeviceInput = z.infer<typeof ReportDeviceInput>;
/** The state on the server after the report. */
export const ReportDeviceResult = ReportDeviceInput.pick({ state: true });
export type ReportDeviceResult = z.infer<typeof ReportDeviceResult>;

/** One row of `Devices` in Settings -> `Notifications`. It never has a push address or a token. */
export const NotificationDevice = z.object({
  id: Id,
  name: z.string(),
  /** Null: an app from before the server saved it. */
  app: DeviceApp.nullable(),
  /** `blocked` can change only on that device. */
  state: z.enum(["on", "off", "blocked"]),
  current: z.boolean(),
});
export type NotificationDevice = z.infer<typeof NotificationDevice>;

export const SwitchDeviceInput = z.object({ enabled: z.boolean() });

/** A browser Push API subscription (`PushSubscription.toJSON()`). Phase 2 adds FCM tokens. */
export const PushSubscriptionInput = z.object({
  surface: PushSurface.default("web"),
  endpoint: z.url().max(2048),
  keys: z.object({ p256dh: z.string().min(16).max(256), auth: z.string().min(8).max(64) }),
  ...deviceSwitch,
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
    toolName === APP_TOOL ||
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

const RESULT_BODY = "Finished something.";

/** An open Desktop app asks for Desk so often: for its alerts, and for a test. */
export const DESKTOP_CHECK_MS = 30_000;

/** `Send a test`. It is from no Bot. */
export const TEST_NOTIFICATION = { title: "Duck Bot", body: "This is a test. Notifications work here." } as const;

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
    case "routine-result":
    case "channel-reply":
      return { title: botName, body: RESULT_BODY };
    case "test":
      return TEST_NOTIFICATION;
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
    case "routine":
      return "routine-result";
    case "channel-reply":
      return "channel-reply";
    default:
      return null;
  }
}

/** Only `Everything` sends these kinds. */
export function isResultNotification(kind: NotificationKind): boolean {
  return kind === "routine-result" || kind === "channel-reply";
}

type SelectedCard = Pick<NotificationSettings, "needsYou" | "doneWhileAway">;

/**
 * The notification of one Desk item with the selected card, or `null`. Web Push, Android push, and the Desktop
 * alerts all use this rule.
 */
export function deskNotification(
  item: Pick<DeskItem, "type" | "state" | "meta">,
  settings: SelectedCard,
  botName: string,
): { kind: NotificationKind; title: string; body: string } | null {
  const kind = notificationKindForDesk(item.type);
  if (!kind || item.meta["quiet"]) return null;
  const wanted = isResultNotification(kind) ? settings.doneWhileAway : deskItemNotifies(item) && settings.needsYou;
  return wanted ? { kind, ...notificationText(kind, botName) } : null;
}

/** The Toast of one Desk item, or `null`. A usage warning and a Dreaming summary have a Toast and no notification. */
export function deskToast(
  item: Pick<DeskItem, "type" | "state" | "meta">,
  settings: SelectedCard,
  botName: string,
): { kind: string; title: string; body: string } | null {
  if (item.type === "usage-warning")
    return deskItemNotifies(item) && settings.needsYou
      ? { kind: "usage-warning", title: botName, body: "A usage limit is close." }
      : null;
  if (item.type === "dreaming")
    return settings.doneWhileAway ? { kind: "done", title: botName, body: RESULT_BODY } : null;
  return deskNotification(item, settings, botName);
}

/**
 * The alert of the Desktop app for one new Desk item, or `null`. `approve`: the alert can have `Approve` and
 * `Deny`, with the same rule as a push. A click on the alert only opens the item.
 */
export function desktopAlert(
  item: Pick<DeskItem, "type" | "state" | "refId" | "meta">,
  settings: SelectedCard,
  bot: { name: string; slug: string },
): { title: string; body: string; approve: boolean } | null {
  const text = deskNotification(item, settings, bot.name);
  if (!text) return null;
  return { title: text.title, body: text.body, approve: !!notificationApproval(item, bot.slug).approval };
}

/**
 * Android uses FCM. The server stores iOS registrations for a future delivery service.
 * Never log a device token.
 */
export const RegisterDeviceInput = z.object({
  platform: z.enum(["android", "ios"]),
  token: z.string().min(16).max(4096),
  appVersion: z.string().max(40).optional(),
  ...deviceSwitch,
});
export type RegisterDeviceInput = z.infer<typeof RegisterDeviceInput>;

export const RemoveDeviceInput = z.object({ token: z.string().min(16).max(4096) });
export type RemoveDeviceInput = z.infer<typeof RemoveDeviceInput>;
