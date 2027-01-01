import type { ReactNode, Ref } from "react";

export interface MessageListItem {
  /** Message or turn id (stable). */
  id: string;
  /** A `ChatTurn`, card, divider or notice. */
  node: ReactNode;
}

/** What the reader sees now. Screens use it for the Docked Approval and the Jump Button. */
export interface MessageListView {
  /** Ids of the items in view. */
  visibleIds: readonly string[];
  /** The list is scrolled to the newest item. */
  atEnd: boolean;
}

/** Imperative scrolling for the Docked Approval `onShow` and the Jump Button. */
export interface MessageListHandle {
  scrollToItem(id: string, instant?: boolean): void;
  scrollToEnd(): void;
}

/**
 * Scrolling thread: 640 column, 24 px between turns, sticks to the end while streaming,
 * shows a round jump button when the reader scrolled up.
 */
export interface MessageListProps {
  /** Group replies use the compact spacing of I3. */
  compact?: boolean;
  /** Keep the first visible message in place when delayed turn details arrive. */
  waitingForDetails?: boolean;
  onStartReached?: (() => void) | undefined;
  onEndReached?: (() => void) | undefined;
  /** Rows before the first message stay above prepended pages. */
  headerCount?: number;
  items: MessageListItem[];
  /** Accessible name of the log, for example the Bot name. */
  label: string;
  /** Default `end`: open at the newest message. */
  startAt?: "start" | "end";
  /** Extra content pinned above the composer (Docked Question, Jump Button). */
  footer?: ReactNode;
  /** Called when the visible items or the end state change. */
  onViewChange?: (view: MessageListView) => void;
  /** Hide the default round scroll button (the screen shows a Jump Button instead). */
  hideScrollButton?: boolean;
  handleRef?: Ref<MessageListHandle>;
  className?: string;
}
