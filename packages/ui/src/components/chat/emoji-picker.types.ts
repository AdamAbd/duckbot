export interface EmojiPickerProps {
  /** The emojis that the User used last, newest first. */
  recent: readonly string[];
  /** The emoji that is on now. */
  selected: string | null;
  onPick: (emoji: string) => void;
  /** Focus the search. Not in a drawer, because the keyboard then covers the emojis. */
  autoFocus?: boolean;
  className?: string;
}
