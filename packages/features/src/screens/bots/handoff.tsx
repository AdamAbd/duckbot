import { useBots, useDelegationAction, useOpenHandoffs } from "@duckbot/data";
import type { MemberBot, SurfaceWork } from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Icon,
  WorkedTrace,
  toast,
  type DuckCharacter,
} from "@duckbot/ui";
import { Ellipsis } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { showError } from "../settings/parts";
import { botCharacter } from "./contacts";

/** One row for a Bot that works: the Bot, its work, and the time. The time runs on its own. */
export function ProgressRow({
  name,
  character,
  step,
  startedAt,
  menu,
}: {
  name: string;
  character: DuckCharacter;
  step: string | null;
  startedAt: string;
  menu?: ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Box className="flex min-h-8 flex-row items-center justify-between gap-2">
      <WorkedTrace
        className="min-w-0 flex-1"
        state="working"
        actor={{ kind: "bot", name, character }}
        steps={step ? [{ id: "step", label: step, status: "running" }] : []}
        elapsedMs={Math.max(0, now - Date.parse(startedAt))}
      />
      {menu}
    </Box>
  );
}

/** An open Handoff as the progress row shows it. */
export interface OpenHandoff {
  id: string;
  toBotId: string;
  toName: string;
  character: DuckCharacter;
  step: string | null;
  startedAt: string;
}

/**
 * Handoff Card (I2, I12): one progress row with `Pause` and `Reassign` in its `…` menu. `bot` is the slug of the
 * Bot that handed the work over. Groups and Channels also show its name (`fromName`), because more Bots speak there.
 */
export function HandoffRow({
  bot,
  fromName,
  handoff,
}: {
  bot: string;
  fromName?: string | undefined;
  handoff: OpenHandoff;
}) {
  const bots = useBots();
  const action = useDelegationAction(bot);
  const others = (bots.data ?? []).filter((b) => b.id !== handoff.toBotId && b.slug !== bot);
  const reassign = (slug: string) =>
    action.mutate(
      { id: handoff.id, action: "reassign", bot: slug },
      {
        onError: showError,
        onSuccess: ({ result }) => {
          if (result?.status === "refused") toast.error(result.message);
        },
      },
    );
  const step = !action.isPending ? handoff.step : action.variables.action === "pause" ? "Pausing…" : "Reassigning…";
  return (
    <ProgressRow
      name={fromName ? `${fromName} → ${handoff.toName}` : handoff.toName}
      character={handoff.character}
      step={step}
      startedAt={handoff.startedAt}
      menu={
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={action.isPending}
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={action.isPending}
                aria-label={`Handoff options for ${handoff.toName}`}
              >
                <Icon as={Ellipsis} />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => action.mutate({ id: handoff.id, action: "pause" }, { onError: showError })}
            >
              Pause
            </DropdownMenuItem>
            {others.length > 0 ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Reassign</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {others.map((b) => (
                    <DropdownMenuItem key={b.slug} onSelect={() => reassign(b.slug)}>
                      {b.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
}

/**
 * The open Handoffs that the members started in this Group or Channel. The result gives the rows of one thread of
 * the Bots (`group:<id>` or `channel:<id>:<thread>`), and an empty list adds no empty turn.
 */
export function useHandoffRows(
  members: readonly MemberBot[],
  working: readonly SurfaceWork[],
): (threadId: string) => ReactNode[] {
  const bots = useBots();
  const open = useOpenHandoffs(
    members.map((m) => m.slug),
    working.map((w) => w.runId).join(),
  );
  return (threadId) =>
    open
      .filter((d) => d.threadId === threadId)
      .map((d) => (
        <HandoffRow
          key={d.id}
          bot={d.from}
          fromName={members.find((m) => m.slug === d.from)?.name}
          handoff={{
            id: d.id,
            toBotId: d.toBotId,
            toName: d.toName,
            character: botCharacter(bots.data?.find((b) => b.id === d.toBotId)),
            step: d.status === "waiting" ? "Waiting for your approval" : d.task.trim().split("\n")[0]!.slice(0, 120),
            startedAt: d.createdAt,
          }}
        />
      ));
}
