// @vitest-environment jsdom
import { ApiClientProvider, ApiError, PlatformProvider, createBrowserPlatform, type Platform } from "@duckbot/data";
import { MAX_AUDIO_BYTES, type ModelSlots } from "@duckbot/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider } from "../../navigation";
import { SurfaceComposer } from "../bots/surface-composer";
import { fakeClient, fakeStorage, Signed, stubDom, USER } from "../settings/test-utils";
import { fakeMicrophone } from "./fake-microphone";

/** jsdom has no IndexedDB. The web e2e test uses the real one. */
const saved = vi.hoisted(() => new Map<string, Blob>());
vi.mock("../../app/recordings", () => ({
  readRecording: async (user: string, name: string) => saved.get(`${user}/${name}`) ?? null,
  writeRecording: async (user: string, name: string, audio: Blob, permitted: () => boolean) => {
    if (permitted()) saved.set(`${user}/${name}`, audio);
  },
  deleteRecordings: async (user: string, name?: string) => {
    for (const key of saved.keys())
      if (key === `${user}/${name}` || (!name && key.startsWith(`${user}/`))) saved.delete(key);
  },
}));

const model = (vendor: string, id: string) => ({ model: { vendor, model: id } });
const MAIN = { ...model("openai", "gpt-5.5"), effort: "medium" };
const WHISPER = model("openai", "whisper-1");
const slots = (transcription: object | null) =>
  ({ main: MAIN, background: null, backup: null, advanced: { transcription } }) as unknown as ModelSlots;

let mic: ReturnType<typeof fakeMicrophone>;
let storage = fakeStorage();
beforeAll(stubDom);
beforeEach(() => {
  saved.clear();
  storage = fakeStorage();
  mic = fakeMicrophone();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () => [] as never;
});
afterEach(() => {
  cleanup();
  mic.remove();
  vi.unstubAllGlobals();
});

interface Options {
  global?: object | null;
  bots?: Record<string, { brain?: object; paused?: boolean }>;
  platform?: Partial<Platform>;
}

function open({ global = WHISPER, bots = { cos: {} }, platform = {} }: Options = {}) {
  const answers: {
    bot: string;
    audio: Blob;
    signal: AbortSignal;
    give: (text: string) => Promise<void>;
    fail: (e: Error) => Promise<void>;
  }[] = [];
  const transcribe = vi.fn(
    (bot: string, audio: Blob, signal: AbortSignal) =>
      new Promise<{ text: string }>((resolve, reject) => {
        answers.push({
          bot,
          audio,
          signal,
          give: (text) => act(async () => resolve({ text })),
          fail: (error) => act(async () => reject(error)),
        });
      }),
  );
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [] }),
    getModelSlots: async () => slots(global),
    getBotSettings: async (bot: string) => ({ brain: {}, paused: false, ...bots[bot] }),
    transcribe,
  } as never);
  const deliver = vi.fn(async () => {});
  const navigate = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (place: string) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={{ ...createBrowserPlatform(), ...platform }}>
          <NavigationProvider value={{ pathname: "/groups/one", search: {}, hash: "", navigate, back: () => {} }}>
            <FeaturesRoot config={{ storage }}>
              <Signed>
                <SurfaceComposer
                  key={place}
                  place={`group:${place}`}
                  draftKey={`group.${place}`}
                  placeholder="Message"
                  voiceBots={Object.keys(bots)}
                  deliver={deliver}
                />
              </Signed>
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
  const view = render(page("one"));
  return {
    answers,
    transcribe,
    deliver,
    navigate,
    goTo: (place: string) => view.rerender(page(place)),
    leave: view.unmount,
  };
}

const button = (name: string) => screen.findByRole("button", { name });
const press = async (name: string) => {
  const found = await button(name);
  await act(async () => void fireEvent.click(found));
};
const composerText = async () => (await screen.findByRole("textbox")).textContent;
/** Speaks one message and selects ✓. */
async function dictate() {
  await press("Dictate");
  await button("Write my words");
  mic.speak();
  await press("Write my words");
}

