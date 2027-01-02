import { act } from "@testing-library/react";
import { vi } from "vite-plus/test";

/** A microphone and a `MediaRecorder` for tests. Each call of `speak` is one part of the recording. */
export function fakeMicrophone() {
  const recorders: FakeRecorder[] = [];
  const tracks: { stop: ReturnType<typeof vi.fn> }[] = [];
  class FakeRecorder {
    static isTypeSupported = (type: string) => type.startsWith("audio/webm");
    state = "inactive";
    mimeType = "audio/webm;codecs=opus";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      recorders.push(this);
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      queueMicrotask(() => this.onstop?.());
    }
  }
  const getUserMedia = vi.fn(async () => {
    const track = { stop: vi.fn() };
    tracks.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  return {
    FakeRecorder,
    getUserMedia,
    /** The microphones that are still open. */
    open: () => tracks.filter((t) => t.stop.mock.calls.length === 0).length,
    speak: (text = "voice", size?: number) => {
      const data = new Blob([text]);
      if (size) Object.defineProperty(data, "size", { value: size });
      // `act` waits for a promise that its function returns.
      act(() => {
        recorders.at(-1)!.ondataavailable?.({ data });
      });
    },
    /** The browser ends the recording, without `act`. */
    endNow: () => recorders.at(-1)!.onstop?.(),
    unplug: () => act(async () => recorders.at(-1)!.stop()),
    remove: () => Reflect.deleteProperty(navigator, "mediaDevices"),
  };
}
