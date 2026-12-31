import { useBots, useLiveCodingRun, useStopCodingRun, type LiveStore } from "@duckbot/data";
import { isCodingRunActive, type CodingOutputChunk, type CodingRunDetail, type Bot } from "@duckbot/domain";
import {
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DuckAvatar,
  Icon,
  Text,
} from "@duckbot/ui";
import { Minimize2 } from "lucide-react";
import { botCharacter } from "../bots/contacts";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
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
  }, [lastSeq, pendingGaps]);
  return (
    <Box
      ref={ref}
      data-testid="run-output"
      role="region"
      aria-label="Run output"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto overscroll-contain bg-[#1b1b1b] p-6 text-white select-text"
    >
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
            <Text as="pre" className="min-h-7.5 text-sm leading-7.5 [overflow-wrap:anywhere]">
              {row.text ?? row.tool}
            </Text>
          </Fragment>
        );
      })}
      <GapMarkers gaps={pendingGaps} />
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
    <Dialog
      open
      onOpenChange={(open: boolean) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh w-screen max-w-none flex-col gap-4 rounded-none bg-[#d4d3ce] p-3 sm:max-w-none sm:gap-5 sm:px-6 sm:py-5 dark:bg-background [@media(orientation:landscape)and(max-height:500px)]:gap-3 [@media(orientation:landscape)and(max-height:500px)]:py-4"
      >
        <Box className="flex shrink-0 flex-row items-center justify-between gap-3 [@media(orientation:landscape)and(max-height:500px)]:absolute [@media(orientation:landscape)and(max-height:500px)]:bottom-3 [@media(orientation:landscape)and(max-height:500px)]:left-4 [@media(orientation:landscape)and(max-height:500px)]:max-w-[35%]">
          <Box className="flex h-12 min-w-0 max-w-[60%] [@media(orientation:landscape)and(max-height:500px)]:sr-only flex-row items-center gap-2 rounded-full bg-popover pr-4 pl-2 shadow-sm">
            <DuckAvatar character={botCharacter(owner)} size={32} />
            <Box className="min-w-0">
              <Text className="truncate text-sm font-medium">{owner?.name ?? label}</Text>
              <DialogDescription className="truncate text-xs">{description}</DialogDescription>
            </Box>
          </Box>
          {status}
        </Box>
        <Box className="flex min-h-0 w-full max-w-[960px] [@media(orientation:landscape)and(max-height:500px)]:max-w-[620px] flex-1 flex-col self-center overflow-hidden rounded-xl bg-muted shadow-xl">
          <Box className="relative flex h-9 shrink-0 flex-row items-center justify-center">
            <Box className="absolute left-3.5 flex flex-row gap-1">
              <Box className="size-2.5 rounded-full bg-foreground/20" />
              <Box className="size-2.5 rounded-full bg-foreground/20" />
              <Box className="size-2.5 rounded-full bg-foreground/20" />
            </Box>
            <DialogTitle className="text-muted-foreground">{title}</DialogTitle>
          </Box>
          {children}
        </Box>
        <Box className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 sm:pt-2 sm:pb-1 [@media(orientation:landscape)and(max-height:500px)]:py-0">
          {actions}
          <Button
            variant="outline"
            size="icon"
            className="size-11 justify-self-end rounded-full shadow-lg"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon as={Minimize2} />
            <Text as="span" className="sr-only">
              Close
            </Text>
          </Button>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
