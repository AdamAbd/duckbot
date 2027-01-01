import { expect, it, vi } from "vite-plus/test";
import { Dictation } from "./dictation";

it("keeps interrupted Android audio and retries the same recording only on request", async () => {
  const audio = new Blob(["clip"], { type: "audio/mp4" });
  let interrupt = () => {};
  const stop = vi.fn(async (keep?: (clip: Blob) => Promise<void>) => {
    await keep?.(audio);
    return audio;
  });
  const write = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("Move the meeting");
  const save = vi.fn(async () => {});
  const d = new Dictation({
    write,
    load: async () => null,
    save,
    microphone: async (end) => {
      interrupt = () => end("microphone");
      return { stop, level: () => 0 };
    },
  });
  d.enter();
  await d.start();
  expect(d.get().step).toBe("recording");
  interrupt();
  await vi.waitFor(() => expect(d.get().step).toBe("stopped"));
  expect(save).toHaveBeenCalledWith(audio);
  expect(write).not.toHaveBeenCalled();
  await d.retry();
  expect(d.get().step).toBe("failed");
  await d.retry();
  expect(write.mock.calls.map(([a]) => a)).toEqual([audio, audio]);
  expect(d.get()).toEqual({ step: "written", text: "Move the meeting" });
  expect(stop).toHaveBeenCalledOnce();
});

it("discards a take that starts after cancellation without saving or uploading it", async () => {
  const stop = vi.fn(async () => new Blob(["audio"]));
  const save = vi.fn(async () => {});
  const write = vi.fn();
  let ready!: () => void;
  const pending = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const d = new Dictation({
    microphone: async () => {
      await pending;
      return { stop, level: () => 0 };
    },
    load: async () => null,
    write,
    save,
  });
  const starting = d.start();
  await vi.waitFor(() => expect(d.get()).toEqual({ step: "starting" }));
  d.discard();
  ready();
  await starting;
  expect(stop).toHaveBeenCalledWith();
  expect(save.mock.calls).toEqual([[null]]);
  expect(write).not.toHaveBeenCalled();
  expect(d.get()).toEqual({ step: "idle" });
});
