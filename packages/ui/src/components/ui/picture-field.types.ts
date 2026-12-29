/** The picture of the User with its two actions (Figma 09.03 D0903A and 09.11 M70). */
export interface PictureFieldProps {
  /** The address of the picture. Without it, the initials show. */
  picture?: string | undefined;
  initials: string;
  disabled?: boolean;
  /** Web and Desktop: the User selected a file. */
  onFile?: (file: File) => void;
  /** Mobile: open the photo picker of the phone. */
  onChoose?: () => void;
  /** Absent: there is no picture to remove. */
  onRemove?: (() => void) | undefined;
}
