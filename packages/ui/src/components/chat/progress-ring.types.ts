export interface ProgressRingProps {
  /** Whole percent. `undefined`: a part of the ring turns, because the progress is not known. */
  value?: number;
  /** Accessible name. */
  label: string;
  /** `button`: 28 px, around the icon of a primary button. */
  variant?: "tile" | "button";
}
