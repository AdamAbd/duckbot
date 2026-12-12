import { useLiveCodingRun, type LiveStore } from "@duckbot/data";
import type { CodingOutputChunk, CodingRun } from "@duckbot/domain";
import { CodingAgentRun, type DiffLine, type WorkStep, type WorkedTraceState } from "@duckbot/ui";
import { useEffect, useState } from "react";
import { AGENT_LOGOS, AGENT_NAMES } from "./bridge";

export interface CodingRunCardProps {
  /** Bot slug. */
  bot: string;
  runId: string;
  /** Thread live store: `duckbot.coding-output` / `duckbot.coding-run` arrive here. */
  store: LiveStore | null;
  onOpenRun?: () => void;
}

/** Run status → Worked Trace state. `waiting` stays `working` with `Waiting for your approval`. */
export function codingTraceState(run: Pick<CodingRun, "status">): WorkedTraceState {
  switch (run.status) {
    case "succeeded":
      return "done";
    case "cancelled":
      return "stopped";
    case "failed":
    case "timed_out":
      return "failed";
    default:
      return "working";
  }
}

/** Steps for the trace: tool calls and status lines, newest last; the last one runs while active. */
export function codingSteps(run: Pick<CodingRun, "status">, output: CodingOutputChunk[]): WorkStep[] {
  const steps: WorkStep[] = [];
  for (const c of output) {
    if (c.type !== "tool_call" && c.type !== "status") continue;
    const label = (c.text ?? c.tool ?? "").split("\n")[0]!.trim().slice(0, 80);
    if (!label) continue;
    steps.push({ id: `${c.runId}:${c.seq}`, label, status: "done" });
  }
  const active = run.status === "starting" || run.status === "running" || run.status === "waiting";
  if (run.status === "waiting") steps.push({ id: "waiting", label: "Waiting for your approval", status: "running" });
  else if (active && steps.length > 0) steps[steps.length - 1] = { ...steps[steps.length - 1]!, status: "running" };
  else if (active) steps.push({ id: "starting", label: "Starting", status: "running" });
  else if (run.status === "cancelled" && steps.length > 0)
    steps[steps.length - 1] = { ...steps[steps.length - 1]!, status: "stopped" };
  else if ((run.status === "failed" || run.status === "timed_out") && steps.length > 0)
    steps[steps.length - 1] = { ...steps[steps.length - 1]!, status: "error" };
  return steps;
}

/** The last diff in the output (unified diff text) as one file and at most 12 lines. */
export function lastDiff(output: CodingOutputChunk[]): { file?: string; lines: DiffLine[] } | null {
  const chunk = [...output].reverse().find((c) => c.type === "diff" && c.text);
  if (!chunk?.text) return null;
  let file: string | undefined;
  const lines: DiffLine[] = [];
  for (const raw of chunk.text.split("\n")) {
    if (raw.startsWith("+++ ")) file = raw.slice(4).replace(/^b\//, "");
    else if (raw.startsWith("--- ") || raw.startsWith("diff ") || raw.startsWith("index ") || raw.startsWith("@@"))
      continue;
    else if (raw.startsWith("+")) lines.push({ kind: "added", text: raw });
    else if (raw.startsWith("-")) lines.push({ kind: "removed", text: raw });
    else if (raw.length > 0) lines.push({ kind: "context", text: raw });
  }
  return lines.length > 0 ? { file, lines: lines.slice(-12) } : null;
}

/** Lines kept in the card's output tail (the full log is on the Run page). */
export const OUTPUT_TAIL_LINES = 6;

/**
 * Newest output lines (`text` and `stderr`) for the card, at most `max`, each cut to 200 chars.
 * Live chunks arrive here first, so the card shows streamed output while the Run works (D3).
 */
export function outputTail(output: CodingOutputChunk[], max = OUTPUT_TAIL_LINES): string[] {
  const lines: string[] = [];
  for (const c of output) {
    if (c.type !== "text" && c.type !== "stderr") continue;
    for (const raw of (c.text ?? "").split("\n")) {
      const line = raw.trimEnd();
      if (line.trim()) lines.push(line.length > 200 ? `${line.slice(0, 200)}…` : line);
    }
  }
  return lines.slice(-max);
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * Coding Agent Run in chat (F4 running, F5 stopped, F7 waiting for an Approval). One Worked Trace
 * row with the agent logo (`Claude Code · Re-running tests · 1m 4s`), the last diff, and `Open
 * Run`. Without a diff, the newest output lines show instead (live, and after a reload).
 * Stop lives in the Composer (`useStopCodingRun`); the Approval card is the normal
 * Approval in the thread. Output comes from HTTP, then live from the Thread WS.
 */
export function CodingRunCard({ bot, runId, store, onOpenRun }: CodingRunCardProps) {
  const { run, output } = useLiveCodingRun(bot, runId, store);
  const state = run ? codingTraceState(run) : "working";
  const now = useNow(state === "working");
  if (!run || !run.agent) return null;
  const started = Date.parse(run.startedAt);
  const ended = run.endedAt ? Date.parse(run.endedAt) : now;
  const diff = lastDiff(output);
  return (
    <CodingAgentRun
      agent={{ name: AGENT_NAMES[run.agent], logo: AGENT_LOGOS[run.agent] }}
      state={state}
      steps={codingSteps(run, output)}
      elapsedMs={Math.max(0, ended - started)}
      file={diff?.file}
      diff={diff?.lines}
      output={outputTail(output)}
      onOpenRun={onOpenRun}
    />
  );
}

/** F5 bot line after a stop. */
export const RUN_STOPPED_COPY = "Stopped. Nothing was pushed, and the edit stays in its own worktree.";
