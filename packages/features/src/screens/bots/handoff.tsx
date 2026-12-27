import { useBots, useDelegationAction, useDelegations } from "@duckbot/data";
import type { Delegation } from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ThreadCard,
  toast,
} from "@duckbot/ui";

/**
 * Visible Handoff (I2, Design Backlog: Handoff Card `Pause`/`Reassign`). While a delegated Bot
 * works, the delegating chat shows one small card per open Handoff above the Composer. The steps
 * of the delegated work show in the Worked Trace of the thread (turn `actor`).
 */

const OPEN: ReadonlyArray<Delegation["status"]> = ["working", "waiting"];

export function useOpenHandoffs(bot: string): Delegation[] {
  const list = useDelegations(bot, { refetchInterval: 4000 });
  return (list.data ?? []).filter((d) => OPEN.includes(d.status));
}

function firstLine(text: string): string {
  const line = text.split("\n")[0]!.trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

function HandoffCard({ bot, delegation }: { bot: string; delegation: Delegation }) {
  const bots = useBots();
  const action = useDelegationAction(bot);
  const others = (bots.data ?? []).filter((b) => b.id !== delegation.toBotId && b.slug !== bot);
  const waits = action.isPending ? action.variables.action : null;
  const onError = () => toast.error("Couldn't change this handoff. Try again.");
  return (
    <ThreadCard
      meta={delegation.status === "waiting" ? `${delegation.toName} · Needs you` : `${delegation.toName} · Working`}
      title={delegation.kind === "message" ? `Message to ${delegation.toName}` : `Handed to ${delegation.toName}`}
      description={firstLine(delegation.task)}
      footer={
        <Box className="flex flex-row gap-2">
          {others.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={action.isPending}
                render={
                  <Button
                    size="sm"
                    disabled={action.isPending}
                    loading={waits === "reassign"}
                    loadingLabel="Reassigning…"
                  >
                    Reassign
                  </Button>
                }
              />
              <DropdownMenuContent align="start">
                {others.map((b) => (
                  <DropdownMenuItem
                    key={b.slug}
                    onSelect={() => action.mutate({ id: delegation.id, action: "reassign", bot: b.slug }, { onError })}
                  >
                    {b.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={action.isPending}
            loading={waits === "pause"}
            loadingLabel="Pausing…"
            onClick={() => action.mutate({ id: delegation.id, action: "pause" }, { onError })}
          >
            Pause
          </Button>
        </Box>
      }
    />
  );
}

/** Open Handoffs of `bot`, newest first. Renders nothing when none is open. */
export function HandoffDock({ bot }: { bot: string }) {
  const open = useOpenHandoffs(bot);
  if (open.length === 0) return null;
  return (
    <Box className="flex flex-col gap-2">
      {open.slice(0, 2).map((d) => (
        <HandoffCard key={d.id} bot={bot} delegation={d} />
      ))}
    </Box>
  );
}
