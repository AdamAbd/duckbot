import type { Platform } from "@duckbot/data";
import { requireOptionalNativeModule } from "expo";
import { AudioModule } from "expo-audio";
import { AppState } from "react-native";

type CallAudio = {
  start(): boolean;
  stop(): void;
  addListener(event: "interrupted", listener: () => void): { remove(): void };
};

export const prepareLiveCall: NonNullable<Platform["prepareLiveCall"]> = async (interrupt) => {
  const audio = requireOptionalNativeModule<CallAudio>("DuckCallAudio");
  if (!audio) throw new Error("Update Duck Bot to start a call.");
  const permission = await AudioModule.requestRecordingPermissionsAsync();
  if (!permission.granted) throw new Error("Microphone access required");
  const { RTCPeerConnection, mediaDevices } = await import("react-native-webrtc");
  if (AppState.currentState !== "active" || !audio.start()) throw new Error("Call unavailable");
  const listener = audio.addListener("interrupted", interrupt);
  const background = AppState.addEventListener("change", (state) => {
    if (state !== "active") interrupt();
  });
  return {
    createPeer: () => new RTCPeerConnection(),
    microphone: () => mediaDevices.getUserMedia({ audio: true, video: false }),
    release() {
      listener.remove();
      background.remove();
      audio.stop();
    },
  };
};
