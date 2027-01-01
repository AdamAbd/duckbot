import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Response = {
  actionIdentifier: string;
  notification: { date?: number; request: { identifier: string; content: { data: unknown } } };
};
const n = vi.hoisted(() => ({
  listener: null as ((r: Response) => void) | null,
  last: null as Response | null,
  received: [] as ((notification: unknown) => void)[],
  schedule: vi.fn(async () => "local"),
  granted: false,
  token: vi.fn(),
  category: vi.fn(async () => null),
  dismissed: [] as string[],
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  AndroidImportance: { HIGH: 4 },
  addNotificationReceivedListener: (receive: (notification: unknown) => void) => n.received.push(receive),
  scheduleNotificationAsync: n.schedule,
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => null),
  setNotificationCategoryAsync: n.category,
  getPermissionsAsync: vi.fn(async () => ({ granted: n.granted, canAskAgain: true })),
  getDevicePushTokenAsync: n.token,
  clearLastNotificationResponse: () => {
    n.last = null;
  },
  getLastNotificationResponse: vi.fn(() => n.last),
  addNotificationResponseReceivedListener: vi.fn((l: (r: Response) => void) => {
    n.listener = l;
    return { remove: () => (n.listener = null) };
  }),
  dismissNotificationAsync: vi.fn(async (id: string) => void n.dismissed.push(id)),
}));

const { ensurePushSetup, onPushAction, registerPush } = await import("./push");

const response = (actionIdentifier: string, data: unknown, identifier = "n1"): Response => ({
  actionIdentifier,
  notification: { request: { identifier, content: { data } } },
});

beforeEach(() => {
  n.last = null;
  n.granted = false;
  n.dismissed = [];
  n.token.mockReset();
});

describe("onPushAction", () => {
  it("maps Approve, Deny and a tap; keeps only known string fields", async () => {
    const got: unknown[] = [];
    const stop = onPushAction((a) => got.push(a));
    await Promise.resolve();
    const data = { bot: "chief-of-staff", approvalId: "apr_1", secret: "sk-x", url: 5 };
    n.listener!(response("approve", data, "a"));
    n.listener!(response("deny", data, "b"));
    n.listener!(response("expo.modules.notifications.actions.DEFAULT", { deskItemId: "d1" }, "c"));
    n.listener!(response("something-else", data, "d"));
    expect(got).toEqual([
      { action: "approve", data: { bot: "chief-of-staff", approvalId: "apr_1" } },
      { action: "deny", data: { bot: "chief-of-staff", approvalId: "apr_1" } },
      { action: "open", data: { deskItemId: "d1" } },
    ]);
    expect(n.dismissed).toEqual(["a", "b", "c"]);
    stop();
  });

  it("delivers the response that cold-started the app once", async () => {
    const cold = response("approve", { bot: "b", approvalId: "a" }, "cold");
    n.last = cold;
    const handler = vi.fn();
    const stop = onPushAction(handler);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
    n.listener!(cold);
    stop();
    const next = onPushAction(handler);
    await Promise.resolve();
    next();
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("registerPush", () => {
  it("starts the Android app for both Approval actions after process death", async () => {
    await ensurePushSetup();
    expect(n.category).toHaveBeenCalledWith("approval", [
      expect.objectContaining({ identifier: "deny", options: { opensAppToForeground: true, isDestructive: true } }),
      expect.objectContaining({ identifier: "approve", options: { opensAppToForeground: true } }),
    ]);
  });
  it("is off without permission and never asks for it", async () => {
    expect(await registerPush()).toBeNull();
    expect(n.token).not.toHaveBeenCalled();
  });

  it("is off when Firebase is not configured (token call throws)", async () => {
    n.granted = true;
    n.token.mockRejectedValue(new Error("Default FirebaseApp is not initialized"));
    expect(await registerPush()).toBeNull();
  });

  it("returns the FCM token when allowed and configured", async () => {
    n.granted = true;
    n.token.mockResolvedValue({ type: "android", data: "fcm-token-0123456789abcdef" });
    expect(await registerPush()).toEqual({ token: "fcm-token-0123456789abcdef", platform: "android" });
  });
});

it("presents an Android data push once and ignores the local copy and system notifications", async () => {
  await ensurePushSetup();
  await ensurePushSetup();
  expect(n.received).toHaveLength(1);
  const receive = n.received[0]!;
  const content = {
    title: "Duck Bot",
    body: "Needs your approval.",
    data: { url: "/desk", approvalId: "a" },
    categoryIdentifier: "approval",
  };
  const request = { identifier: "m1", content, trigger: { type: "push", remoteMessage: { notification: null } } };
  receive({ request });
  receive({ request });
  receive({ request: { ...request, identifier: "local", trigger: { channelId: "needs_you" } } });
  receive({
    request: { ...request, identifier: "system", trigger: { type: "push", remoteMessage: { notification: {} } } },
  });
  expect(n.schedule).toHaveBeenCalledExactlyOnceWith({
    identifier: "m1",
    content,
    trigger: { channelId: "needs_you" },
  });
});

it("uses only the signed-in User's local Bot name for foreground Approval alerts (#360)", async () => {
  await ensurePushSetup();
  const { setPushBots } = await import("./push");
  const receive = n.received[0]!;
  const alert = (identifier: string) =>
    receive({
      request: {
        identifier,
        trigger: { type: "push", remoteMessage: {} },
        content: { title: "Duck Bot", body: "Needs your approval.", data: { kind: "approval-needed", bot: "bot_1" } },
      },
    });
  setPushBots([{ id: "bot_1", name: "Research Bot" }]);
  alert("known");
  expect(n.schedule).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: expect.objectContaining({ title: "Research Bot" }),
    }),
  );
  setPushBots([]);
  alert("signed-out");
  expect(n.schedule).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: expect.objectContaining({ title: "Duck Bot" }),
    }),
  );
});

it("ignores a tap that predates the selected server", () => {
  const got = vi.fn();
  n.last = response("approve", { bot: "a", approvalId: "old" });
  n.last.notification.date = 50;
  const stop = onPushAction(got, 100);
  expect(got).not.toHaveBeenCalled();
  stop();
});
