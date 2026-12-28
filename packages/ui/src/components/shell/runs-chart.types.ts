export interface RunsChartBar {
  id: string;
  /** Text below the bar. `null`: no text, because the bars are too close to each other. */
  label: string | null;
  /** Runs on this day. */
  value: number;
  /** The text alternative of the bar, for example `Thu 24 Dec: 8 runs`. */
  description: string;
}

/** Runs for each day (Figma `Feature / Usage / Runs Chart`). The highest bar shows its number. */
export interface RunsChartProps {
  /** For example `69 runs`. */
  total: string;
  /** For example `in the last 7 days`. */
  period: string;
  /** One bar for each day, today last. */
  bars: readonly RunsChartBar[];
  className?: string;
}

const BAR_HEIGHT = 96;

/** The height of each bar in px. The latest of the highest days shows its number. */
export function runsChartBars(bars: readonly RunsChartBar[]) {
  const max = Math.max(0, ...bars.map((b) => b.value));
  const top = max === 0 ? -1 : bars.map((b) => b.value).lastIndexOf(max);
  return bars.map((bar, i) => ({
    ...bar,
    // A day with one Run stays visible beside a very busy day.
    height: bar.value === 0 ? 0 : Math.max(2, Math.round((bar.value / max) * BAR_HEIGHT)),
    top: i === top,
  }));
}
