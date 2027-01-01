// @vitest-environment jsdom
import { ApiClientProvider, ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { ModelSlots } from "@duckbot/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider, resolveHref, type Navigation } from "../../navigation";
import { SurfaceComposer } from "../bots/surface-composer";
import { fakeClient, fakeStorage, Signed, stubDom, USER } from "../settings/test-utils";
import { fakeMicrophone } from "./fake-microphone";
import { useReadAloud } from "./use-read-aloud";

/** An audio element of a browser that plays only the element that a press loaded. */
class FakeAudio extends EventTarget {
  static last: FakeAudio;
  static blocks = false;
  src = "";
  paused = true;
  ended = false;
  currentTime = 0;
  duration = NaN;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  error = null;
  loadedByPress = false;
  constructor() {
    super();
    FakeAudio.last = this;
  }
  load() {
    if (!this.src) this.loadedByPress = true;
    this.playbackRate = this.defaultPlaybackRate;
  }
  removeAttribute() {
    this.src = "";
  }
  play = vi.fn(async () => {
    if (!this.loadedByPress || FakeAudio.blocks) throw new DOMException("no press", "NotAllowedError");
    this.paused = false;
    this.duration = 21;
    this.dispatchEvent(new Event("play"));
  });
  pause = vi.fn(() => {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  });
  finish() {
    this.paused = true;
    this.ended = true;
    this.dispatchEvent(new Event("pause"));
    this.dispatchEvent(new Event("ended"));
  }
}

const urls = new Set<string>();
let made = 0;
let storage = fakeStorage();
let mic: ReturnType<typeof fakeMicrophone>;
beforeAll(stubDom);
beforeEach(() => {
  urls.clear();
  made = 0;
  storage = fakeStorage();
  mic = fakeMicrophone();
  FakeAudio.blocks = false;
  vi.stubGlobal("Audio", FakeAudio);
  URL.createObjectURL = () => {
    const url = `blob:${(made += 1)}`;
    urls.add(url);
    return url;
  };
  URL.revokeObjectURL = (url) => void urls.delete(url);
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () => [] as never;
});
afterEach(() => {
  cleanup();
  mic.remove();
  vi.unstubAllGlobals();
});

const speech = (vendor: string, model: string, voice?: string) => ({ model: { vendor, model }, voice });
const TTS = speech("openai", "gpt-4o-mini-tts", "coral");
const WHISPER = { model: { vendor: "openai", model: "whisper-1" } };

interface Options {
  platform?: ReturnType<typeof createBrowserPlatform>;
  global?: object | null;
  bots?: Record<string, { brain?: object; paused?: boolean }>;
}
type Page = { where: string; ids: string[] };

function Conversation({ where, ids, bots }: Page & { bots: string[] }) {
  const readAloud = useReadAloud(where, "group:one", bots, ids);
  return (
    <>
      {ids.flatMap((id) =>
        bots.map((bot) => {
          const read = readAloud(bot, id);
          return read ? (
            <button key={bot + id} onClick={read}>
              Read {id} of {bot}
            </button>
          ) : null;
        }),
      )}
      <SurfaceComposer
        place="group:one"
        draftKey={where}
        placeholder="Message"
        voiceBots={bots}
        deliver={async () => {}}
      />
    </>
  );
}

function open({ platform = createBrowserPlatform(), global = TTS, bots = { cos: {} } }: Options = {}) {
  const calls: {
    place: string;
    id: string;
    signal: AbortSignal;
    give: (cut?: boolean) => Promise<void>;
    fail: (error?: Error) => Promise<void>;
  }[] = [];
  const readAloud = vi.fn(
    (place: string, id: string, signal: AbortSignal) =>
      new Promise<{ audio: Blob; cut: boolean }>((resolve, reject) => {
        calls.push({
          place,
          id,
          signal,
          give: (cut = false) => act(async () => resolve({ audio: new Blob(["mp3"]), cut })),
          fail: (error = new ApiError(409, "conflict", "No")) => act(async () => reject(error)),
        });
      }),
  );
  const slots = { main: null, background: null, backup: null, advanced: { speech: global, transcription: WHISPER } };
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [] }),
    getModelSlots: async () => slots as unknown as ModelSlots,
    getBotSettings: async (bot: string) => ({ brain: {}, paused: false, ...bots[bot] }),
    readAloud,
  } as never);
  const href = { current: "" };
  const at = { pathname: "/groups/one", search: {}, hash: "" };
  const navigation: Navigation = { ...at, navigate: (to) => void (href.current = resolveHref(at, to)), back: () => {} };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (at: Page) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={platform}>
          <FeaturesRoot config={{ storage }}>
            <NavigationProvider value={navigation}>
              <Signed>
                <Conversation key={at.where} {...at} bots={Object.keys(bots)} />
              </Signed>
            </NavigationProvider>
          </FeaturesRoot>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
  const start = { where: "group.one", ids: ["m1", "m2"] };
  const view = render(page(start));
  return { calls, href, show: (at: Partial<Page>) => view.rerender(page({ ...start, ...at })) };
}

