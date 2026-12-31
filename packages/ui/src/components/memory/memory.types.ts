/** The type of an Activity Log entry. It selects the icon. */
export type ActivityLogKind =
  | "message"
  | "run"
  | "tool"
  | "approval"
  | "memory"
  | "routine"
  | "trigger"
  | "heartbeat"
  | "dreaming";

/** One Activity Log entry: an icon for its type, a title, one line of detail, and the time. Put it in a `ListCard`. */
export interface ActivityLogRowProps {
  kind: ActivityLogKind;
  time: string;
  title: React.ReactNode;
  /** For example `Approved`. */
  detail?: string;
  /** The entry needs the User: the detail is orange. */
  waiting?: boolean;
  className?: string;
}

export type DreamingChangeKind = "added" | "updated" | "removed";

export interface DreamingChange {
  id: string;
  kind: DreamingChangeKind;
  text: string;
}

/** Overnight Dreaming result: added / updated / removed memory, each with Undo. */
export interface DreamingDiffCardProps {
  title?: string;
  /** Shown at the right of the title, for example `3 changes`. */
  count?: number;
  changes: DreamingChange[];
  onUndo?: (id: string) => void;
  /** The last Undo failed. The change stays in the card. */
  error?: string | undefined;
  /** Ids whose Undo is waiting for the server. */
  pendingIds?: string[];
  className?: string;
}

export type ExportFormatValue = "markdown" | "json";

/** Export memory dialog body: Markdown (default) or JSON. */
export interface ExportFormatProps {
  value?: ExportFormatValue;
  onValueChange?: (value: ExportFormatValue) => void;
  className?: string;
}
