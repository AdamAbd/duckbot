import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

export type TaskCardState = "default" | "done";

/**
 * Tasks board card. The List view uses `ListRow`. Title, detail line, plain meta
 * lines, labels, Bot. Never money.
 */
export interface TaskCardProps {
  title: string;
  /** For example `From you` or `PR #42`. */
  detail?: string;
  /**
   * The Task needs the User, for example `Needs your Approval`: an orange line in the place of
   * `detail`. Only from server state, never from Bot text.
   */
  attention?: string;
  /** M7: short muted lines, for example `Waits on 2 tasks` or `#launch thread`. */
  meta?: string[];
  /** M7: the Lease line, for example `Release Agent has it until 14:30`. */
  lease?: string;
  /** M7: labels (12px badges). */
  labels?: string[];
  bot: string;
  character: DuckCharacter;
  state?: TaskCardState;
  /** M7: the Task detail panel shows this card. */
  selected?: boolean;
  /** M7 web: the card can be dragged to another column; the drag carries this id. */
  dragId?: string;
  onSelect?: () => void;
  className?: string;
}

/** The columns of the board. Each child is one `BoardColumn`. */
export interface TaskBoardProps {
  children: ReactNode;
  /** Mobile shows one column at a time: the position of this column, from 0. Web shows all columns. */
  column?: number;
  /** Mobile: a swipe or a button shows a different column. It never moves a Task. */
  onColumnChange?: (column: number) => void;
}

/**
 * Board column. Web: 240 or wider, sidebar fill, label and Count Badge, then cards.
 * Mobile: the cards only, because `TaskBoard` shows the label and the count of the visible column.
 */
export interface BoardColumnProps {
  label: string;
  count?: number;
  /** M7 web: a card was dropped here (its `dragId`). */
  onDropTask?: (taskId: string) => void;
  children?: ReactNode;
  className?: string;
}

/** M7 Task detail (400 right panel): title, Bot, then rows. */
export interface TaskPanelProps {
  title: string;
  /** Muted line under the title, for example the Bot name. */
  description?: string;
  onClose?: () => void;
  children: ReactNode;
  /** At most 2 buttons. */
  footer?: ReactNode;
  className?: string;
}

/** One label/value row of the Task detail. */
export interface TaskDetailRowProps {
  label: string;
  children: ReactNode;
  className?: string;
}

/** The status of a Task. Web: a select. Mobile: a drawer with the title of the Task. */
export interface TaskStatusSelectProps {
  title: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
  onValueChange: (value: string) => void;
}

export type TasksView = "list" | "board";

/** `List` and `Board`, in the Top Bar. */
export interface TasksViewTabsProps {
  view: TasksView;
  onViewChange?: (view: TasksView) => void;
  className?: string;
}
