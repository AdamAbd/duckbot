import type { ReactNode } from "react";

/** One choice from pictures in a row. `ThemePicker` and `NotificationPicker` use it. */
export interface PicturePickerProps<V extends string> {
  /** Accessible name of the group. */
  label: string;
  options: ReadonlyArray<{ value: V; label: string }>;
  value: V;
  onValueChange: (value: V) => void;
  /** The height of a picture. */
  pictureClass: string;
  renderPicture: (value: V) => ReactNode;
}