it("writes the words into the Composer after the text, and never sends them", async () => {
  storage.set(`duckbot.draft.user.${USER.id}.group.one`, "Hello.");
  const { answers, deliver } = open();
  await dictate();
  expect(screen.getByText("Writing your words…")).toBeTruthy();
  expect(screen.getByText("OpenAI gets your recording. Duck Bot does not store it.")).toBeTruthy();
  expect(mic.open()).toBe(0);
  expect(answers[0]!.audio.type).toBe("audio/webm");
  await answers[0]!.give("Move the\nmeeting");
  expect(await composerText()).toBe("Hello. Move the meeting");
  expect(deliver).not.toHaveBeenCalled();
  expect(saved.size).toBe(0);
  await button("Send");
});

it.each<[string, Options]>([
  ["no Transcription Model", { global: null }],
  ["`None` for the Bot", { bots: { cos: { brain: { advanced: { transcription: null } } } } }],
  ["a paused Bot", { bots: { cos: { paused: true } } }],
])("hides the microphone with %s", async (_name, options) => {
  open(options);
  await screen.findByRole("textbox");
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull();
});

it("hides the microphone when the browser cannot record", async () => {
  vi.stubGlobal("MediaRecorder", undefined);
  open();
  await screen.findByRole("textbox");
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull();
});

it("uses the first Bot of a Group that has a Transcription Model and is not paused", async () => {
  const own = { brain: { advanced: { transcription: WHISPER } } };
  const { answers } = open({ global: null, bots: { lead: {}, asleep: { ...own, paused: true }, writer: own } });
  await dictate();
  expect(answers.map((a) => a.bot)).toEqual(["writer"]);
});

it("keeps a failed recording, and sends it again only after `Try again`", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.fail(new TypeError("Network request failed"));
  expect(await screen.findByText("Can’t write your words. The recording is kept on this device.")).toBeTruthy();
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(answers).toHaveLength(1);
  expect(saved.size).toBe(1);
  await press("Try again");
  expect(answers[1]!.audio).toBe(answers[0]!.audio);
  await answers[1]!.give("Second try");
  expect(await composerText()).toBe("Second try");
  expect(saved.size).toBe(0);
});

it("uses the short retry text when the Transcription Model does not answer", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.fail(new ApiError(409, "conflict", "The Transcription Model did not answer."));
  expect(await screen.findByText("Can’t write your words. The recording is kept on this device.")).toBeTruthy();
});

it("tells why the Bot cannot write", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.fail(new ApiError(409, "conflict", "This Bot is paused. Resume it in the Bot Panel."));
  expect(await screen.findByText(/^This Bot is paused\..*kept on this device\.$/)).toBeTruthy();
});

it("offers another Model when the vendor stopped this one, and keeps the recording (#271)", async () => {
  const { answers, navigate } = open();
  await dictate();
  const message = "OpenAI stopped whisper-1 on 26 February 2027. Choose a different model.";
  await answers[0]!.fail(new ApiError(409, "conflict", message, { reason: "model_stopped" }));
  expect(await screen.findByText(`${message} The recording is kept on this device.`)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  await press("Choose Model");
  expect(navigate.mock.lastCall![0]).toMatchObject({ search: { settings: "models", slot: "transcription" } });
  expect(saved.size).toBe(1);
});

it("shows a kept recording after a reload, and `×` removes it", async () => {
  const first = open();
  await dictate();
  first.leave();
  expect(first.answers[0]!.signal.aborted).toBe(true);
  const second = open();
  await button("Try again");
  expect(second.answers).toHaveLength(0);
  await press("Close");
  expect(await composerText()).toBe("");
  expect(saved.size).toBe(0);
});

it("closes the microphone and puts no words in another conversation", async () => {
  const { answers, goTo } = open();
  await press("Dictate");
  await button("Write my words");
  goTo("two");
  expect(mic.open()).toBe(0);
  await dictate();
  goTo("three");
  await answers[0]!.give("For two");
  expect(await composerText()).toBe("");
  goTo("two");
  await button("Try again");
});

it("closes a microphone that starts after the User left or cancelled", async () => {
  let allow: () => void = () => {};
  const { getUserMedia } = mic;
  const start = getUserMedia.getMockImplementation()!;
  getUserMedia.mockImplementation(async () => {
    await new Promise<void>((done) => (allow = done));
    return start();
  });
  open();
  await press("Dictate");
  await press("Cancel");
  await act(async () => allow());
  await waitFor(() => expect(mic.open()).toBe(0));
  expect(await composerText()).toBe("");
});

it("opens one microphone when the User presses two times", async () => {
  open();
  const mike = await button("Dictate");
  await act(async () => {
    fireEvent.click(mike);
    fireEvent.click(mike);
  });
  expect(mic.getUserMedia).toHaveBeenCalledOnce();
});

it("sign-out closes the microphone and removes the kept recordings", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.fail(new Error("offline"));
  expect(saved.size).toBe(1);
  await press("Close");
  await dictate();
  act(() => deleteUserText(storage, USER.id));
  await answers[1]!.give("Late words");
  expect(saved.size).toBe(0);
  expect(mic.open()).toBe(0);
  expect(screen.queryByText(/Late words/)).toBeNull();
});

