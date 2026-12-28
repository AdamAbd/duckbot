import { z } from "zod";

/** The vendors of the Transcription Model take 25 MB for one file. */
export const MAX_AUDIO_BYTES = 25_000_000;
/** The formats that `MediaRecorder` of the supported browsers and WebViews writes. */
export const AudioMime = z.enum(["audio/webm", "audio/ogg", "audio/mp4"]);
export type AudioMime = z.infer<typeof AudioMime>;

/** `audio/webm; codecs=opus` is `audio/webm`. `null`: Duck Bot does not take this format. */
export function audioMime(type: string | null | undefined): AudioMime | null {
  const parsed = AudioMime.safeParse(type?.split(";")[0]?.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}

/** The words of one recording. The User reads them in the Composer and sends them. */
export const Transcription = z.object({ text: z.string() });
export type Transcription = z.infer<typeof Transcription>;
