import type { Platform } from "@duckbot/data";
import { createAudioPlayer } from "expo-audio";

/** Keep the MP3 in memory. Android cannot play the browser Blob URL. */
export const openSpeech: NonNullable<Platform["openSpeech"]> = async (audio, notify) => {
  const uri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Cannot read audio"));
    reader.onerror = () => reject(new Error("Cannot read audio"));
    reader.readAsDataURL(audio);
  });
  const player = createAudioPlayer({ uri }, { updateInterval: 250 });
  const status = player.addListener("playbackStatusUpdate", (event) => {
    if (event.error) notify("failed");
    else if (event.didJustFinish) notify("ended");
    else if (event.playing) notify("playing");
    else if (event.isLoaded && !event.isBuffering) notify("paused");
  });
  return {
    play: () => player.play(),
    pause: () => player.pause(),
    setRate: (speed) => player.setPlaybackRate(speed),
    position: () => ({ at: player.currentTime, length: player.duration }),
    close() {
      status.remove();
      player.remove();
    },
  };
};
