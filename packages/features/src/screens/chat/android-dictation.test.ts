import { expect, it, vi } from "vite-plus/test";
import { Dictation } from "./dictation";

it("keeps interrupted Android audio and retries the same recording only on request", async () => {
  const audio = new Blob(["clip"], { type: "audio/mp4" });
  let interrupt = () => {};
  const stop = vi.fn(async () => audio);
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
