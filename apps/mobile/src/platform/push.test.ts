import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Response = {
  actionIdentifier: string;
  notification: { request: { identifier: string; content: { data: unknown } } };
};
const n = vi.hoisted(() => ({
  listener: null as ((r: Response) => void) | null,
  last: null as Response | null,
  granted: false,
  token: vi.fn(),
  dismissed: [] as string[],
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => null),
  setNotificationCategoryAsync: vi.fn(async () => null),
  getPermissionsAsync: vi.fn(async () => ({ granted: n.granted, canAskAgain: true })),
  getDevicePushTokenAsync: n.token,
  getLastNotificationResponseAsync: vi.fn(async () => n.last),
  addNotificationResponseReceivedListener: vi.fn((l: (r: Response) => void) => {
    n.listener = l;
    return { remove: () => (n.listener = null) };
  }),
  dismissNotificationAsync: vi.fn(async (id: string) => void n.dismissed.push(id)),
}));

const { onPushAction, registerPush } = await import("./push");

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
    n.last = response("approve", { bot: "b", approvalId: "a" }, "cold");
    const handler = vi.fn();
    onPushAction(handler);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
    n.listener!(n.last);
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("registerPush", () => {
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
