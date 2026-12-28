import type { ReactNode } from "react";

/** One picture that a Bot makes or made (Figma 21.03 B41, B42 and B43). */
export interface ChatPictureProps {
  /** The name for a screen reader and for the buttons, for example `Picture 1`. */
  name: string;
  /** The frame has this shape before the picture is there and after, so the chat does not move. */
  width: number;
  height: number;
  /** One of more pictures in an answer: a smaller frame. */
  small?: boolean;
  src?: string | undefined;
  /** What the frame shows, for example `Making the image…`. With a `src`, it is above the earlier picture. */
  doing?: string | undefined;
  /** The picture did not load. */
  lost?: string | undefined;
  /** Who gets the description. */
  note?: string | undefined;
  /** Why a new picture did not come. The earlier one is still there. */
  problem?: string | undefined;
  /** The frame shows, so the picture loads now. */
  onShow?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  onDownload?: (() => void) | undefined;
  onCopy?: (() => void) | undefined;
  onAgain?: (() => void) | undefined;
  onStop?: (() => void) | undefined;
}

/** The pictures of one answer: one, or two in a row. */
export interface ChatPicturesProps {
  children: ReactNode;
}

const SIDE = { large: 360, small: 236 };
/** A very long shape must still have space for a press. */
const MIN_SIDE = 64;

/** The frame in pixels: the longest side is 360, or 236 for one of more pictures. */
export function pictureFrame({ width, height, small }: Pick<ChatPictureProps, "width" | "height" | "small">) {
  const side = small ? SIDE.small : SIDE.large;
  const scale = side / Math.max(width, height);
  const fit = (value: number) => Math.max(MIN_SIDE, Math.round(value * scale));
  return { width: fit(width), height: fit(height) };
}
