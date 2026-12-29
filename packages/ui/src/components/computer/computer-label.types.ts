import type { ComputerColor } from "../../lib/types";

/**
 * The color and the name of one Desktop or Computer, and its state when it is not ready (Figma 10.01 F30). The name
 * always shows, because a color alone is not a sign. A long name gets shorter, and the state stays visible.
 */
export interface ComputerLabelProps {
  /** Text from the User or the device. */
  name: string;
  /** Absent: an older server. */
  color?: ComputerColor | undefined;
  /** For example `Offline`. */
  state?: string | null | undefined;
  className?: string;
}

/** Colors of the Tailwind theme with a contrast of 3:1 or more on the page and on a card, in light and dark. */
export const COMPUTER_COLOR: Record<ComputerColor, string> = {
  violet: "bg-violet-500",
  cyan: "bg-cyan-600",
  orange: "bg-orange-600",
  green: "bg-green-600",
  pink: "bg-pink-600",
  yellow: "bg-yellow-700",
  blue: "bg-blue-500",
  gray: "bg-gray-500",
};

export interface ComputerDotProps {
  color: ComputerColor | undefined;
}
