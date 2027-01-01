import type { ChatFilePlace, Platform, SpeechPlayback } from "@duckbot/data";
import type { ModelVendor } from "@duckbot/domain";

/** One saved reply, and the voice that reads it. */
export interface ReplyToRead {
  /** The Composer that shows the player: the key of its draft. */
  where: string;
  place: ChatFilePlace;
  id: string;
  vendor: ModelVendor;
  /** The Bot, when it has its own Speech Model. Absent: the choice is in Settings. */
  ownOf?: string | undefined;
  /** The vendor, the Model and the voice. A different one is a new call. */
  source: string;
}
export interface SpokenAudio {
  audio: Blob;
  cut: boolean;
}

export interface ReadAloudState {
  reply: ReplyToRead | null;
  step: "loading" | "playing" | "paused" | "failed";
  /** Only the first part is in the audio, because the reply is long. */
  cut: boolean;
  /** For `failed`: why there is no audio. */
  error: unknown;
  speed: number;
  /** The microphone records, so nothing can play. */
  held: boolean;
}

const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
const keyOf = ({ place, id, source }: ReplyToRead) => JSON.stringify([place, id, source]);

/**
 * The one player of a signed-in User (#216). It plays one reply at a time. It keeps the audio in memory until
 * sign-out, because the User pays for each call: a pause, `×`, and a second `Read aloud` of a reply use the same
 * audio. Only a press of the User starts a call. A failed call never starts again by itself.
 */
export class ReadAloud {
  private state: ReadAloudState = {
    reply: null,
    step: "loading",
    cut: false,
    error: null,
    speed: SPEEDS[0],
    held: false,
  };
  private readonly listeners = new Set<() => void>();
  private readonly calls = new Map<string, Promise<SpokenAudio>>();
  /** The messages of each open conversation. */
  private readonly shown = new Map<string, ReadonlySet<string>>();
  /** The Composers with a microphone that records. */
  private readonly recording = new Set<string>();
  private readonly signedOut = new AbortController();
  /** One element for all replies: a press of the User gives this element the right to play later, too. */
  private element: HTMLAudioElement | null = null;
  private url: string | null = null;

  private native: SpeechPlayback | undefined;

  constructor(
    private readonly load: (reply: ReplyToRead, signal: AbortSignal) => Promise<SpokenAudio>,
    private readonly openSpeech?: Platform["openSpeech"],
  ) {}

  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** The time and the length in seconds. */
  readonly position = () => {
    if (this.native) return this.native.position();
    const { currentTime = 0, duration = 0 } = (this.url && this.element) || {};
    return { at: currentTime, length: Number.isFinite(duration) ? duration : 0 };
  };

