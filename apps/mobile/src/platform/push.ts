import { queryKeys, type ApiClient } from "@duckbot/data";
import { matchQuery, onlineManager, type QueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { Platform as RN } from "react-native";

/**
 * Mobile push (M4). Server pushes (FCM, `Needs you` items) and local notifications share one
 * channel and one category with inline Approve and Deny. The server ApprovalStore stays the
 * source of truth: an action only calls `POST /api/bots/:bot/approvals/:id`; the app never shows
 * "Approved" before the server confirms.
 *
 * FCM needs the owner's Firebase project (`google-services.json`, see apps/mobile/AGENTS.md
 * "Push"). Without it `registerPush()` returns `null` and the app runs with push off.
 */
export interface PushRegistration {
  /** FCM device token sent to `POST /api/notifications/devices`. */
  token: string;
  platform: "android" | "ios";
}

export interface PushAction {
  /** `approve`, `deny`, or `open` (tap on the notification body). */
  action: "approve" | "deny" | "open";
  /** Payload of the push. Never a Secret value. */
  data: PushData;
}

/** Push payload (`data`): fixed fields only; never chat text, Memory, or Secret values. */
export interface PushData {
  kind?: string;
  bot?: string;
  approvalId?: string;
  deskItemId?: string;
  /** In-app path to open on tap, for example `/desk?type=approval`. */
  url?: string;
}

/** Android channel for `Needs you` items (approvals, secret requests, missed Runs). */
export const NEEDS_YOU_CHANNEL = "needs_you";
/** Category with inline Approve / Deny (identifiers must not contain `:` or `-`). */
export const APPROVAL_CATEGORY = "approval";

let pushBots: readonly { id: string; name: string }[] = [];

/** Use only names that the current session already has. */
export function setPushBots(bots: typeof pushBots) {
  pushBots = bots;
}

let setup: Promise<void> | null = null;

/** Channel, category, and the foreground handler. Safe to call many times. */
export function ensurePushSetup(): Promise<void> {
  setup ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: RN.OS === "android",
        shouldSetBadge: false,
      }),
    });
    if (RN.OS === "android") {
      await Notifications.setNotificationChannelAsync(NEEDS_YOU_CHANNEL, {
        name: "Needs you",
        description: "Approvals and other items that wait for you.",
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    // Android must start the JS listener even when the system has stopped the app.
    const opensAppToForeground = RN.OS === "android";
    await Notifications.setNotificationCategoryAsync(APPROVAL_CATEGORY, [
      { identifier: "deny", buttonTitle: "Deny", options: { opensAppToForeground, isDestructive: true } },
      { identifier: "approve", buttonTitle: "Approve", options: { opensAppToForeground } },
    ]);
    if (RN.OS === "android") {
      // Expo presents data messages in the background. In the foreground it emits the
      // receipt but skips the notification handler. Present a local copy on the same channel.
      const recent = new Set<string>();
      Notifications.addNotificationReceivedListener(({ request }) => {
        const { trigger, content, identifier } = request;
        if (!trigger || !("type" in trigger) || trigger.type !== "push") return;
        if (!trigger.remoteMessage || trigger.remoteMessage.notification) return;
        if (!content.title || !content.body || recent.has(identifier)) return;
        recent.add(identifier);
        if (recent.size > 128) recent.delete(recent.values().next().value!);
        const { body, data, categoryIdentifier } = content;
        const title =
          data?.kind === "approval-needed"
            ? (pushBots.find((bot) => bot.id === data.bot)?.name ?? "Duck Bot")
            : content.title;
        void Notifications.scheduleNotificationAsync({
          identifier,
          content: { title, body, data, ...(categoryIdentifier ? { categoryIdentifier } : {}) },
          trigger: { channelId: NEEDS_YOU_CHANNEL },
        }).catch(() => recent.delete(identifier));
      });
    }
  })().catch((error: unknown) => {
    setup = null;
    throw error;
  });
  return setup;
}

/** `granted`, `denied`, or `undetermined`. Never shows the system dialog. */
export async function pushPermission(): Promise<"granted" | "denied" | "undetermined"> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return "granted";
  return current.canAskAgain ? "undetermined" : "denied";
}

/**
 * The FCM token when notifications are allowed and Firebase is configured, else `null`.
 * Never asks for permission itself (D7: ask only when the first `Needs you` item arrives).
 */
export async function registerPush(): Promise<PushRegistration | null> {
  try {
    await ensurePushSetup();
    if ((await pushPermission()) !== "granted") return null;
    const device = await Notifications.getDevicePushTokenAsync();
    if (typeof device.data !== "string" || device.data.length < 16) return null;
    return { token: device.data, platform: RN.OS === "ios" ? "ios" : "android" };
  } catch {
    // No google-services.json (FirebaseApp not initialized) or no Play services: push stays off.
    return null;
  }
}