const press = async (name: string | RegExp) => {
  const found = await screen.findByRole("button", { name });
  await act(async () => void fireEvent.click(found));
};
const player = () => screen.queryByRole("group", { name: "Read aloud" });

it("plays a reply after a slow request, tells that the voice is AI and who gets the text", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  expect(player()!.textContent).toContain("Preparing the audio · AI voice");
  expect(screen.getByText("OpenAI gets the text of this reply.")).toBeTruthy();
  expect([calls[0]!.place, calls[0]!.id]).toEqual(["group:one", "m1"]);
  await calls[0]!.give();
  expect(player()!.textContent).toContain("Reading aloud · AI voice");
  expect(player()!.textContent).toContain("0:00 / 0:21");
  await press("Pause");
  expect(player()!.textContent).toContain("Paused · AI voice");
  await press("Play");
  expect(await screen.findByRole("button", { name: "Pause" })).toBeTruthy();
  expect(calls).toHaveLength(1);
});

it("changes the speed on the device, also for the next reply", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.give();
  await press("Speed 1×");
  expect(FakeAudio.last.playbackRate).toBe(1.25);
  await press("Read m2 of cos");
  await calls[1]!.give();
  expect(FakeAudio.last.playbackRate).toBe(1.25);
  expect(calls).toHaveLength(2);
});

it("pays one time for a reply, also after Close and after the end", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await press("Close");
  expect(player()).toBeNull();
  // The call still runs, and the second press waits for it.
  await press("Read m1 of cos");
  await calls[0]!.give();
  expect(player()!.dataset.state).toBe("playing");
  await act(async () => FakeAudio.last.finish());
  expect(player()).toBeNull();
  expect(urls.size).toBe(0);
  await press("Read m1 of cos");
  expect(player()!.dataset.state).toBe("playing");
  expect(calls).toHaveLength(1);
  expect(urls.size).toBe(1);
});

it("plays one reply at a time", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await press("Read m2 of cos");
  await calls[1]!.give();
  await calls[0]!.give();
  expect(made).toBe(1);
  expect(screen.getAllByRole("group", { name: "Read aloud" })).toHaveLength(1);
});

it("waits with Play when the device refuses sound without a press", async () => {
  FakeAudio.blocks = true;
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.give();
  expect(player()!.dataset.state).toBe("paused");
  FakeAudio.blocks = false;
  await press("Play");
  expect(player()!.dataset.state).toBe("playing");
  expect(calls).toHaveLength(1);
});

