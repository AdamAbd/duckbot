/** One refresh of a 60 Hz screen. */
const REFRESH_MS = 1000 / 60;

export interface FrameStats {
  frames: number;
  median: number;
  p95: number;
  p99: number;
  max: number;
  /** Frames that missed one refresh or more of a 60 Hz screen (longer than 25 ms). */
  over25: number;
  /** Frames longer than 50 ms. A User can see these. */
  over50: number;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Nearest-rank percentile. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

/** Frame times from the timestamps of `requestAnimationFrame`. */
export function frameStats(timestamps: readonly number[]): FrameStats {
  const times = timestamps.slice(1).map((t, i) => t - timestamps[i]!);
  return {
    frames: times.length,
    median: round(percentile(times, 50)),
    p95: round(percentile(times, 95)),
    p99: round(percentile(times, 99)),
    max: round(percentile(times, 100)),
    over25: times.filter((t) => t > REFRESH_MS * 1.5).length,
    over50: times.filter((t) => t > 50).length,
  };
}

/** `median (lowest to highest)` of the repeats. */
export function spread(values: readonly number[]): string {
  return `${round(percentile(values, 50))} (${round(percentile(values, 0))} to ${round(percentile(values, 100))})`;
}
