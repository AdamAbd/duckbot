import { expect, it, vi } from "vite-plus/test";

const phone = vi.hoisted(() => ({
  call: false,
  check: vi.fn(async () => ({ granted: false })),
  move: vi.fn(),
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
    getRecordingPermissionsAsync: phone.check,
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
vi.mock("expo-file-system/legacy", () => ({
  deleteAsync: phone.remove,
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: vi.fn(),
  moveAsync: phone.move,
}));
import { voiceDrafts } from "./voice-drafts";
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

it("moves a confirmed take into the private cache before removing the temporary file", async () => {
  phone.permission.mockResolvedValueOnce({ granted: true });
  vi.stubGlobal("fetch", async () => new Response("audio"));
  phone.remove.mockClear();
  try {
    const take = await recordAndroid(vi.fn(), 1000);
    const clip = await take.stop((audio) => voiceDrafts.writeRecording("a", "chat", audio, () => true));
    expect(phone.move).toHaveBeenCalledWith({ from: "file:///test.m4a", to: "file:///cache/voice-a/draft-chat.m4a" });
    expect(phone.move).toHaveBeenCalledBefore(phone.remove);
    expect(clip?.type).toBe("audio/mp4");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses an existing grant without requesting permission again", async () => {
  phone.permission.mockClear();
  phone.check.mockResolvedValueOnce({ granted: true });
  vi.stubGlobal("fetch", async () => new Response("audio"));
  try {
    const take = await recordAndroid(vi.fn(), 1000);
    await take.stop();
    expect(phone.permission).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
