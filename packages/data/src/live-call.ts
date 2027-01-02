import { openaiRealtime } from "@tanstack/ai-openai";

// WebRTC owns the microphone tracks. Keep this entry separate from native and server imports.
export const liveAdapter = openaiRealtime({ connectionMode: "webrtc", debug: false });
