import { expect, it } from "vite-plus/test";
import { frameStats, percentile, spread, stolenPercent } from "../e2e/measure/stats";

// The measurement is not part of `vp test` (it starts servers), but its numbers must be correct.

/** Timestamps with these times between them. */
const timestamps = (times: number[]) => times.reduce((all, t) => [...all, all.at(-1)! + t], [1_000]);

it("takes a percentile that is one of the values", () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect([0, 50, 95, 99, 100].map((p) => percentile(values, p))).toEqual([1, 50, 95, 99, 100]);
  expect(percentile([7], 99)).toBe(7);
});

it("counts the frames that missed a refresh of a 60 Hz screen", () => {
  const stats = frameStats(timestamps([...Array.from({ length: 96 }, () => 16), 24, 26, 50, 51]));
  expect(stats).toEqual({ frames: 100, median: 16, p95: 16, p99: 50, max: 51, over25: 3, over50: 1 });
});

it("shows the median of the repeats with the lowest and the highest value", () => {
  expect(spread([30, 10, 20.04])).toBe("20 (10 to 30)");
});

it("compares the stolen CPU time with the wanted time, not with the idle time", () => {
  const before = "cpu  100 0 100 1000 0 0 0 50 0 0\ncpu0 1 1 1 1 1 1 1 1 0 0";
  expect(stolenPercent(before, "cpu  150 0 125 9000 40 0 0 75 0 0\n")).toBe(25);
  expect(stolenPercent(before, before)).toBe(0);
});
