import { expect, it, vi } from "vite-plus/test";

const phone = vi.hoisted(() => ({
  call: false,
  permission: vi.fn(async () => ({ granted: false })),
  listeners: new Map<string, (s: string) => void>(),
  record: vi.fn(),
  stop: vi.fn(async () => {}),
  release: vi.fn(),
  remove: vi.fn(async () => {}),
}));
vi.mock("./android-input", () => ({ androidInput: { inCall: () => phone.call } }));
vi.mock("expo-audio", () => ({
  AudioModule: {
    requestRecordingPermissionsAsync: phone.permission,
    AudioRecorder: class {
      uri = "file:///test.m4a";
      record = phone.record;
      getStatus = () => ({ isRecording: true });
      stop = phone.stop;
      release = phone.release;
      async prepareToRecordAsync() {}
      addListener() {
        return { remove: vi.fn() };
      }
    },
  },
  RecordingPresets: { HIGH_QUALITY: { android: {} } },
  setAudioModeAsync: async () => {},
}));
vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: (name: string, callback: (s: string) => void) => {
      phone.listeners.set(name, callback);
      return { remove: () => phone.listeners.delete(name) };
    },
  },
}));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: phone.remove }));
import { recordAndroid } from "./microphone";

it("asks on the first press and does not start after a refusal", async () => {
  expect(phone.permission).not.toHaveBeenCalled();
  await expect(recordAndroid(vi.fn(), 1000)).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(phone.record).not.toHaveBeenCalled();
});
it("stops once on loss of focus and removes the temporary file", async () => {
  phone.permission.mockResolvedValueOnce({ granted: true });
  vi.stubGlobal("fetch", async () => new Response("audio"));
  try {
    const end = vi.fn();
    const take = await recordAndroid(end, 1000);
    phone.listeners.get("change")?.("background");
    expect(end).toHaveBeenCalledWith("microphone");
    const [clip] = await Promise.all([take.stop(), take.stop()]);
    expect(clip?.type).toBe("audio/mp4");
    expect(phone.stop).toHaveBeenCalledOnce();
    expect(phone.remove).toHaveBeenCalledOnce();
    expect(phone.listeners.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the take when a call starts without a change of app focus", async () => {
  phone.permission.mockResolvedValueOnce({ granted: true });
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => new Response("audio"));
  try {
    const end = vi.fn();
    const take = await recordAndroid(end, 1000);
    phone.call = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(end).toHaveBeenCalledExactlyOnceWith("microphone");
    expect((await take.stop())?.size).toBe(5);
  } finally {
    phone.call = false;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
