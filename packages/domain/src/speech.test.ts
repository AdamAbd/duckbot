import { expect, it } from "vite-plus/test";
import { AdvancedAssignment, resolveAdvancedModel, withAdvancedChanges, type ModelSlots } from "./brain";
import { isChatModel, modelType } from "./model-catalog";
import { fixedVoices, MAX_SPEECH_CHARS, speechStop, speechText, voiceInUse } from "./speech";
import { MODEL_KEY_BINDINGS } from "./vault";

it.each([
  [
    "formatting",
    "## Plan\n\n**Ship** it on *Friday*, `v2` first.\n\n- One\n- Two",
    "Plan\n\nShip it on Friday, v2 first.\nOne\nTwo",
  ],
  ["a code block", "Run this:\n\n```ts\nconst key = 1;\n```\n\nThen wait.", "Run this:\n\nThen wait."],
  ["a code block that does not end", "Run this:\n```\nrm -r x\n", "Run this:"],
  ["code in a list", "- Run\n  ~~~\n  code\n  ~~~\n- Done", "Run\nDone"],
  [
    "links",
    "Read [the guide](https://example.com/a?b=c) or https://example.com/x, then go.",
    "Read the guide or, then go.",
  ],
  ["an address in brackets", "See <https://example.com> (https://example.com).", "See."],
  ["a table", "| Day | Task |\n| --- | :-: |\n| Friday | Ship |", "Day, Task\n\nFriday, Ship"],
  ["a line", "One\n\n---\n\nTwo", "One\n\nTwo"],
  ["a sign that is not HTML", "2 < 3 and 5 > 4", "2 < 3 and 5 > 4"],
  ["only code", "```\ncode\n```", ""],
  ["only an address", "https://example.com/a", ""],
])("speaks the words of a reply with %s", (_name, markdown, text) => {
  expect(speechText(markdown)).toEqual({ text, cut: false });
});

it("cuts a long reply at the end of a sentence, and never sends more than the limit", () => {
  const sentence = "This is one sentence. ";
  const long = speechText(sentence.repeat(300));
  expect(long.cut).toBe(true);
  expect(long.text.length).toBeLessThanOrEqual(MAX_SPEECH_CHARS);
  expect(long.text.endsWith("one sentence.")).toBe(true);
  expect(speechText("word ".repeat(1_000)).text.endsWith("word")).toBe(true);
  const emoji = speechText("a" + "🦆".repeat(3_000)).text;
  expect(emoji.length).toBeLessThanOrEqual(MAX_SPEECH_CHARS);
  expect(() => encodeURIComponent(emoji)).not.toThrow();
});

it("has the voices of each OpenAI Model, and uses the first one for a voice that the Model does not have", () => {
  const mini = fixedVoices({ vendor: "openai", model: "gpt-4o-mini-tts" })!;
  const tts1 = fixedVoices({ vendor: "openai", model: "tts-1" })!;
  expect([mini.length, tts1.length]).toEqual([13, 9]);
  expect(voiceInUse(mini, "marin")?.name).toBe("Marin");
  expect(voiceInUse(tts1, "marin")?.id).toBe("alloy");
  expect(voiceInUse(tts1, undefined)?.id).toBe("alloy");
  expect(fixedVoices({ vendor: "elevenlabs", model: "eleven_v4" })).toBeNull();
});

it("stops the Speech Models of OpenAI after 6 January 2027 in UTC", () => {
  const day = "6 January 2027";
  expect(speechStop("openai", new Date("2026-12-29T00:00:00Z"))).toEqual({ day, stopped: false });
  expect(speechStop("openai", new Date("2027-01-06T23:59:59.999Z"))).toEqual({ day, stopped: false });
  expect(speechStop("openai", new Date("2027-01-07T00:00:00Z"))).toEqual({ day, stopped: true });
  expect(speechStop("elevenlabs", new Date("2027-01-07T00:00:00Z"))).toBeNull();
});

it("saves the voice with the Model, also for one Bot", () => {
  const speech = { model: { vendor: "openai", model: "tts-1" }, voice: "coral" } as const;
  const slots: ModelSlots = { main: null, background: null, backup: null, advanced: { speech } };
  expect(AdvancedAssignment.parse(speech)).toEqual(speech);
  expect(AdvancedAssignment.safeParse({ ...speech, voice: "../v1/models" }).success).toBe(false);
  expect(resolveAdvancedModel(slots, {}, "speech")).toEqual(speech);
  const own = withAdvancedChanges({}, { speech: { ...speech, voice: "nova" } });
  expect(resolveAdvancedModel(slots, { advanced: own }, "speech")?.voice).toBe("nova");
  expect(resolveAdvancedModel(slots, { advanced: { speech: null } }, "speech")).toBeNull();
});

it("never uses an ElevenLabs Model for chat, and binds its key to the vendor", () => {
  const ref = { vendor: "elevenlabs", model: "eleven_v4" } as const;
  expect(modelType(ref)).toBe("speech");
  expect(isChatModel(ref)).toBe(false);
  expect(MODEL_KEY_BINDINGS.elevenlabs).toEqual({ host: "api.elevenlabs.io", header: "xi-api-key", scheme: "" });
});
