import { audioMime, MAX_AUDIO_BYTES } from "@duckbot/domain";

export type DictationState =
  | { step: "idle" }
  | { step: "starting" }
  | { step: "recording"; startedAt: number }
  /** The recording ended by itself, and the device saves it. */
  | { step: "saving" }
  /** The recording ended by itself. The User decides if the words go into the Composer. */
  | { step: "stopped"; reason: "limit" | "microphone" }
  | { step: "writing" }
  /** The words wait for the Composer. */
  | { step: "written"; text: string }
  /** The recording is still on this device. `error`: from the last request, if there was one on this page. */
  | { step: "failed"; error?: unknown }
  /** Nothing to keep: the User can only close the line. */
  | { step: "problem"; problem: "blocked" | "no-microphone" | "cannot-record" | "too-large" | "no-words" };

import type { Microphone } from "@duckbot/data";
export interface DictationDeps {
  microphone?: Microphone | undefined;
  write: (audio: Blob, signal: AbortSignal) => Promise<string>;
  load: () => Promise<Blob | null>;
  save: (audio: Blob | null) => Promise<void>;
}

/** Enough for speech. A recording of 25 MB is then more than one hour. */
const AUDIO_BITS_PER_SECOND = 32_000;
const CHUNK_MS = 1_000;
/** The first format that the browser can write. WebKit on macOS has only MP4. */
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

const IDLE: DictationState = { step: "idle" };

export function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && typeof navigator !== "undefined" && !!navigator.mediaDevices;
}

