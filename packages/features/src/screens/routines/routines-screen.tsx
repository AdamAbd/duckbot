import { ApiError, useRoutine, useRoutines, useRunRoutineNow } from "@duckbot/data";
import {
  lastRoutineRun,
  type AgendaItem,
  type Bot,
  type RoutineView,
  type RunNowStatus,
  type RunStatus,
  type TriggerView,
} from "@duckbot/domain";
import {
  AgendaRow,
  Alert,
  AlertDescription,
  Badge,
  Box,
  Button,
  DateRangePopover,
  DetailDialog,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FilterSelect,
  GroupHeader,
  Icon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  ListSection,
  NowLine,
  PageContent,
  PageHeader,
  Spinner,
  Text,
  TopBar,
  WeekStrip,
} from "@duckbot/ui";
import { CalendarDays, CircleAlert } from "lucide-react";
import { Fragment, useMemo, useRef } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { LoadFailure } from "../desk/load-failure";
import { useNavigation, useSearchUpdater } from "../../navigation";
import {
  addDays,
  characterOf,
  dayKey,
  hm,
  mondayOf,
  rangeLabel,
  shortDay,
  startOfLocalDay,
  useBotIndex,
  useTimezone,
} from "../desk/shared";

/**
 * `/routines` (lane E): a read-only week agenda (no create button: Routines and Triggers are made
 * and changed only by asking a Bot in chat), the now line, a date range popover, Triggers, and a
 * Routine detail (`?routine=<id>&rbot=<slug>`; a removed Routine opens its own page). Query: `?bot=&week=YYYY-MM-DD` (Monday).
 */

const APP_NAMES: Record<string, string> = {
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  github: "GitHub",
  slack: "Slack",
};

function appName(app: string): string {
  return APP_NAMES[app.toLowerCase()] ?? app.charAt(0).toUpperCase() + app.slice(1);
}

function isMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function RoutinesScreen() {
  useDocumentTitle("Routines");
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const tz = useTimezone();
  const bots = useBotIndex();
  const today = dayKey(new Date(), tz);
  const week = /^\d{4}-\d{2}-\d{2}$/.test(nav.search.week ?? "") ? mondayOf(nav.search.week!) : mondayOf(today);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(nav.search.day ?? "") ? nav.search.day! : undefined;
  const weekEnd = addDays(week, 6);
  const from = startOfLocalDay(week, tz).toISOString();
  const to = startOfLocalDay(addDays(week, 7), tz).toISOString();
  const botSlug = nav.search.bot;
  const data = useRoutines({ ...(botSlug ? { bot: botSlug } : {}), from, to });
  const agenda = data.data?.agenda ?? [];
  const triggers = data.data?.triggers ?? [];
  const routines = data.data?.routines ?? [];

  const byDay = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const item of agenda) {
      const key = dayKey(item.at, tz);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [agenda, tz]);

  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(week, i);
    const d = new Date(`${date}T12:00:00Z`);
    return {
      date,
      weekday: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(d),
      day: String(d.getUTCDate()),
      today: date === today,
      hasRoutines: (byDay.get(date)?.length ?? 0) > 0,
    };
  });
  // Agenda starts at the picked day, today in the current week, or the week start.
  const firstDay = selected ?? (today >= week && today <= weekEnd ? today : week);
  const shownDays = days.map((d) => d.date).filter((d) => (selected ? d === selected : d >= firstDay));

  const botOptions = [
    { value: "all", label: "All bots" },
    ...bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) })),
  ];
  const routineId = nav.search.routine ?? "";
  const routineBot = nav.search.rbot ?? "";
  const detail = useRoutine(routineBot, routineId);
  const empty = !data.isLoading && routines.length === 0 && triggers.length === 0;

  if (isMissing(detail.error))
    return (
      <AppPage active="routines" topBar={<TopBar />}>
        <PageContent>
          <PageHeader title="Routines" />
          <RoutineRemoved />
        </PageContent>
      </AppPage>
    );

  return (
    <AppPage active="routines" topBar={<TopBar />}>
      <PageContent>
        <PageHeader title="Routines" description="Your Bots do these on a schedule." />
        {data.isLoading ? (
          <Empty>
            <Spinner />
          </Empty>
        ) : (data.isError || data.isPaused) && empty ? (
          <LoadFailure subject="routines" onRetry={() => void data.refetch()} />
        ) : empty ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon as={CalendarDays} />
              </EmptyMedia>
              <EmptyTitle>No routines yet</EmptyTitle>
              <EmptyDescription>Ask any Bot in chat to do something on a schedule.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <WeekStrip
              days={days}
              rangeLabel={rangeLabel(week, weekEnd)}
              {...(selected ? { selectedDate: selected } : {})}
              onSelectDate={(date) => setSearch({ day: date === selected ? undefined : date })}
              onPrevious={() => setSearch({ week: addDays(week, -7), day: undefined })}
              onNext={() => setSearch({ week: addDays(week, 7), day: undefined })}
              filter={
                <FilterSelect
                  label="Bot"
                  options={botOptions}
                  value={botSlug ?? "all"}
                  onValueChange={(v) => setSearch({ bot: v === "all" ? undefined : v })}
                />
              }
              rangePopover={
                <DateRangePopover
                  from={new Date(`${week}T12:00:00Z`)}
                  to={new Date(`${weekEnd}T12:00:00Z`)}
                  onSelect={(r) => {
                    if (r.from) setSearch({ week: mondayOf(r.from.toISOString().slice(0, 10)), day: undefined });
                  }}
                />
              }
            />
            <Box className="flex flex-col gap-6">
              {shownDays.map((day) => (
                <AgendaDay key={day} day={day} today={today} items={byDay.get(day) ?? []} bots={bots.byId} tz={tz} />
              ))}
            </Box>
            {triggers.length > 0 ? <TriggerList triggers={triggers} bots={bots.byId} /> : null}
          </>
        )}
      </PageContent>
      {routineId && routineBot ? (
        <RoutineDetails key={`${routineBot}/${routineId}`} id={routineId} bot={routineBot} detail={detail} />
      ) : null}
    </AppPage>
  );
}

