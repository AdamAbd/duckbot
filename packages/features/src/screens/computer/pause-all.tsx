import { usePauseAll, type BridgePauseAllResult } from "@duckbot/data";
import { ActionDialog, Button, Icon, ListSection, toast } from "@duckbot/ui";
import { useMutation } from "@tanstack/react-query";
import { CirclePause } from "lucide-react";
import { useState } from "react";
import { listNames } from "../list-names";
import { useBridge, useBridgeSessions } from "./bridge";
import { useOneClick } from "./one-click";

/** The answer of the server (web, mobile), or of the Desktop app, which also stops its own Runs. */
export type PauseResult = Partial<BridgePauseAllResult> & { stopped?: number };

const runs = (n: number) => (n === 1 ? "1 Run stopped" : `${n} Runs stopped`);

/** What stopped, and what did not. Never says that all Runs paused when a part did not answer. */
export function pauseResultMessage(result: PauseResult = {}): { title: string; description?: string; done: boolean } {
  const { stopped, stoppedRuns, server = "ok", computersNotAnswered = [], botsNotAnswered = [] } = result;
  if (server !== "ok") {
    const n = stoppedRuns?.length ?? 0;
    return {
      title: n === 0 ? "No Runs on this Desktop." : `${runs(n)} on this Desktop.`,
      description:
        server === "signed_out"
          ? "Cloud Runs were not paused. Sign in to pause them."
          : "Cloud Runs were not paused. Duck Bot did not answer.",
      done: false,
    };
  }
  const missed = [
    computersNotAnswered.length > 0
      ? `${listNames(computersNotAnswered)} did not answer. Runs there can still be active.`
      : "",
    botsNotAnswered.length > 0 ? `${listNames(botsNotAnswered)} did not answer. Those Runs were not paused.` : "",
  ].filter(Boolean);
  if (missed.length > 0) return { title: "Some Runs did not stop.", description: missed.join(" "), done: false };
  const count = stopped ?? stoppedRuns?.length;
  if (count === undefined) return { title: "All Runs paused.", done: true };
  // The Desktop app counts only its own Runs.
  const where = stopped === undefined ? " on this Desktop" : "";
  return {
    title: "All Runs paused.",
    description: count === 0 ? `No Runs were active${where}.` : `${runs(count)}${where}.`,
    done: true,
  };
}

/** The result as a toast. A result with a problem stays longer. */
export function showPauseResult(result: PauseResult | undefined): void {
  const { title, description, done } = pauseResultMessage(result);
  if (done) toast(title, { description });
  else toast.warning(title, { description, duration: 15_000 });
}

/**
 * `Pause all Runs` on each Surface. The Desktop app uses its tray command: it stops the local Runs also
 * without a connection, and `DesktopEffects` shows the result.
 */
export function PauseAllRuns({ compact = false }: { compact?: boolean } = {}) {
  const bridge = useBridge()?.bridge ?? null;
  const local = useBridgeSessions(bridge).length;
  const cloud = usePauseAll(showPauseResult);
  const desktop = useMutation({ mutationFn: () => bridge!.stopAll(), networkMode: "always" });
  const [open, setOpen] = useState(false);
  const pause = bridge ? desktop : cloud;
  const sendCloud = useOneClick<void, PauseResult>(cloud);
  const sendDesktop = useOneClick<void, PauseResult>(desktop);
  return (
    <>
      {compact && !local ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-muted-foreground"
          onClick={() => {
            pause.reset();
            setOpen(true);
          }}
        >
          <Icon as={CirclePause} className="size-4" />
          Pause all Runs
        </Button>
      ) : (
        <ListSection
          items={[
            {
              id: "pause-all",
              media: <Icon as={CirclePause} className="size-4" />,
              title: "Active Runs",
              description:
                local > 0
                  ? local === 1
                    ? "1 Run on this Desktop"
                    : `${local} Runs on this Desktop`
                  : "In the cloud and on your computers",
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    pause.reset();
                    setOpen(true);
                  }}
                >
                  Pause all Runs
                </Button>
              ),
            },
          ]}
        />
      )}
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Pause all Runs?"
        description="Active Runs of all Bots stop now, in the cloud and on your computers. Stopped work does not start again by itself. Routines still start at their next time."
        error={pause.error ? "Duck Bot did not answer. Runs can still be active. Try again." : null}
        primaryAction={{
          label: "Pause all Runs",
          loading: pause.isPending,
          loadingLabel: "Pausing…",
          onAction: () => {
            (bridge ? sendDesktop : sendCloud)(undefined, () => setOpen(false));
          },
        }}
      />
    </>
  );
}
