/** Number of items that wait or are new (Figma `Count Badge`). Not for a quiet total: use `count` of `SectionHeader`. */
export interface CountBadgeProps {
  /** Above 99 it shows `99+`. */
  count: number;
  /** For a screen reader, for example `2 items need you`. Default: the number. */
  label?: string;
  className?: string;
}
