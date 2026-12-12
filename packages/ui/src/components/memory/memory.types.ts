/** One Activity Log entry: time in a fixed 40 px column, title, optional muted detail. No icons, no colour. */
export interface ActivityLogRowProps {
  time: string;
  title: string;
  /** For example `Approval · waiting`. */
  detail?: string;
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
  description?: string;
  changes: DreamingChange[];
  onUndo?: (id: string) => void;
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