it("shows one line after a failure, and only `Try again` starts a new call", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.fail();
  expect(screen.getByRole("alert").textContent).toBe("Can’t read this aloud right now.");
  expect(calls).toHaveLength(1);
  await press("Try again");
  expect(calls).toHaveLength(2);
  await calls[1]!.fail(new ApiError(400, "bad_request", "This reply has no text to read."));
  expect(screen.getByRole("alert").textContent).toBe("This reply has no text to read.");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it.each<[string, Options, string]>([
  ["Settings", {}, "/groups/one?settings=models&slot=speech"],
  [
    "the Bot Panel",
    { global: null, bots: { cos: { brain: { advanced: { speech: TTS } } } } },
    "/chat/cos?panel=profile&view=models",
  ],
])("tells that OpenAI stopped the Model, and opens the choice in %s (#268)", async (_name, options, address) => {
  const { calls, href } = open(options);
  await press("Read m1 of cos");
  const message = "OpenAI stopped its speech models. Choose an ElevenLabs model.";
  await calls[0]!.fail(new ApiError(409, "conflict", message, { reason: "model_stopped" }));
  expect(screen.getByRole("alert").textContent).toBe(message);
  // OpenAI got no text, and a second try cannot help.
  expect(screen.queryByText(/gets the text of this reply/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  await press("Choose Model");
  expect(href.current).toBe(address);
  expect(calls).toHaveLength(1);
});

it("tells when only the first part of a long reply has audio", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.give(true);
  expect(screen.getByText(/so only the first part has audio\./)).toBeTruthy();
});

it.each<[string, Partial<Page>]>([
  ["its message goes away", { ids: ["m2"] }],
  ["the User opens another conversation", { where: "group.two" }],
])("stops when %s", async (_name, next) => {
  const { calls, show } = open();
  await press("Read m1 of cos");
  await calls[0]!.give();
  await act(async () => show(next));
  expect(FakeAudio.last.paused).toBe(true);
  expect(urls.size).toBe(0);
  expect(player()).toBeNull();
});

it("plays a reply that just ended, before the list of messages has it", async () => {
  const { calls, show } = open();
  await press("Read m2 of cos");
  await act(async () => show({ ids: ["m1", "m2", "m3"] }));
  await press("Read m3 of cos");
  await calls[1]!.give();
  expect(player()!.dataset.state).toBe("playing");
  await act(async () => show({ ids: ["m1", "m2"] }));
  expect(player()).toBeNull();
});

it("stops on sign-out, and forgets the audio", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.give();
  await press("Read m2 of cos");
  await act(async () => deleteUserText(storage, USER.id));
  expect(calls[1]!.signal.aborted).toBe(true);
  expect(player()).toBeNull();
  expect(FakeAudio.last.paused).toBe(true);
  expect(urls.size).toBe(0);
});

it("pauses while the microphone records, and both show above the Composer", async () => {
  const { calls } = open();
  await press("Read m1 of cos");
  await calls[0]!.give();
  await press("Dictate");
  await screen.findByRole("button", { name: "Write my words" });
  expect(FakeAudio.last.paused).toBe(true);
  expect((screen.getByRole("button", { name: "Play" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /^Read m/ })).toBeNull();
  await press("Cancel");
  await press("Play");
  expect(player()!.dataset.state).toBe("playing");
});

it.each<[string, Options]>([
  ["no Speech Model", { global: null }],
  ["`None` for the Bot", { bots: { cos: { brain: { advanced: { speech: null } } } } }],
  ["a paused Bot", { bots: { cos: { paused: true } } }],
])("hides `Read aloud` with %s", async (_name, options) => {
  open(options);
  await screen.findByRole("textbox");
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(screen.queryByRole("button", { name: /^Read m/ })).toBeNull();
});

it("each Bot reads its replies with its own Speech Model", async () => {
  const own = { brain: { advanced: { speech: speech("elevenlabs", "eleven_v4", "v1") } } };
  open({ global: null, bots: { cos: {}, research: own } });
  await press("Read m1 of research");
  expect(screen.getByText("ElevenLabs gets the text of this reply.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Read m1 of cos" })).toBeNull();
});

it("plays on Android, pauses on interruption and releases the voice on close", async () => {
  const voice = {
    play: vi.fn(),
    pause: vi.fn(),
    setRate: vi.fn(),
    close: vi.fn(),
    position: () => ({ at: 3, length: 11 }),
  };
  const openSpeech = vi.fn(async (_audio: Blob, notify: (state: "playing" | "paused" | "ended") => void) => {
    notify("paused");
    voice.play.mockImplementation(() => notify("playing"));
    return voice;
  });
  const platform = { ...createBrowserPlatform(), kind: "mobile" as const, openSpeech };
  const { calls } = open({ platform });
  await press("Read m1 of cos");
  await calls[0]!.give();
  expect(voice.play).toHaveBeenCalledOnce();
  expect(player()!.textContent).toContain("0:03 / 0:11");
  await press("Speed 1×");
  expect(voice.setRate).toHaveBeenLastCalledWith(1.25);
  await act(async () => openSpeech.mock.calls[0]![1]("paused"));
  await press("Play");
  expect(voice.play).toHaveBeenCalledTimes(2);
  await press("Close");
  expect(voice.close).toHaveBeenCalledOnce();
  expect(calls).toHaveLength(1);
});
