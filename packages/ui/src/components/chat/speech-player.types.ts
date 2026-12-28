export interface SpeechPlayerProps {
  /** `loading`: the vendor makes the audio. `failed`: one line with `Try again` or `Choose Model` in the place of the player. */
  state: "loading" | "playing" | "paused" | "failed";
  /** Who gets the text. It shows above the player. */
  note?: string | undefined;
  /** For `failed`. */
  problem?: string | undefined;
  /** The time and the length in seconds. A length of 0 is not known yet. The player reads it while it plays. */
  position: () => { at: number; length: number };
  /** For example `1.25`. */
  speed: number;
  /** Play waits, for example while the microphone records. */
  disabled?: boolean;
  onToggle: () => void;
  onSpeed: () => void;
  /** Absent: a second try cannot help. */
  onRetry?: (() => void) | undefined;
  /** For `failed` when only a different Model can help: `Choose Model`. */
  onChoose?: (() => void) | undefined;
  onClose: () => void;
}

export const speechClock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/** Percent of the length. */
export const speechPercent = ({ at, length }: { at: number; length: number }) =>
  length > 0 ? Math.min(100, (at / length) * 100) : 0;
