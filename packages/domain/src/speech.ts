import { z } from "zod";

import { supportsAdvancedModel, VoiceId, type ModelRef } from "./brain";
import { plainMarkdown } from "./markdown";

/** One voice of a Speech Model. */
export const SpeechVoice = z.object({ id: VoiceId, name: z.string().min(1).max(200) });
export type SpeechVoice = z.infer<typeof SpeechVoice>;

const voice = (id: string): SpeechVoice => ({ id, name: id[0]!.toUpperCase() + id.slice(1) });
// https://developers.cloudflare.com/workers-ai/models/aura-2-en/
const AURA_SPEAKERS =
  "amalthea andromeda apollo arcas aries asteria athena atlas aurora callista cora cordelia delia draco electra harmonia helena hera hermes hyperion iris janus juno jupiter luna mars minerva neptune odysseus ophelia orion orpheus pandora phoebe pluto saturn thalia theia vesta zeus".split(
    " ",
  );
const TTS_1 = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"];
const ALL_OPENAI = [...TTS_1, "ballad", "cedar", "marin", "verse"].sort();

/**
 * The voices of a Speech Model whose vendor has no list, in alphabetical order. `null`: the vendor has a list.
 * Checked on 29 December 2026 against https://developers.openai.com/api/docs/guides/text-to-speech
 */
export function fixedVoices(ref: ModelRef): SpeechVoice[] | null {
  if (supportsAdvancedModel("realtime", ref))
    return "alloy ash ballad cedar coral echo marin sage shimmer verse".split(" ").map(voice);
  if (ref.vendor === "elevenlabs") return null;
  if (!supportsAdvancedModel("speech", ref)) return [];
  if (ref.vendor === "workers-ai") return AURA_SPEAKERS.map(voice);
  // The English voices of Deepgram include Selene. Cloudflare does not list this speaker.
  if (ref.vendor === "vercel-ai-gateway") return [...AURA_SPEAKERS, "selene"].sort().map(voice);
  // Each Speech Model of OpenAI has the voices of `tts-1`.
  return (ref.model.startsWith("gpt-4o-mini-tts") ? ALL_OPENAI : TTS_1).map(voice);
}

/** The saved voice, or the first one when the Model does not have it. */
export const voiceInUse = (voices: readonly SpeechVoice[], saved: string | undefined): SpeechVoice | undefined =>
  voices.find((v) => v.id === saved) ?? voices[0];

/** One call reads this many characters. OpenAI takes 4,096. The User pays for each character at ElevenLabs. */
export const MAX_SPEECH_CHARS = 4_000;

/** The value is `1` in the answer when the Bot reads only the first part of a long reply. */
export const SPEECH_CUT_HEADER = "x-duckbot-speech-cut";

/** The end of the last full sentence or line, or of the last word. */
function endOfPart(text: string, limit: number): number {
  const part = text.slice(0, limit);
  const ends = [...part.matchAll(/[.!?…](?=["'”’)\]]*\s)["'”’)\]]*|[。！？]|\n/g)];
  const last = ends.at(-1);
  if (last && last.index > limit / 2) return last.index + last[0].length;
  const space = part.lastIndexOf(" ");
  if (space > 0) return space;
  // Never half of an emoji.
  return /[\uD800-\uDBFF]$/.test(part) ? part.length - 1 : part.length;
}

/**
 * The words of a reply for a Speech Model: no Markdown, code blocks, or addresses. The label of a link stays.
 * `cut`: the reply is above the limit, and the text stops at the end of a sentence.
 */
export function speechText(markdown: string, ref?: ModelRef): { text: string; cut: boolean } {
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
  // https://developers.deepgram.com/reference/text-to-speech/speak-request
  const limit = ref?.vendor === "vercel-ai-gateway" && ref.model === "deepgram/aura-2" ? 2000 : MAX_SPEECH_CHARS;
  if (text.length <= limit) return { text, cut: false };
  return { text: text.slice(0, endOfPart(text, limit)).trim(), cut: true };
}
