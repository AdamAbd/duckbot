export interface QuoteProps {
  /** One line shows. */
  text: string;
  /** Groups and Threads: who wrote the original message. */
  authorName?: string | undefined;
  /** Above a sent message: go to the original message. Without it, the Quote is not a link. */
  onSelect?: (() => void) | undefined;
  /** In the Composer: the Quote has a `×`. */
  onRemove?: (() => void) | undefined;
  /** The message waits, so its Quote cannot go away. */
  disabled?: boolean;
  className?: string;
}
