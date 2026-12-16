import { beforeEach, expect, it, vi } from "vite-plus/test";
import { createPhonePush } from "./phone-push";

const state = vi.hoisted(() => ({
  stored: null as string | null,
  permission: "undetermined",
  request: vi.fn(),
  registration: vi.fn(),
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { version: "1" } } }));
vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async () => {
    state.stored = null;
  },
  getItemAsync: async () => state.stored,
  setItemAsync: async (_key: string, value: string) => {
    state.stored = value;
  },
}));
vi.mock("expo-notifications", () => ({ requestPermissionsAsync: state.request }));
vi.mock("./push", () => ({
  ensurePushSetup: async () => {},
  pushPermission: async () => state.permission,
  registerPush: state.registration,
}));
const api = { registerDevice: vi.fn(), removeDevice: vi.fn() };
beforeEach(() => {
  vi.resetAllMocks();
  state.stored = null;
  state.permission = "undetermined";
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
  expect(api.registerDevice).toHaveBeenCalledWith({ platform: "android", token: "test-device-token", appVersion: "1" });
  expect(await push(api, "disable")).toBe("off");
  expect(api.removeDevice).toHaveBeenCalledWith("test-device-token");
  expect(await createPhonePush()(api, "sync")).toBe("off");
  expect(api.registerDevice).toHaveBeenCalledTimes(1);
});
it("keeps unconfigured and blocked devices off", async () => {
  const push = createPhonePush();
  state.permission = "denied";
  expect(await push(api, "enable")).toBe("denied");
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
  await push(api, "sign-out");
  expect(api.removeDevice).toHaveBeenCalledWith("test-device-token");
  expect(state.stored).toBeNull();
  state.stored = "off";
  await push(api, "sign-out");
  expect(state.stored).toBe("off");
  expect(api.removeDevice).toHaveBeenCalledTimes(1);
});
