import { z } from "zod";

import { VoiceId, type ModelRef, type ModelVendor } from "./brain";
import { DAY_MS } from "./clock";
import { plainMarkdown } from "./markdown";

/** One voice of a Speech Model. */
export const SpeechVoice = z.object({ id: VoiceId, name: z.string().min(1).max(200) });
export type SpeechVoice = z.infer<typeof SpeechVoice>;

const voice = (id: string): SpeechVoice => ({ id, name: id[0]!.toUpperCase() + id.slice(1) });
const TTS_1 = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"];
const ALL_OPENAI = [...TTS_1, "ballad", "cedar", "marin", "verse"].sort();

/**
 * The voices of a Speech Model whose vendor has no list, in alphabetical order. `null`: the vendor has a list.
 * Checked on 29 December 2026 against https://developers.openai.com/api/docs/guides/text-to-speech
 */
export function fixedVoices(ref: ModelRef): SpeechVoice[] | null {
  if (ref.vendor !== "openai") return null;
  // Each Speech Model of OpenAI has the voices of `tts-1`.
  return (ref.model.startsWith("gpt-4o-mini-tts") ? ALL_OPENAI : TTS_1).map(voice);
}

/**
 * The day that OpenAI stops all its Speech Models: `tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`, and its snapshots. Checked on
 * 29 December 2026 against https://developers.openai.com/api/docs/deprecations. The replacement needs the Realtime API.
 */
const OPENAI_SPEECH_STOP = new Date("2027-01-06T00:00:00Z");

/**
 * When a vendor stops its Speech Models. `null`: no date. OpenAI gives no time zone, so `stopped` is true after the end
 * of the day in UTC.
 */
export function speechStop(vendor: ModelVendor, now: Date): { day: string; stopped: boolean } | null {
  if (vendor !== "openai") return null;
  return {
    day: OPENAI_SPEECH_STOP.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
    stopped: now.getTime() >= OPENAI_SPEECH_STOP.getTime() + DAY_MS,
  };
}

/** The saved voice, or the first one when the Model does not have it. */
export const voiceInUse = (voices: readonly SpeechVoice[], saved: string | undefined): SpeechVoice | undefined =>
  voices.find((v) => v.id === saved) ?? voices[0];

/** One call reads this many characters. OpenAI takes 4,096. The User pays for each character at ElevenLabs. */
export const MAX_SPEECH_CHARS = 4_000;

/** The value is `1` in the answer when the Bot reads only the first part of a long reply. */
export const SPEECH_CUT_HEADER = "x-duckbot-speech-cut";

/** The end of the last full sentence or line, or of the last word. */
function endOfPart(text: string): number {
  const part = text.slice(0, MAX_SPEECH_CHARS);
  const ends = [...part.matchAll(/[.!?…](?=["'”’)\]]*\s)["'”’)\]]*|[。！？]|\n/g)];
  const last = ends.at(-1);
  if (last && last.index > MAX_SPEECH_CHARS / 2) return last.index + last[0].length;
  const space = part.lastIndexOf(" ");
  if (space > 0) return space;
  // Never half of an emoji.
  return /[\uD800-\uDBFF]$/.test(part) ? part.length - 1 : part.length;
}

/**
 * The words of a reply for a Speech Model: no Markdown, code blocks, or addresses. The label of a link stays.
 * `cut`: the reply is above the limit, and the text stops at the end of a sentence.
 */
export function speechText(markdown: string): { text: string; cut: boolean } {
  const text = plainMarkdown(
    markdown
      .replace(/^[ \t>]*(```+|~~~+)[^\n]*\n[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))/gm, "\n")
      // Before the links: a picture without a label has no words.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      // The line below the head of a table, and a line across the page.
      .replace(/^[ \t]*[|:*_-][ \t|:*_-]*$/gm, ""),
  )
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]'"]>?/gi, "")
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_row, cells: string) =>
      cells
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(", "),
    )
    .replace(/<\/?[a-z][^>\n]*>/gi, "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ (?=[.,;:!?](?:\s|$))/g, "")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .trim();
  // Only symbols are left, for example after a code block.
  if (!/[\p{L}\p{N}]/u.test(text)) return { text: "", cut: false };
  if (text.length <= MAX_SPEECH_CHARS) return { text, cut: false };
  return { text: text.slice(0, endOfPart(text)).trim(), cut: true };
}
