import type { FrameResult, FrameTest } from "./frames";
import { spread } from "./stats";
import { TASKS, type TaskResult } from "./tasks";

export interface Measurement {
  surface: string;
  commit: string;
  date: string;
  build: string;
  browser: string;
  renderer: string;
  window: string;
  device: string;
  /** The part of the wanted CPU time that a shared host did not give to the box. */
  stolenCpu: string;
  node: string;
  data: string;
  tasks: TaskResult[];
  frames: FrameResult[];
}

const FRAME_TESTS: FrameTest[] = ["Still page", "Streamed reply", "Scroll"];
const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;

/** Markdown tables: the median of the repeats, with the lowest and the highest value. */
export function report(m: Measurement): string {
  const { tasks, frames, ...details } = m;
  const lines = [`## ${m.surface}`, "", "| Item | Value |", "|---|---|"];
  for (const [item, value] of Object.entries(details)) lines.push(row(item, value));
  lines.push("", "| Task | Completed | Actions | Retried actions | Error messages | Total ms | Wait ms |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const task of TASKS) {
    const all = tasks.filter((t) => t.task === task);
    const ok = all.filter((t) => t.completed);
    lines.push(
      row(
        task,
        `${ok.length} of ${all.length}`,
        [...new Set(ok.map((t) => t.actions))].join(" or "),
        all.reduce((sum, t) => sum + t.retried, 0),
        all.reduce((sum, t) => sum + t.errors, 0),
        spread(ok.map((t) => t.totalMs)),
        spread(ok.map((t) => t.waitMs)),
      ),
    );
    for (const part of Object.keys(ok[0]?.parts ?? {})) {
      lines.push(row(`${task}: ${part}`, "", "", "", "", "", spread(ok.map((t) => t.parts![part]!))));
    }
  }
  lines.push(
    "",
    "| Frame test | Frames | Median ms | p95 ms | p99 ms | Longest ms | Over 25 ms | Over 50 ms | Text steps | Distance px |",
  );
  lines.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const test of FRAME_TESTS) {
    const all = frames.filter((f) => f.test === test);
    const of = (key: "frames" | "median" | "p95" | "p99" | "max" | "over25" | "over50") =>
      spread(all.map((f) => f[key]));
    const moved = all.flatMap((f) => f.moved ?? []);
    const steps = all.flatMap((f) => f.textSteps ?? []);
    lines.push(
      row(
        test,
        of("frames"),
        of("median"),
        of("p95"),
        of("p99"),
        of("max"),
        of("over25"),
        of("over50"),
        steps.length > 0 ? spread(steps) : "",
        moved.length > 0 ? spread(moved) : "",
      ),
    );
  }
  return `${lines.join("\n")}\n`;
}