it("stops at 25 MB before the upload, and the User decides about the recording", async () => {
  const { answers } = open();
  await press("Dictate");
  await button("Write my words");
  mic.speak("first");
  mic.speak("more", MAX_AUDIO_BYTES);
  expect(await screen.findByText("The recording stopped: the limit is 25 MB.")).toBeTruthy();
  expect(mic.open()).toBe(0);
  expect(answers).toHaveLength(0);
  await press("Write words");
  expect(answers[0]!.audio.size).toBe("first".length);
});

it("does not get stuck when `✓` comes while the recording ends by itself", async () => {
  const { answers } = open();
  await press("Dictate");
  const done = await button("Write my words");
  mic.speak();
  await act(async () => {
    mic.endNow();
    fireEvent.click(done);
  });
  await press("Write words");
  expect(answers).toHaveLength(1);
});

it("keeps the recording when the User leaves just after `✓`, but not after `×`", async () => {
  const { goTo } = open();
  await press("Dictate");
  const done = await button("Write my words");
  mic.speak();
  act(() => void fireEvent.click(done));
  goTo("two");
  await waitFor(() => expect(saved.size).toBe(1));
  goTo("one");
  await press("Close");
  await press("Dictate");
  const again = await button("Write my words");
  mic.speak();
  act(() => void fireEvent.click(again));
  await press("Cancel");
  await act(() => new Promise((ready) => setTimeout(ready, 50)));
  expect(saved.size).toBe(0);
});

it("lets the User type and send while a recording waits for `Try again`", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.fail(new Error("offline"));
  await button("Try again");
  expect(screen.getByRole("textbox")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull();
});

it("keeps the recording when the microphone goes away", async () => {
  const { answers } = open();
  await press("Dictate");
  await button("Write my words");
  mic.speak();
  await mic.unplug();
  expect(await screen.findByText("The microphone stopped. The recording is kept.")).toBeTruthy();
  expect(answers).toHaveLength(0);
});

it("tells the User when the recording has no words", async () => {
  const { answers } = open();
  await dictate();
  await answers[0]!.give("  ");
  expect(await screen.findByText("No words in this recording. Speak again.")).toBeTruthy();
  expect(saved.size).toBe(0);
});

it("opens the system settings from the line about a blocked microphone", async () => {
  mic.getUserMedia.mockRejectedValue(new DOMException("no", "NotAllowedError"));
  const openMicrophoneSettings = vi.fn(async () => {});
  open({ platform: { openMicrophoneSettings } });
  await press("Dictate");
  expect(await screen.findByText("Duck Bot can’t use the microphone")).toBeTruthy();
  await press("Open settings");
  expect(openMicrophoneSettings).toHaveBeenCalledOnce();
});

it("tells where the browser settings are when a page cannot open them", async () => {
  mic.getUserMedia.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
  open();
  await press("Dictate");
  expect(await screen.findByText(/Allow it for this page in the browser settings\.$/)).toBeTruthy();
  await press("Try again");
  await button("Write my words");
});

it.each([
  [
    "no microphone",
    () => mic.getUserMedia.mockRejectedValue({ name: "OverconstrainedError" }),
    /can’t find a microphone/,
  ],
  [
    "a WebView that cannot record",
    () => {
      mic.FakeRecorder.prototype.start = () => {
        throw new DOMException("no", "NotSupportedError");
      };
    },
    /can’t record on this device/,
  ],
])("shows one line with %s", async (_name, arrange, text) => {
  arrange();
  open();
  await press("Dictate");
  expect(await screen.findByText(text)).toBeTruthy();
  expect(mic.open()).toBe(0);
});