function dayHeader(day: string, today: string): { label: string; meta: string } {
  const [weekday = "", ...rest] = shortDay(day).split(" ");
  if (day === today) return { label: "Today", meta: shortDay(day) };
  if (day === addDays(today, 1)) return { label: "Tomorrow", meta: shortDay(day) };
  return { label: weekday, meta: rest.join(" ") };
}

function detailLine(item: AgendaItem, tz: string): string {
  const parts = [item.kind === "trigger" ? "Trigger" : item.cadence];
  if (item.state === "done" && item.doneAt) parts.push(`Done ${hm(item.doneAt, tz)}`);
  else if (item.state === "missed") parts.push("Missed");
  else if (item.state === "running") parts.push("Running");
  if (item.watches && item.state === "upcoming") parts.push("Only wakes on changes");
  return parts.filter(Boolean).join(" · ");
}

function AgendaDay({
  day,
  today,
  items,
  bots,
  tz,
}: {
  day: string;
  today: string;
  items: AgendaItem[];
  bots: Map<string, Bot>;
  tz: string;
}) {
  const setSearch = useSearchUpdater();
  const header = dayHeader(day, today);
  const now = new Date();
  const nowIndex = day === today ? items.findIndex((i) => new Date(i.at) > now) : -2;
  const nowLine = <NowLine label={`Now ${hm(now, tz)}`} />;
  return (
    <Box className="flex flex-col gap-2">
      <GroupHeader label={header.label} meta={header.meta} />
      {items.length === 0 ? <Text className="text-muted-foreground">Nothing planned</Text> : null}
      {items.map((item, index) => {
        const bot = bots.get(item.botId);
        return (
          <Fragment key={item.key}>
            {index === nowIndex ? nowLine : null}
            <AgendaRow
              time={hm(item.at, tz)}
              title={item.title}
              bot={bot?.name ?? "Your Bot"}
              character={characterOf(bot)}
              detail={detailLine(item, tz)}
              state={item.state === "done" ? "done" : "upcoming"}
              {...(item.kind === "routine" && bot
                ? { onSelect: () => setSearch({ routine: item.refId, rbot: bot.slug }) }
                : {})}
            />
          </Fragment>
        );
      })}
      {day === today && items.length > 0 && nowIndex === -1 ? nowLine : null}
    </Box>
  );
}

function TriggerList({ triggers, bots }: { triggers: TriggerView[]; bots: Map<string, Bot> }) {
  return (
    <Box className="flex flex-col gap-2">
      <GroupHeader label="Triggers" meta={String(triggers.length)} />
      {triggers.map((t) => (
        <Item key={t.id} variant="outline" size="sm">
          <ItemContent>
            <ItemTitle>{t.title || `${appName(t.app)} · ${t.event}`}</ItemTitle>
            <ItemDescription>{`${bots.get(t.botId)?.name ?? "Your Bot"} · ${appName(t.app)}`}</ItemDescription>
          </ItemContent>
          {t.status === "paused" ? (
            <ItemActions>
              <Badge variant="secondary">Paused</Badge>
            </ItemActions>
          ) : null}
        </Item>
      ))}
      <Text className="text-xs text-muted-foreground">To change a Trigger, ask its Bot in chat.</Text>
    </Box>
  );
}

