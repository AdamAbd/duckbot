import { ApiError, useRoutine } from "@duckbot/data";
import {
  nextFireTime,
  offsetAt,
  routineIdOfApproval,
  selectedRoutineTime,
  type RoutineCard,
  type RoutineTime,
} from "@duckbot/domain";
import { Badge, Box, ChoiceListCard, Text, ThreadCard } from "@duckbot/ui";
import { useState, type ReactNode } from "react";
import { useNavigation } from "../../navigation";
import { dayKey, hm, shortDay } from "../desk/shared";
import { scheduleText } from "./thread-model";

/** `Mon 29 Mar, 08:00 · Europe/Berlin (GMT+2)`: the local time of the Routine and its offset at that time. */
function localTime(at: Date, timeZone: string): string {
  const minutes = Math.round(offsetAt(at.getTime(), timeZone) / 60_000);
  const rest = Math.abs(minutes) % 60;
  const hours = Math.floor(Math.abs(minutes) / 60);
  const offset = `GMT${minutes < 0 ? "-" : "+"}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
  return `${shortDay(dayKey(at, timeZone))}, ${hm(at, timeZone)} · ${timeZone} (${offset})`;
}

function nextRunText(time: Pick<RoutineTime, "schedule" | "timezone">, now: number): string {
  const next = nextFireTime(time.schedule, time.timezone, new Date(now));
  return next ? `Next Run: ${localTime(next, time.timezone)}` : "Next Run: none";
}

/** The values that do not depend on the selected time, never cut. */
function Values({ card }: { card: Pick<RoutineCard, "execution" | "watchUrl"> }) {
  return (
    <>
      <Text className="text-muted-foreground">{`Runs on: ${card.execution.charAt(0).toUpperCase()}${card.execution.slice(1)}`}</Text>
      {card.watchUrl ? (
        <Text className="text-muted-foreground">{`Only runs when this page changes: ${card.watchUrl}`}</Text>
      ) : null}
    </>
  );
}

/**
 * New Routine from chat (E2). All values come from the server Approval, never from Model text. The
 * card sends only the position of the selected time, and the server saves the Routine.
 */
export function NewRoutineCard({
  card,
  meta,
  expired,
  busy,
  error,
  now,
  onCreate,
  onCancel,
}: {
  card: RoutineCard;
  /** Desk: the header of a Desk card. */
  meta?: ReactNode;
  expired: boolean;
  busy: "approving" | "denying" | null;
  error: string | null;
  now: number;
  onCreate: (choice: number) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState(() => selectedRoutineTime(card));
  const time = card.choices[selected] ?? card.choices[0]!;
  const zones = new Set(card.choices.map((c) => c.timezone));
  if (expired)
    return (
      <ThreadCard
        title={card.title}
        description="No answer in 24 hours, so no Routine was created."
        headerAside={<Badge variant="secondary">Expired</Badge>}
      />
    );
  return (
    <ChoiceListCard
      meta={meta}
      title={card.title}
      description={card.prompt}
      choices={card.choices.map((c, i) => ({
        id: String(i),
        label: `${scheduleText(c.schedule)}${zones.size > 1 ? ` · ${c.timezone}` : ""}`,
        ...(c.note ? { description: c.note } : {}),
      }))}
      value={String(selected)}
      onValueChange={(id) => setSelected(Number(id))}
      {...(busy ? { busyLabel: busy === "approving" ? "Creating…" : "Closing…" } : {})}
      secondaryAction={{ label: "Not now", onAction: onCancel }}
      primaryAction={{ label: "Create routine", onAction: () => onCreate(selected) }}
    >
      <Box className="flex flex-col gap-1">
        <Box role="status">
          <Text>{nextRunText(time, now)}</Text>
        </Box>
        <Values card={card} />
      </Box>
      {error ? (
        <Box role="alert">
          <Text className="text-destructive">{error}</Text>
        </Box>
      ) : null}
    </ChoiceListCard>
  );
}

/** The card after `Create routine`: the Routine as the server has it now, also after a reload. */
export function CreatedRoutineCard({ bot, approvalId, card }: { bot: string; approvalId: string; card: RoutineCard }) {
  const nav = useNavigation();
  const id = routineIdOfApproval(approvalId);
  const detail = useRoutine(bot, id);
  if (detail.error instanceof ApiError && detail.error.status === 404)
    return <ThreadCard title={card.title} description="This Routine is no longer available." />;
  const routine = detail.data?.routine;
  // Until the Routine loads, the card can still have the first proposal: do not show its time.
  const shown = routine ?? (detail.isError ? card : null);
  return (
    <ThreadCard
      meta="Routine created"
      title={routine?.title ?? card.title}
      {...(shown ? { description: `${scheduleText(shown.schedule)} · ${shown.timezone}` } : {})}
      secondaryAction={{ label: "Open routine", onAction: () => nav.navigate(`/routines?routine=${id}&rbot=${bot}`) }}
    >
      {routine ? (
        <Box className="flex flex-col gap-1 [overflow-wrap:anywhere]">
          <Text>
            {routine.status === "paused"
              ? "Paused"
              : routine.nextRunAt
                ? `Next Run: ${localTime(new Date(routine.nextRunAt), routine.timezone)}`
                : "Next Run: none"}
          </Text>
          <Values card={{ execution: routine.execution, watchUrl: routine.watch?.target }} />
        </Box>
      ) : null}
    </ThreadCard>
  );
}
