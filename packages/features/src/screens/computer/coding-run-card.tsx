import { useLiveCodingRun, usePlatform, type LiveStore } from "@duckbot/data";
import { PRIVATE_FOLDER, type CodingOutputChunk, type CodingRun } from "@duckbot/domain";
import {
  Box,
  Button,
  Text,
  CodingAgentRun,
  type CodingAgentRunProps,
  type DiffLine,
  type WorkStep,
  type WorkedTraceState,
} from "@duckbot/ui";
import { useEffect, useState } from "react";
import { RunOutputDialog } from "./run-output";
import { AGENT_LOGOS, AGENT_NAMES, displayPath } from "./bridge";

export interface CodingRunCardProps {
  /** Bot slug. */
  bot: string;
  runId: string;
  initialRun?: CodingRun;
  steps?: WorkStep[];
  mode?: "simple" | "advanced";
  /** See `CodingAgentRunProps`. */
  traceDisplay?: CodingAgentRunProps["traceDisplay"];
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
  if (!steps.length && (run.status === "failed" || run.status === "timed_out"))
    steps.push({ id: "start", label: "Start the agent", status: "error" });
  return steps;
}

/** `MacBook Pro · ~/Code/duckbot`, from the values that the server saved with the Run. */
export function codingPlace(run: Pick<CodingRun, "computerName" | "folder">): string {
  const folder = run.folder === PRIVATE_FOLDER ? "Private folder" : run.folder && displayPath(run.folder);
  return [run.computerName ?? "Computer not known", folder].filter(Boolean).join(" · ");
}

/** Codex reports changed files as JSON, without the text of the change. */
function changedFiles(text: string): DiffLine[] | null {
  if (!/^[[{]/.test(text)) return null;
  try {
    const parsed = JSON.parse(text) as { changes?: unknown } | unknown[];
    const changes = Array.isArray(parsed) ? parsed : parsed.changes;
    if (!Array.isArray(changes)) return null;
    return (changes as Array<{ path?: unknown; kind?: unknown } | null>).flatMap((c): DiffLine[] =>
      typeof c?.path !== "string"
        ? []
        : c.kind === "add"
          ? [{ kind: "added", text: `+ ${c.path}` }]
          : c.kind === "delete"
            ? [{ kind: "removed", text: `- ${c.path}` }]
            : [{ kind: "context", text: `  ${c.path}` }],
    );
  } catch {
    return null;
  }
}

/** The last diff in the output (unified diff text) as one file and at most 12 lines. */
export function lastDiff(output: CodingOutputChunk[]): { file?: string; lines: DiffLine[] } | null {
  const chunk = [...output].reverse().find((c) => c.type === "diff" && c.text);
  if (!chunk?.text) return null;
  const files = changedFiles(chunk.text);
  if (files) return files.length > 0 ? { lines: files.slice(-12) } : null;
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
      if (/responses_websocket|401 unauthorized|missing bearer/i.test(line)) continue;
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
 * row with the agent logo (`Claude Code · Re-running tests · 1m 4s`), the computer and folder, the
 * last diff, and `Open Run`. Without a diff, the newest output lines show instead (live, and after a reload).
 * Stop lives in the Composer (`useStopCodingRun`); the Approval card is the normal
 * Approval in the thread. Output comes from HTTP, then live from the Thread WS.
 */
export function CodingRunCard({
  bot,
  runId,
  store,
  onOpenRun,
  initialRun,
  steps = [],
  mode,
  traceDisplay,
}: CodingRunCardProps) {
  const { run: detail, output } = useLiveCodingRun(bot, runId, store);
  const run = detail ?? initialRun;
  const platform = usePlatform();
  const [showOutput, setShowOutput] = useState(false);
  const [review, setReview] = useState(false);
  const state = run ? codingTraceState(run) : "working";
  const now = useNow(state === "working");
  if (!run || !run.agent) return null;
  const started = Date.parse(run.startedAt);
  const ended = run.endedAt ? Date.parse(run.endedAt) : now;
  const diff = lastDiff(output);
  return (
    <>
      <CodingAgentRun
        agent={{ name: AGENT_NAMES[run.agent], logo: AGENT_LOGOS[run.agent] }}
        mode={mode}
        traceDisplay={traceDisplay}
        state={state === "done" && steps.some((s) => s.status === "error") ? "failed" : state}
        steps={[...steps, ...codingSteps(run, output)]}
        elapsedMs={Math.max(0, ended - started)}
        place={codingPlace(run)}
        file={diff?.file}
        diff={diff?.lines}
        output={state === "done" ? [] : outputTail(output)}
        onOpenRun={onOpenRun}
      />
      {platform.kind !== "mobile" ? (
        <Box className="flex flex-row">
          <Button size="sm" variant="outline" onClick={() => setShowOutput(true)}>
            See output
          </Button>
        </Box>
      ) : null}
      {showOutput ? (
        <RunOutputDialog bot={bot} runId={runId} store={store} onClose={() => setShowOutput(false)} />
      ) : null}
      {run.status === "succeeded" &&
      run.commit &&
      run.branch &&
      /^duckbot\/(task|run)_[a-zA-Z0-9_-]+$/.test(run.branch) ? (
        <Box className="flex flex-col items-start gap-2">
          <Button size="sm" variant="outline" onClick={() => setReview(!review)} aria-expanded={review}>
            Review changes
          </Button>
          {review ? (
            <Box className="flex flex-col gap-1 rounded-xl border p-3">
              <Text className="text-sm">In your project, review the changes before you apply them.</Text>
              <Text className="font-mono text-xs">{`git diff HEAD...${run.branch}`}</Text>
              <Text className="text-sm">To apply them to your current branch, use</Text>
              <Text className="font-mono text-xs">{`git merge --ff-only ${run.branch}`}</Text>
            </Box>
          ) : null}
        </Box>
      ) : null}
    </>
  );
}

/** F5 bot line after a stop. */
export const RUN_STOPPED_COPY = "Stopped. Nothing was pushed, and the edit stays in its own worktree.";