// ------------------------------------------------------------ Routine details

export function routineClosePatch(missing: boolean) {
  return { routine: undefined, rbot: undefined, ...(missing ? { week: undefined, day: undefined } : {}) };
}

/** `Every weekday at 09:00 · Asia/Jakarta`. The time is left out when the Routine has more than one. */
function scheduleLine(r: RoutineView): string {
  const [, minute, hour] = /^(\d+)\s+(\d+)\s/.exec(r.schedule) ?? [];
  const at = minute && hour ? ` at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}` : "";
  return `${r.cadence}${at} · ${r.timezone}`;
}

/** `Wednesday, 09:00` when the day is less than a week away, else `Wed 16 Dec, 09:00`. */
function runTime(iso: string, tz: string): string {
  const day = dayKey(iso, tz);
  const today = dayKey(new Date(), tz);
  const near = day > addDays(today, -7) && day < addDays(today, 7);
  const label = near
    ? new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long" }).format(new Date(iso))
    : shortDay(day);
  return `${label}, ${hm(iso, tz)}`;
}

const RUN_RESULTS: Record<RunStatus, string> = {
  queued: "Waiting to start",
  running: "Running",
  waiting: "Needs your Approval",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  missed: "Missed",
};

const REFUSALS: Record<Exclude<RunNowStatus, "started">, string> = {
  "already-running": "This Routine is already running.",
  "run-limit": "This Bot reached its Run Limit for today. It can run again after midnight.",
  "desktop-offline": "Your Desktop is offline and no Computer is available.",
  "computer-unavailable": "Your Computer is not available.",
  "no-executor": "No Desktop or Computer is available.",
};

function RoutineRemoved() {
  const setSearch = useSearchUpdater();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon as={CircleAlert} />
        </EmptyMedia>
        <EmptyTitle>Routine no longer available</EmptyTitle>
        <EmptyDescription>This Routine is no longer on your schedule.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => setSearch(routineClosePatch(true))}>Back to routines</Button>
      </EmptyContent>
    </Empty>
  );
}

function RoutineDetails({ id, bot, detail }: { id: string; bot: string; detail: ReturnType<typeof useRoutine> }) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const tz = useTimezone();
  const runNow = useRunRoutineNow(bot);
  // `isPending` arrives after a render. The ref also stops a second click before that render.
  const sending = useRef(false);
  const close = () => setSearch(routineClosePatch(false));
  const start = () => {
    if (sending.current) return;
    sending.current = true;
    runNow.mutate(id, {
      onSuccess: ({ status }) => (status === "started" ? close() : undefined),
      // The answer can be lost after the Run started, or the Routine can be gone: load both again.
      onError: () => void detail.refetch(),
      onSettled: () => {
        sending.current = false;
      },
    });
  };
  const r = detail.data?.routine;
  // The schedule line has the time zone of the Routine. Runs show the local time of the User.
  const local = (iso: string) => `${runTime(iso, tz)}${r && r.timezone !== tz ? " your time" : ""}`;
  const last = detail.data ? lastRoutineRun(detail.data) : null;
  const answer = runNow.data?.status;
  const problem = runNow.isError
    ? "Could not confirm that the Run started. Check Last Run before you try again."
    : answer && answer !== "started"
      ? REFUSALS[answer]
      : null;
  return (
    <DetailDialog
      open
      onOpenChange={(open) => (!open ? close() : undefined)}
      title={r?.title ?? "Routine"}
      {...(r ? { description: scheduleLine(r) } : {})}
      {...(r
        ? {
            primaryAction: (
              <Button loading={runNow.isPending} loadingLabel="Starting…" onClick={start}>
                Run now
              </Button>
            ),
            secondaryAction: (
              <Button variant="outline" onClick={() => nav.navigate(`/chat/${bot}`)}>
                Open chat
              </Button>
            ),
          }
        : {})}
    >
      {detail.isLoading ? (
        <Spinner />
      ) : !r ? (
        <LoadFailure subject="this Routine" onRetry={() => void detail.refetch()} />
      ) : (
        <>
          <ListSection
            items={[
              {
                id: "next",
                title: "Next Run",
                description: r.status === "paused" ? "Paused" : r.nextRunAt ? local(r.nextRunAt) : "None",
              },
              {
                id: "last",
                title: "Last Run",
                description: last ? `${local(last.at)} · ${RUN_RESULTS[last.status]}` : "None yet",
              },
            ]}
          />
          {problem ? (
            <Alert>
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          ) : null}
        </>
      )}
    </DetailDialog>
  );
}
