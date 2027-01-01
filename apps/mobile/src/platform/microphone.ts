import type { Microphone } from "@duckbot/data";
import { AudioModule, RecordingPresets, setAudioModeAsync } from "expo-audio";
import { deleteAsync } from "expo-file-system/legacy";
import { AppState } from "react-native";
import { saveRecordedFile } from "./voice-drafts";
import { androidInput } from "./android-input";

/** Android only. The first press asks for permission. No recording can continue in the background. */
export const recordAndroid: Microphone = async (interrupt, maxBytes) => {
  const currentPermission = await AudioModule.getRecordingPermissionsAsync();
  const permission = currentPermission.granted
    ? currentPermission
    : await AudioModule.requestRecordingPermissionsAsync();
  if (!permission.granted) throw Object.assign(new Error("Microphone permission denied"), { name: "NotAllowedError" });
  if (AppState.currentState === "background") throw new Error("App is in the background");
  await setAudioModeAsync({ allowsRecording: true, shouldPlayInBackground: false, interruptionMode: "doNotMix" });
  const options = {
    ...RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    bitRate: 32000,
    isMeteringEnabled: true,
    ...RecordingPresets.HIGH_QUALITY.android,
    maxFileSize: maxBytes,
  };
  const recorder = new AudioModule.AudioRecorder(options);
  let finished = false;
  let uri: string | null = null;
  let closing: Promise<Blob | null> | undefined;
  const status = recorder.addListener("recordingStatusUpdate", (event) => {
    if (event.isFinished || event.hasError) {
      finished = true;
      uri = event.url ?? uri;
      if (!closing) interrupt(event.hasError ? "microphone" : "limit");
    }
  });
  const background = AppState.addEventListener("change", (state) => {
    if (state !== "active") interrupt("microphone");
  });
  const blur = AppState.addEventListener("blur", () => interrupt("microphone"));
  let timer: ReturnType<typeof setInterval> | undefined;
  let level = 0;
  const stop = (save?: (audio: Blob) => Promise<void>) =>
    (closing ??= Promise.resolve().then(async () => {
      clearInterval(timer);
      background.remove();
      blur.remove();
      status.remove();
      try {
        uri = uri ?? recorder.uri;
        if (!finished) await recorder.stop().catch(() => {});
        uri = recorder.uri ?? uri;
        if (!uri) return null;
        const blob = await (await fetch(uri)).blob();
        const audio = blob.slice(0, blob.size, "audio/mp4");
        if (save && audio.size && audio.size <= maxBytes) await saveRecordedFile(audio, uri, save);
        return audio;
      } finally {
        recorder.release();
        if (uri) await deleteAsync(uri, { idempotent: true }).catch(() => {});
        await setAudioModeAsync({ allowsRecording: false, interruptionMode: "mixWithOthers" }).catch(() => {});
      }
    }));
  try {
    await recorder.prepareToRecordAsync();
    if (AppState.currentState !== "active") throw new Error("App is not active");
    recorder.record();
    timer = setInterval(() => {
      const current = recorder.getStatus();
      level = Math.max(0, Math.min(1, 1 + (current.metering ?? -60) / 60));
      if (!current.isRecording || androidInput?.inCall()) {
        clearInterval(timer);
        interrupt("microphone");
      }
    }, 250);
    return { stop, level: () => level };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
};
