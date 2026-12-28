import { ApiError, useApiClient, useModelSlots, usePlatform, useSettingsOfBots } from "@duckbot/data";
import { resolveAdvancedModel, type ModelVendor } from "@duckbot/domain";
import { PLATFORM, type ComposerProps } from "@duckbot/ui";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import { vendorLabel } from "../settings/catalog";
import { canRecord, Dictation, type DictationState } from "./dictation";

const NO_BOTS: readonly string[] = [];
const KEPT = "The recording is kept on this device.";
const PROBLEMS = {
  "no-microphone": "Duck Bot can’t find a microphone.",
  "cannot-record": "Duck Bot can’t record on this device.",
  "too-large": "This recording is above 25 MB. Record a shorter one.",
  "no-words": "No words in this recording. Speak again.",
} as const;

/** The server tells why the Bot cannot write now, for example a pause. Else the general text. */
function failedText(error: unknown): string {
  const known = error instanceof ApiError && ["conflict", "model_key_missing"].includes(error.code);
  return `${known ? error.message.replace(/\.?$/, ".") : "Can’t write your words."} ${KEPT}`;
}

/**
 * Speak to type (#213) in a Composer. `bots`: the Bots that can write the words, best first. The first one that has
 * a Transcription Model and is not paused does it, and the call counts in its Usage. Without one: no microphone.
 */
export function useDictation(
  draftKey: string,
  bots: readonly string[],
): Pick<ComposerProps, "onMic" | "dictation" | "addText" | "onAdded"> {
  const api = useApiClient();
  const platform = usePlatform();
  const userText = useUserText();
  const slots = useModelSlots().data;
  // Mobile has no microphone button yet, so it does not load the settings.
  const settings = useSettingsOfBots(PLATFORM === "web" ? bots : NO_BOTS);
  const writers = bots.flatMap((bot, i) => {
    const own = settings[i]?.data;
    const vendor = slots && own && resolveAdvancedModel(slots, own.brain, "transcription")?.model.vendor;
    return vendor ? [{ bot, vendor, paused: own.paused }] : [];
  });
  const writer = writers.find((w) => !w.paused);
  // For a kept recording, a paused Bot is better than no Bot: the server tells the User about the pause.
  const writerSlug = useRef<string | undefined>(undefined);
  writerSlug.current = (writer ?? writers[0])?.bot ?? bots[0];

  const dictation = useMemo(
    () =>
      new Dictation({
        write: async (audio, signal) => {
          if (!writerSlug.current) throw new Error("No Bot");
          return (await api.transcribe(writerSlug.current, audio, signal)).text;
        },
        load: () => userText.recording(draftKey),
        save: (audio) => userText.setRecording(draftKey, audio),
      }),
    [api, userText, draftKey],
  );
  useEffect(() => {
    if (PLATFORM !== "web") return;
    dictation.enter();
    const forget = userText.onClose(dictation.leave);
    return () => {
      forget();
      dictation.leave();
    };
  }, [dictation, userText]);
  const state = useSyncExternalStore(dictation.subscribe, dictation.get, dictation.get);
  const open = platform.openMicrophoneSettings;

  return {
    // A kept recording comes first: `Try again` or `×`.
    onMic:
      (state.step === "idle" || state.step === "problem") && writer && canRecord()
        ? () => void dictation.start()
        : undefined,
    dictation: view(state, dictation, (writer ?? writers[0])?.vendor, open),
    addText: state.step === "written" ? state.text : undefined,
    onAdded: dictation.taken,
  };
}

/** The microphone is on, or the browser asks for it. */
export const isRecording = (dictation: ComposerProps["dictation"]) =>
  dictation?.state === "starting" || dictation?.state === "recording";

function view(
  state: DictationState,
  dictation: Dictation,
  vendor: ModelVendor | undefined,
  openSettings: (() => Promise<void>) | undefined,
): ComposerProps["dictation"] {
  const onCancel = dictation.discard;
  const note = vendor ? `${vendorLabel(vendor)} gets your recording. Duck Bot does not store it.` : undefined;
  switch (state.step) {
    case "idle":
    case "written":
      return undefined;
    case "starting":
    case "saving":
    case "writing":
      return { state: state.step, note, onCancel };
    case "recording":
      return {
        state: "recording",
        note,
        startedAt: state.startedAt,
        level: dictation.level,
        onDone: () => void dictation.finish(),
        onCancel,
      };
    case "stopped":
      return {
        state: "line",
        icon: "alert",
        note,
        text:
          state.reason === "limit"
            ? "The recording stopped: the limit is 25 MB."
            : "The microphone stopped. The recording is kept.",
        action: { label: "Write words", onAction: () => void dictation.retry() },
        onCancel,
      };
    case "failed":
      return {
        state: "line",
        icon: "alert",
        note,
        text: failedText(state.error),
        action: { label: "Try again", onAction: () => void dictation.retry() },
        onCancel,
      };
    case "problem":
      if (state.problem !== "blocked") return { state: "line", icon: "alert", text: PROBLEMS[state.problem], onCancel };
      // A web page cannot open the settings of the browser, so the line tells where the User finds them.
      return {
        state: "line",
        icon: "microphone",
        text: openSettings
          ? "Duck Bot can’t use the microphone"
          : "Duck Bot can’t use the microphone. Allow it for this page in the browser settings.",
        action: openSettings
          ? { label: "Open settings", onAction: () => void openSettings().catch(() => {}) }
          : { label: "Try again", onAction: () => void dictation.start() },
        onCancel,
      };
  }
}