  private set(next: Partial<ReadAloudState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  private audio(): HTMLAudioElement {
    if (this.element) return this.element;
    const audio = new Audio();
    const when = (event: string, run: () => void) =>
      audio.addEventListener(event, () => {
        if (this.state.reply && this.url) run();
      });
    when("play", () => this.set({ step: "playing" }));
    // Also a pause from the keys or the lock screen of the device. The end of the audio is a pause too.
    when("pause", () => {
      if (this.state.step === "playing" && !audio.ended) this.set({ step: "paused" });
    });
    when("ended", () => this.close());
    when("error", () => this.set({ step: "failed", error: audio.error }));
    return (this.element = audio);
  }

  private silence() {
    const native = this.native;
    this.native = undefined;
    native?.close();
    const url = this.url;
    // First: the events of the element must not change the state now.
    this.url = null;
    if (!url) return;
    this.element?.pause();
    this.element?.removeAttribute("src");
    this.element?.load();
    URL.revokeObjectURL(url);
  }

  /** Call it in the press of the User. */
  start(reply: ReplyToRead) {
    if (this.signedOut.signal.aborted || this.state.held) return;
    const { reply: old, step } = this.state;
    if (old && old.where === reply.where && keyOf(old) === keyOf(reply) && step !== "failed") {
      if (step === "paused") this.play();
      return;
    }
    this.silence();
    // The request is slow. WebKit lets this element play after it only when the press loads the element.
    if (!this.openSpeech) this.audio().load();
    this.set({ reply, step: "loading", cut: false, error: null });
    void this.prepare(reply);
  }

  private async prepare(reply: ReplyToRead) {
    const key = keyOf(reply);
    let call = this.calls.get(key);
    if (!call) {
      call = this.load(reply, this.signedOut.signal);
      this.calls.set(key, call);
      call.catch(() => this.calls.delete(key));
    }
    try {
      const { audio, cut } = await call;
      if (this.state.reply !== reply) return;
      if (this.openSpeech) {
        let player: SpeechPlayback | undefined;
        player = await this.openSpeech(audio, (step) => {
          if (!player || this.native !== player) return;
          if (step === "ended") this.close();
          else if (step !== this.state.step) this.set({ step });
        });
        if (this.state.reply !== reply) return player.close();
        this.native = player;
      } else {
        this.url = URL.createObjectURL(audio);
        this.audio().src = this.url;
      }
      this.setRate();
      if (this.state.held) this.set({ step: "paused", cut });
      else {
        this.set({ cut });
        this.play();
      }
    } catch (error) {
      if (this.state.reply === reply) this.set({ step: "failed", error });
    }
  }

  private play() {
    if (this.state.held) return;
    if (this.native) return this.native.play();
    const { url } = this;
    if (!url || !this.element) return;
    this.element.play().catch((error: unknown) => {
      if (this.url !== url) return;
      const name = (error as Error | null)?.name;
      // The device plays no sound without a press: the player then waits with its Play button.
      if (name === "NotAllowedError") this.set({ step: "paused" });
      else if (name !== "AbortError") this.set({ step: "failed", error });
    });
  }

  private setRate() {
    if (this.native) return this.native.setRate(this.state.speed);
    if (!this.element) return;
    // `load()` puts the rate back to the default one.
    this.element.defaultPlaybackRate = this.state.speed;
    this.element.playbackRate = this.state.speed;
  }

  readonly toggle = () => {
    if (this.state.step === "playing") (this.native ?? this.element)?.pause();
    else if (this.state.step === "paused") this.play();
  };

  /** The device changes the speed, so it needs no new call. */
  readonly nextSpeed = () => {
    const at = SPEEDS.findIndex((speed) => speed === this.state.speed);
    this.set({ speed: SPEEDS[(at + 1) % SPEEDS.length]! });
    this.setRate();
  };

  readonly retry = () => {
    if (this.state.reply && this.state.step === "failed") this.start(this.state.reply);
  };

  /** A call that runs continues, so that a second `Read aloud` finds its audio. */
  readonly close = () => {
    if (!this.state.reply) return;
    this.silence();
    this.set({ reply: null, step: "loading", cut: false, error: null });
  };

  /** The User left the conversation. */
  leave(where: string) {
    this.hold(where, false);
    this.shown.delete(where);
    if (this.state.reply?.where === where) this.close();
  }

  /** Stops a reply that the conversation does not have now, for example after `Retry`. */
  keep(where: string, ids: ReadonlySet<string>) {
    const { reply } = this.state;
    // A reply that just ended shows before the list has it. It did not go away.
    const before = this.shown.get(where);
    this.shown.set(where, ids);
    if (reply?.where === where && before?.has(reply.id) && !ids.has(reply.id)) this.close();
  }

  /** The microphone must not hear the voice. After the recording, the User presses Play. */
  hold(where: string, on: boolean) {
    if (on) this.recording.add(where);
    else this.recording.delete(where);
    const held = this.recording.size > 0;
    if (held === this.state.held) return;
    if (held && this.state.step === "playing") (this.native ?? this.element)?.pause();
    this.set({ held });
  }

  signOut() {
    this.signedOut.abort();
    this.close();
    this.calls.clear();
  }
}