/** Why the microphone did not start. WebKitGTK without a microphone answers `OverconstrainedError`. */
function problemOf(error: unknown): "blocked" | "no-microphone" | "cannot-record" {
  const name = (error as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  return ["NotFoundError", "OverconstrainedError", "NotReadableError"].includes(name)
    ? "no-microphone"
    : "cannot-record";
}

/** The open microphone, and the audio that it gave until now. */
interface Take {
  recorder: MediaRecorder;
  chunks: Blob[];
  size: number;
  /** The browser gave its last chunk. */
  ended: Promise<void>;
  level: () => number;
  close: () => void;
}

/**
 * Speak to type for one conversation: microphone → recording → words. It never sends a message, and it starts a
 * request only after a press of the User. `leave` closes the microphone; a recording that the User finished stays
 * on the device until it is text or the User discards it.
 */
export class Dictation {
  private state: DictationState = IDLE;
  private readonly listeners = new Set<() => void>();
  /** A late answer of an older press has another number. */
  private turn = 0;
  private take: Take | null = null;
  private native: Awaited<ReturnType<Microphone>> | null = null;
  private audio: Blob | null = null;
  private request: AbortController | null = null;
  /** The search for a kept recording. A new one must not replace it. */
  private entering: Promise<void> = Promise.resolve();
  /** How many times the User discarded a recording. */
  private discards = 0;

  constructor(private readonly deps: DictationDeps) {}

  readonly get = (): DictationState => this.state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** How loud the microphone is now, from 0 to 1. */
  readonly level = (): number => this.native?.level() ?? this.take?.level() ?? 0;

  private set(state: DictationState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** The User opens the conversation: a recording from before shows again. */
  readonly enter = (): void => {
    const turn = ++this.turn;
    this.entering = this.deps
      .load()
      .catch(() => null)
      .then((audio) => {
        if (turn !== this.turn || !audio) return;
        this.audio = audio;
        this.set({ step: "failed" });
      });
  };

  /** The User leaves the conversation or signs out. */
  readonly leave = (): void => {
    this.stopAll();
    this.audio = null;
    this.set(IDLE);
  };

  readonly start = async (): Promise<void> => {
    await this.entering;
    if (this.state.step !== "idle" && this.state.step !== "problem") return;
    const turn = ++this.turn;
    this.set({ step: "starting" });
    let stream: MediaStream | undefined;
    try {
      if (this.deps.microphone) {
        const native = await this.deps.microphone((reason) => void this.endedByItself(turn, reason), MAX_AUDIO_BYTES);
        if (turn !== this.turn) {
          await native.stop();
          return;
        }
        this.native = native;
        this.set({ step: "recording", startedAt: Date.now() });
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== this.turn) return stopTracks(stream);
      this.take = record(stream, (reason) => this.endedByItself(turn, reason));
      this.set({ step: "recording", startedAt: Date.now() });
    } catch (error) {
      if (stream) stopTracks(stream);
      if (turn === this.turn) this.set({ step: "problem", problem: problemOf(error) });
    }
  };

  /** `✓` */
  readonly finish = async (): Promise<void> => {
    if (this.state.step !== "recording") return;
    const turn = ++this.turn;
    this.set({ step: "writing" });
    if (await this.closeTake(turn)) await this.send(turn);
  };

  /** `Try again`, and `Write words` after the recording ended by itself. */
  readonly retry = async (): Promise<void> => {
    if (this.state.step === "failed" || this.state.step === "stopped") await this.send(++this.turn);
  };

  /** `×`: the recording goes away. */
  readonly discard = (): void => {
    this.stopAll();
    this.discards += 1;
    this.audio = null;
    void this.deps.save(null);
    this.set(IDLE);
  };

  /** The Composer has the words now, so the recording is not necessary any more. */
  readonly taken = (): void => {
    if (this.state.step === "written") this.discard();
  };

  private stopAll(): void {
    this.turn += 1;
    this.request?.abort();
    this.request = null;
    void this.native?.stop().catch(() => {});
    this.native = null;
    this.take?.close();
    this.take = null;
  }

  private async endedByItself(turn: number, reason: "limit" | "microphone"): Promise<void> {
    if (turn !== this.turn || this.state.step !== "recording") return;
    this.set({ step: "saving" });
    if (await this.closeTake(turn, reason === "limit")) this.set({ step: "stopped", reason });
  }

  /** Closes the microphone and keeps the recording. `false`: nothing to send. */
  private async closeTake(turn: number, full = false): Promise<boolean> {
    const { take, discards } = this;
    if (this.native) {
      const active = this.native;
      this.native = null;
      const audio = await active
        .stop(async (clip) => {
          if (discards === this.discards) await this.deps.save(clip).catch(() => {});
        })
        .catch(() => null);
      if (discards !== this.discards) return false;
      if (!audio?.size || audio.size > MAX_AUDIO_BYTES) {
        if (turn === this.turn) this.set({ step: "problem", problem: audio?.size ? "too-large" : "cannot-record" });
        return false;
      }
      if (turn === this.turn) this.audio = audio;
      return turn === this.turn;
    }
    if (!take) return false;
    this.take = null;
    take.close();
    await take.ended;
    if (discards !== this.discards) return false;
    const type = audioMime(take.recorder.mimeType || take.chunks[0]?.type);
    if (!type || take.size === 0) {
      if (turn === this.turn) this.set({ step: "problem", problem: full ? "too-large" : "cannot-record" });
      return false;
    }
    const audio = new Blob(take.chunks, { type });
    if (turn === this.turn) this.audio = audio;
    // Before the request: a reload, a lost connection, or another conversation must not lose it.
    await this.deps.save(audio).catch(() => {});
    return turn === this.turn;
  }

  private async send(turn: number): Promise<void> {
    const { audio } = this;
    if (!audio) return this.set(IDLE);
    const request = new AbortController();
    this.request = request;
    this.set({ step: "writing" });
    try {
      const text = (await this.deps.write(audio, request.signal)).replace(/\s+/g, " ").trim();
      if (turn !== this.turn) return;
      if (text) return this.set({ step: "written", text });
      this.discard();
      this.set({ step: "problem", problem: "no-words" });
    } catch (error) {
      if (turn === this.turn) this.set({ step: "failed", error });
    }
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Throws when the device cannot record. `onEnd`: 25 MB is full, or the microphone went away. */
function record(stream: MediaStream, onEnd: (reason: "limit" | "microphone") => void): Take {
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, {
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    ...(mimeType ? { mimeType } : {}),
  });
  const { level, close: closeMeter } = meter(stream);
  let full = false;
  let end = () => {};
  const take: Take = {
    recorder,
    chunks: [],
    size: 0,
    ended: new Promise((resolve) => (end = resolve)),
    level,
    close() {
      if (recorder.state === "inactive") end();
      else recorder.stop();
      stopTracks(stream);
      closeMeter();
    },
  };
  recorder.ondataavailable = ({ data }) => {
    if (full || data.size === 0) return;
    if (take.size + data.size > MAX_AUDIO_BYTES) {
      full = true;
      return onEnd("limit");
    }
    take.chunks.push(data);
    take.size += data.size;
  };
  recorder.onstop = () => {
    end();
    onEnd("microphone");
  };
  // Some browsers send no `stop` after an error.
  recorder.onerror = () => onEnd("microphone");
  try {
    recorder.start(CHUNK_MS);
  } catch (error) {
    closeMeter();
    throw error;
  }
  return take;
}

/** The level for the wave. The recording works without it. */
function meter(stream: MediaStream): Pick<Take, "level" | "close"> {
  try {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    // WebKit starts it only after `resume`.
    void context.resume().catch(() => {});
    const samples = new Uint8Array(analyser.fftSize);
    return {
      level: () => {
        analyser.getByteTimeDomainData(samples);
        const power = samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / samples.length;
        // Speech has a low average, so the wave shows it larger.
        return Math.min(1, Math.sqrt(power) * 4);
      },
      close: () => void context.close().catch(() => {}),
    };
  } catch {
    return { level: () => 0, close: () => {} };
  }
}
