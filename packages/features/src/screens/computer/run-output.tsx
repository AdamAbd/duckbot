import { useBots, useLiveCodingRun, useStopCodingRun, type LiveStore } from "@duckbot/data";
import { isCodingRunActive, type CodingOutputChunk, type CodingRunDetail, type Bot } from "@duckbot/domain";
import { Box, Button, OutputScroll, OutputWindow, DuckAvatar, Text } from "@duckbot/ui";
import { useLandscape } from "../../navigation";
import { botCharacter } from "../bots/contacts";
import { Fragment, type ReactNode } from "react";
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

function GapMarkers({ gaps }: { gaps: CodingRunDetail["pendingGaps"] }) {
  return gaps?.map(({ from, to }) => (
    <Text key={from} className="my-2 border-y border-white/20 py-1 text-xs text-white/70">
      {from === to ? `Row ${from} unavailable` : `Rows ${from}–${to} unavailable`}
    </Text>
  ));
}

function OutputRows({
  rows,
  pendingGaps,
  removedRows,
}: {
  rows: CodingOutputChunk[];
  pendingGaps: CodingRunDetail["pendingGaps"];
  removedRows: number;
}) {
  return (
    <OutputScroll lastSeq={rows.at(-1)?.seq} pendingGaps={pendingGaps}>
      {removedRows ? (
        <Text className="mb-2 text-xs text-white/70">
          {removedRows === 1 ? "1 earlier row removed" : `${removedRows} earlier rows removed`}
        </Text>
      ) : null}
      {!rows.length && !pendingGaps?.length ? <Text className="text-sm text-white/70">No output yet</Text> : null}
      {rows.map((row) => {
        return (
          <Fragment key={row.seq}>
            <GapMarkers gaps={row.gapsBefore} />
            <Text as="pre" className="mb-2 min-h-5.5 text-sm leading-5.5 last:mb-0 [overflow-wrap:anywhere]">
              {row.text ?? row.tool}
            </Text>
          </Fragment>
        );
      })}
      <GapMarkers gaps={pendingGaps} />
    </OutputScroll>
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
  useLandscape();
  const { run, output, pendingGaps, removedRows, error, refetch } = useLiveCodingRun(bot, runId, store, true);
  const owner = useBots().data?.find((item) => item.slug === bot);
  const stop = useStopCodingRun(bot);
  const send = useOneClick(stop);
  const updated = run?.endedAt ?? output.at(-1)?.at ?? run?.startedAt;
  const active = run && isCodingRunActive(run.status);
  return (
    <ComputerWindow
      title="Output"
      owner={owner}
      label={bot}
      description={run?.title || run?.computerName || "Run"}
      onClose={onClose}
      status={
        <Box role="status" className="min-w-0 text-right">
          {run ? (
            <Text className="text-sm font-medium">
              {statusNames[run.status]}
              {run.exitCode !== null ? ` · Exit ${run.exitCode}` : ""}
            </Text>
          ) : error ? null : (
            <Text>Loading output…</Text>
          )}
          {updated ? <Text className="text-xs">Last update · {new Date(updated).toLocaleString()}</Text> : null}
        </Box>
      }
      actions={
        <>
          <Box>
            {error ? (
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry output
              </Button>
            ) : null}
            {active && (stop.error || stop.data?.stopped === false) ? (
              <Text className="text-sm text-destructive">Could not stop this Run.</Text>
            ) : null}
          </Box>
          <Box>
            {active ? (
              <Button
                size="action"
                className="min-w-[72px] rounded-full border-[3px] border-white px-4 shadow-lg"
                loading={stop.isPending}
                loadingLabel="Stopping…"
                onClick={() => send(runId)}
              >
                Stop
              </Button>
            ) : null}
          </Box>
        </>
      }
    >
      <OutputRows rows={output} pendingGaps={pendingGaps} removedRows={removedRows} />
    </ComputerWindow>
  );
}

export function ComputerWindow({
  title,
  owner,
  label,
  description,
  onClose,
  status,
  actions,
  children,
}: {
  title: "Computer" | "Output";
  owner: Bot | undefined;
  label: string;
  description: string;
  onClose: () => void;
  status?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <OutputWindow
      title={title}
      avatar={<DuckAvatar character={botCharacter(owner)} size={36} />}
      label={owner?.name ?? label}
      description={description}
      onClose={onClose}
      status={status}
      actions={actions}
    >
      {children}
    </OutputWindow>
  );
}
