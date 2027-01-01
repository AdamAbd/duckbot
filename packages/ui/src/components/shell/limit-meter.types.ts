/** One limit of a Coding Agent (Figma `Feature / Usage / Limit`). Percent left, never percent used, never money. */
export interface LimitMeterProps {
  /** For example `5-hour`. */
  name: string;
  /** Name of the bar for a screen reader, for example `Claude Code 5-hour limit`. */
  label: string;
  /** Percent left, 0 to 100. `null`: the limit started again and Duck Bot has no number yet. */
  left: number | null;
  /** Mark on the bar: the percent left at an even pace. */
  evenLeft?: number | null;
  /** For example `Resets 13:00`. */
  detail: string;
  /** For example `May run out Saturday`. */
  warning?: string | null;
  /** Use the mobile layout inside a narrow popover on any screen. */
  compact?: boolean;
  className?: string;
}
