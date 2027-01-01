import { beforeEach, expect, it, vi } from "vite-plus/test";
import { createPhonePush, phonePushRefresh } from "./phone-push";

const state = vi.hoisted(() => ({
  stored: null as string | null,
  /** The last state of the switch. */
  on: null as string | null,
  permission: "undetermined",
  request: vi.fn(),
  registration: vi.fn(),
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { version: "1" } } }));
vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async () => {
    state.stored = null;
  },
  getItemAsync: async (key: string) => (key === "duckbot.phonePush" ? state.stored : state.on),
  setItemAsync: async (key: string, value: string) => {
    if (key === "duckbot.phonePush") state.stored = value;
    else state.on = value;
  },
}));
vi.mock("expo-notifications", () => ({ requestPermissionsAsync: state.request }));
vi.mock("./push", () => ({
  ensurePushSetup: async () => {},
  pushPermission: async () => state.permission,
  registerPush: state.registration,
}));
const api = { registerDevice: vi.fn(), removeDevice: vi.fn(), reportNotificationDevice: vi.fn() };
/** The switch on the server. Null: the server does not know this phone. */
let server: boolean | null;
beforeEach(() => {
  vi.resetAllMocks();
  state.stored = null;
  state.on = null;
  state.permission = "undetermined";
  server = null;
  api.registerDevice.mockImplementation(async ({ enabled, changed }: { enabled: boolean; changed?: boolean }) => {
    server = changed ? enabled : (server ?? enabled);
    return { ok: true, enabled: server };
  });
  api.removeDevice.mockImplementation(async () => {
    const enabled = server ?? undefined;
    server = null;
    return { ok: true, enabled };
  });
  api.reportNotificationDevice.mockImplementation(async ({ state: now, changed }) => {
    if (changed) server = now === "on";
    return { state: now };
  });
});
it("asks only on enable and keeps an opt-out across sign-ins", async () => {
  const push = createPhonePush();
  expect(await push(api, "sync")).toBe("off");
  expect(state.request).not.toHaveBeenCalled();
  state.request.mockImplementation(() => {
    state.permission = "granted";
  });
  state.registration.mockResolvedValue({ platform: "android", token: "test-device-token" });
  expect(await push(api, "enable")).toBe("on");
  const phone = { platform: "android", token: "test-device-token", appVersion: "1" };
  expect(api.registerDevice).toHaveBeenCalledWith({ ...phone, enabled: true, changed: true });
  expect(await push(api, "disable")).toBe("off");
  // The server keeps the token, so another device can turn this phone on again.
  expect(api.removeDevice).not.toHaveBeenCalled();
  expect(await createPhonePush()(api, "sync")).toBe("off");
  server = true;
  expect(await createPhonePush()(api, "sync")).toBe("on");
  // Another device turns it off, then the User signs out and in. The phone did not ask between them.
  server = false;
  await push(api, "sign-out");
  expect(server).toBeNull();
  expect(await createPhonePush()(api, "sync")).toBe("off");
  expect(server).toBe(false);
});
it("keeps unconfigured and blocked devices off", async () => {
  const push = createPhonePush();
  state.permission = "denied";
  expect(await push(api, "enable")).toBe("denied");
  expect(api.reportNotificationDevice).toHaveBeenLastCalledWith({ surface: "mobile", state: "blocked", enabled: true });
  api.reportNotificationDevice.mockRejectedValueOnce(new Error("offline"));
  expect(await push(api, "sync")).toBe("denied");
  state.permission = "granted";
  state.registration.mockResolvedValue(null);
  expect(await push(api, "enable")).toBe("unsupported");
  expect(api.registerDevice).not.toHaveBeenCalled();
});
it("can retry after a registration failure", async () => {
  const push = createPhonePush();
  state.permission = "granted";
  state.registration.mockResolvedValue({ platform: "android", token: "test-device-token" });
  api.registerDevice.mockRejectedValueOnce(new Error("offline"));
  await expect(push(api, "enable")).rejects.toThrow("offline");
  expect(state.stored).toBeNull();
  expect(await push(api, "enable")).toBe("on");
});
it("unregisters before sign-out and preserves the device preference", async () => {
  const push = createPhonePush();
  state.stored = "test-device-token";
  server = true;
  await push(api, "sign-out");
  expect(api.removeDevice).toHaveBeenCalledWith("test-device-token");
  expect(state.stored).toBeNull();
  state.stored = "off";
  await push(api, "sign-out");
  expect(state.stored).toBe("off");
  expect(api.removeDevice).toHaveBeenCalledTimes(1);
});
it("moves the opt-out of an earlier version to the server", async () => {
  state.stored = "off";
  state.permission = "granted";
  state.registration.mockResolvedValue({ platform: "android", token: "test-device-token" });
  expect(await createPhonePush()(api, "sync")).toBe("off");
  expect(server).toBe(false);
  server = true;
  expect(await createPhonePush()(api, "sync")).toBe("on");
});
it("says that a phone with a token is blocked when Android can ask again", async () => {
  state.stored = "test-device-token";
  expect(await createPhonePush()(api, "sync")).toBe("off");
  expect(api.reportNotificationDevice).toHaveBeenCalledWith({ surface: "mobile", state: "blocked", enabled: true });
});

it("skips a quick return with the same permission but reports a changed permission", async () => {
  const sync = vi.fn(async () => {});
  const refresh = phonePushRefresh(sync);
  await refresh();
  await refresh();
  expect(sync).toHaveBeenCalledOnce();
  state.permission = "denied";
  await refresh();
  expect(sync).toHaveBeenCalledTimes(2);
});