function toAction(response: Notifications.NotificationResponse): PushAction | null {
  const raw = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
  const data: PushData = {};
  for (const key of ["kind", "bot", "approvalId", "deskItemId", "url"] as const) {
    const v = raw[key];
    if (typeof v === "string" && v.length <= 200) data[key] = v;
  }
  const id = response.actionIdentifier;
  if (id === "approve" || id === "deny") return { action: id, data };
  if (id === Notifications.DEFAULT_ACTION_IDENTIFIER) return { action: "open", data };
  return null;
}

/**
 * Subscribe to notification taps and inline actions, including the one that cold-started the app.
 * Each response is delivered once.
 */
export function onPushAction(handler: (action: PushAction) => void, since = 0): () => void {
  let active = true;
  const seen = new Set<string>();
  const deliver = (response: Notifications.NotificationResponse | null) => {
    if (!active || !response) return;
    if (since && !(response.notification.date >= since)) return;
    const key = `${response.notification.request.identifier}:${response.actionIdentifier}`;
    if (seen.has(key)) return;
    seen.add(key);
    const action = toAction(response);
    if (action) {
      handler(action);
      Notifications.clearLastNotificationResponse();
      void Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => {});
    }
  };
  try {
    deliver(Notifications.getLastNotificationResponse());
  } catch {
    // Ignore when native notification response is unavailable.
  }
  const sub = Notifications.addNotificationResponseReceivedListener(deliver);
  return () => {
    active = false;
    sub.remove();
  };
}

/** Local notification in the same channel and category as a server push (dev probe, tests). */
export async function presentLocalPush(input: { title: string; body?: string; data: PushData; approval?: boolean }) {
  await ensurePushSetup();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: input.title,
      ...(input.body ? { body: input.body } : {}),
      data: { ...input.data },
      ...(input.approval ? { categoryIdentifier: APPROVAL_CATEGORY } : {}),
    },
    trigger: RN.OS === "android" ? { channelId: NEEDS_YOU_CHANNEL } : null,
  });
}

type Desk = Awaited<ReturnType<ApiClient["listDesk"]>>;

type Approvals = Awaited<ReturnType<ApiClient["listApprovals"]>>;

function deskMatches(data: Desk | Desk["doneWhileAway"][number]) {
  const items = "doneWhileAway" in data ? data.doneWhileAway : [data];
  const closed = items.filter(
    (item) => item.type === "approval" && (item.state === "resolved" || item.state === "expired"),
  );
  if (!closed.length) return;
  return (push: PushData) =>
    closed.some(
      (item) =>
        item.id === push.deskItemId &&
        (push.approvalId === undefined || push.approvalId === item.refId) &&
        (push.bot === undefined || push.bot === item.botId),
    );
}

// A full-screen chat has no Tab Bar to load Desk. Some alerts have only the Desk item ID.
function chatMatches(approvals: Approvals, desk?: Desk) {
  const closed = approvals.filter((a) => a.status === "approved" || a.status === "denied" || a.status === "expired");
  if (!closed.length) return;
  return (push: PushData) => {
    if (push.bot !== undefined || push.approvalId !== undefined) {
      return closed.some((a) => a.botId === push.bot && a.id === push.approvalId);
    }
    const item = desk?.needsYou.find((item) => item.type === "approval" && item.id === push.deskItemId);
    return item && closed.some((a) => a.botId === item.botId && a.id === item.refId);
  };
}

/** Observe existing server loads. Missing items, optimistic writes and failed loads prove nothing. */
export function watchDeskNotifications(client: QueryClient, userId: string, active: () => boolean, since: number) {
  if (RN.OS !== "android") return;
  let watching = true;
  const current = () =>
    watching &&
    active() &&
    onlineManager.isOnline() &&
    client.getQueryData<Awaited<ReturnType<ApiClient["me"]>>>(queryKeys.me)?.user.id === userId;
  const starts = new WeakMap<object, number>();
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const { query, action } = event;
    const desk = matchQuery({ queryKey: queryKeys.allDesk }, query);
    const [, bot] = query.queryKey;
    if (!desk && !(typeof bot === "string" && matchQuery({ queryKey: queryKeys.allApprovals(bot) }, query))) return;
    if (action.type === "fetch" && current()) starts.set(query, Date.now());
    if (action.type !== "success" || action.manual || !current()) return;
    const started = starts.get(query);
    if (started === undefined) return;
    const matches = desk
      ? deskMatches(query.state.data as Desk | Desk["doneWhileAway"][number])
      : chatMatches(query.state.data as Approvals, client.getQueryData<Desk>(queryKeys.desk()));
    if (!matches) return;
    void Notifications.getPresentedNotificationsAsync()
      .then(async (notifications) => {
        for (const { date, request } of notifications) {
          if (!current()) return;
          if (!(date >= since && date <= started)) continue;
          const payload = request.content.data;
          if (payload?.kind !== "approval-needed" || !matches(payload)) continue;
          await Notifications.dismissNotificationAsync(request.identifier).catch(() => {});
        }
      })
      .catch(() => {});
  });
  return () => {
    watching = false;
    unsubscribe();
  };
}
