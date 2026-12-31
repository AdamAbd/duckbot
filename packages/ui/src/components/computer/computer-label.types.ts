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

/** Computer swatches from F27. The same fills apply in both themes. */
export const COMPUTER_COLOR: Record<ComputerColor, string> = {
  violet: "bg-[#7d5cd6]",
  cyan: "bg-[#218fbf]",
  orange: "bg-[#cc7321]",
  green: "bg-[#33945c]",
  pink: "bg-[#cc4d8f]",
  yellow: "bg-[#b38c0d]",
  blue: "bg-[#3d6be0]",
  gray: "bg-[#6b7078]",
};

export interface ComputerDotProps {
  color: ComputerColor | undefined;
}

export const COMPUTER_GLYPH_COLOR: Record<ComputerColor, string> = {
  violet: "text-[#7d5cd6]",
  cyan: "text-[#218fbf]",
  orange: "text-[#cc7321]",
  green: "text-[#33945c]",
  pink: "text-[#cc4d8f]",
  yellow: "text-[#b38c0d]",
  blue: "text-[#3d6be0]",
  gray: "text-[#6b7078]",
};
