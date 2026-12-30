import { useLiveCodingRun, useStopCodingRun, type LiveStore } from "@duckbot/data";
import { isCodingRunActive, type CodingOutputChunk } from "@duckbot/domain";
import { Box, Button, Dialog, DialogContent, DialogDescription, DialogTitle, Text } from "@duckbot/ui";
import { Fragment, useEffect, useRef } from "react";
import { useOneClick } from "./one-click";

const statusNames = {
  starting: "Starting",
  running: "Running",
  waiting: "Waiting for Approval",
  succeeded: "Succeeded",
  failed: "Failed",
  timed_out: "Timed out",
  cancelled: "Stopped",
};

function OutputRows({ rows }: { rows: CodingOutputChunk[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lastSeq = rows.at(-1)?.seq;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const track = () => {
      follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 24;
    };
    node.addEventListener("scroll", track);
    return () => node.removeEventListener("scroll", track);
  }, []);
  useEffect(() => {
    const node = ref.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [lastSeq]);
  return (
    <Box
      ref={ref}
      data-testid="run-output"
      role="region"
      aria-label="Run output"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto overscroll-contain bg-[#1b1b1b] p-6 text-white select-text"
    >
      {!rows.length ? <Text className="text-sm text-white/70">No output yet</Text> : null}
      {rows.map((row, i) => {
        const next = (rows[i - 1]?.seq ?? 0) + 1;
        return (
          <Fragment key={row.seq}>
            {next < row.seq ? (
              <Text className="my-2 border-y border-white/20 py-1 text-xs text-white/70">
                {next === row.seq - 1 ? `Row ${next} unavailable` : `Rows ${next}–${row.seq - 1} unavailable`}
              </Text>
            ) : null}
            <Text as="pre" className="min-h-6 text-sm leading-6 [overflow-wrap:anywhere]">
              {row.text ?? row.tool}
            </Text>
          </Fragment>
        );
      })}
    </Box>
  );
}

export function RunOutputDialog({
  bot,
  runId,
  store,
  onClose,
}: {
  bot: string;
  runId: string;
  store: LiveStore | null;
  onClose: () => void;
}) {
  const { run, output, error, refetch } = useLiveCodingRun(bot, runId, store, true);
  const stop = useStopCodingRun(bot);
  const send = useOneClick(stop);
  const updated = run?.endedAt ?? output.at(-1)?.at ?? run?.startedAt;
  const active = run && isCodingRunActive(run.status);
  return (
    <Dialog
      open
      onOpenChange={(open: boolean) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[min(960px,95vw)]">
        <Box className="px-6 py-3 pr-16">
          <DialogTitle>Output</DialogTitle>
          <DialogDescription className="truncate text-xs">{run?.title || run?.computerName || "Run"}</DialogDescription>
        </Box>
        <OutputRows rows={output} />
        <Box className="flex flex-row flex-wrap items-center justify-between gap-2 px-6 py-3">
          <Box role="status">
            {run ? (
              <Text className="text-sm">
                {statusNames[run.status]}
                {run.exitCode !== null ? ` · Exit ${run.exitCode}` : ""}
              </Text>
            ) : error ? null : (
              <Text>Loading output…</Text>
            )}
            {updated ? (
              <Text className="text-xs text-muted-foreground">Last update · {new Date(updated).toLocaleString()}</Text>
            ) : null}
          </Box>
          {error ? (
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry output
            </Button>
          ) : null}
          {active && (stop.error || stop.data?.stopped === false) ? (
            <Text className="text-sm text-destructive">Could not stop this Run.</Text>
          ) : null}
          {active ? (
            <Button size="sm" loading={stop.isPending} loadingLabel="Stopping…" onClick={() => send(runId)}>
              Stop
            </Button>
          ) : null}
        </Box>
      </DialogContent>
    </Dialog>
  );
}
