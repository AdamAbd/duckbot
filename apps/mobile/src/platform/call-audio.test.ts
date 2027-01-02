import { beforeEach, expect, it, vi } from "vite-plus/test";

const audio = vi.hoisted(() => ({
  start: vi.fn(() => true),
  stop: vi.fn(),
  addListener: vi.fn(() => ({ remove: vi.fn() })),
}));
const permission = vi.hoisted(() => vi.fn(async () => ({ granted: true })));
const microphone = vi.hoisted(() => vi.fn(async () => ({})));
const app = vi.hoisted(() => ({ currentState: "active", addEventListener: vi.fn(() => ({ remove: vi.fn() })) }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => audio }));
vi.mock("expo-audio", () => ({ AudioModule: { requestRecordingPermissionsAsync: permission } }));
vi.mock("react-native", () => ({ AppState: app }));
vi.mock("react-native-webrtc", () => ({ RTCPeerConnection: class {}, mediaDevices: { getUserMedia: microphone } }));
const { prepareLiveCall } = await import("./call-audio");

beforeEach(() => {
  vi.clearAllMocks();
  app.currentState = "active";
});

it("does not take focus or open a stream after a refusal", async () => {
  permission.mockResolvedValueOnce({ granted: false });
  await expect(prepareLiveCall(vi.fn())).rejects.toThrow("Microphone access required");
  expect(audio.start).not.toHaveBeenCalled();
  expect(microphone).not.toHaveBeenCalled();
});

it("does not open the microphone if the app leaves during the permission request", async () => {
  const call = prepareLiveCall(vi.fn());
  app.currentState = "background";
  await expect(call).rejects.toThrow("Call unavailable");
  expect(audio.start).not.toHaveBeenCalled();
});

it("uses one communication route across peers and releases all listeners", async () => {
  const interrupt = vi.fn();
  const session = await prepareLiveCall(interrupt);
  expect(session.createPeer()).not.toBe(session.createPeer());
  await session.microphone();
  expect(microphone).toHaveBeenCalledExactlyOnceWith({ audio: true, video: false });
  expect(audio.start).toHaveBeenCalledOnce();
  expect(audio.addListener).toHaveBeenCalledWith("interrupted", interrupt);
  session.release();
  expect(audio.stop).toHaveBeenCalledOnce();
  expect(audio.addListener.mock.results[0]?.value.remove).toHaveBeenCalledOnce();
  expect(app.addEventListener.mock.results[0]?.value.remove).toHaveBeenCalledOnce();
});
