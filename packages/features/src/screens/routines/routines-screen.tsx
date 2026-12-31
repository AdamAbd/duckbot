import { ApiError, useReviewRoutine, useRoutine, useRoutines, useRunRoutineNow } from "@duckbot/data";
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
  ActionDialog,
  AgendaRow,
  AgendaSection,
  Alert,
  AlertDescription,
  Badge,
  Box,
  Button,
  DateRangePopover,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  DuckAvatar,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Icon,
  NowLine,
  PageContent,
  Spinner,
  Text,
  TopBar,
  WeekStrip,
} from "@duckbot/ui";
import { CalendarDays, ListFilter, X } from "lucide-react";
import { Fragment, useMemo, useRef } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { LoadFailure } from "../desk/load-failure";
import { ItemRemoved, PageFailure } from "../desk/page-recovery";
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
 * `/routines`: a read-only week agenda with one card for each day, then `Paused` and `Triggers`. The
 * User makes and changes Routines and Triggers only in chat, so the page has no button for that.
 * Query: `?bot=&week=YYYY-MM-DD&day=YYYY-MM-DD` (`week` is a Monday). `?routine=<id>&rbot=<slug>`
 * opens the details, and a removed Routine opens its own page.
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

/** A real date from the URL, else `undefined`. */
function validDay(value: string | undefined): string | undefined {
  if (!value || !/^[12]\d{3}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

/** The calendar gives dates in the time zone of the device. */
function deviceDay(date: Date): string {
  return dayKey(date, Intl.DateTimeFormat().resolvedOptions().timeZone);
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
  const day = validDay(nav.search.day);
  const week = mondayOf(validDay(nav.search.week) ?? day ?? today);
  const weekEnd = addDays(week, 6);
  const selected = day && day >= week && day <= weekEnd ? day : undefined;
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

  const routineId = nav.search.routine ?? "";
  const routineBot = nav.search.rbot ?? "";
  const detail = useRoutine(routineBot, routineId);
  const paused = routines.filter((r) => r.status === "paused");
  const hasContent = routines.length > 0 || triggers.length > 0;
  const failed = data.isError || data.isPaused;
  const failure = (
    <PageFailure
      subject="routines"
      description={`${data.isPaused ? "You are offline." : "Your schedule is unavailable."} Your Routines can still run.`}
      onRetry={() => data.refetch()}
    />
  );
  // A week or a day that the User selected stays on the page while it loads and after an error.
  const showStrip = hasContent || (!data.data && Boolean(nav.search.week || selected));

  if (isMissing(detail.error))
    return (
      <AppPage active="routines" topBar={<TopBar title="Routines" />}>
        <PageContent className="min-h-full">
          <RoutineRemoved />
        </PageContent>
      </AppPage>
    );

  return (
    <AppPage
      active="routines"
      topBar={
        <TopBar
          title="Routines"
          actions={<BotFilter bots={bots.list} value={botSlug} onChange={(bot) => setSearch({ bot })} />}
        />
      }
    >
      <PageContent className={!showStrip && !botSlug && data.data && !failed ? "min-h-full pb-10" : "min-h-full"}>
        {botSlug ? (
          <FilterPill slug={botSlug} bot={bots.bySlug.get(botSlug)} onRemove={() => setSearch({ bot: undefined })} />
        ) : null}
        {showStrip ? (
          <WeekStrip
            days={days}
            rangeLabel={rangeLabel(week, weekEnd)}
            {...(selected ? { selectedDate: selected } : {})}
            onSelectDate={(date) => setSearch({ week, day: date === selected ? undefined : date })}
            onPrevious={() => setSearch({ week: addDays(week, -7), day: undefined })}
            onNext={() => setSearch({ week: addDays(week, 7), day: undefined })}
            rangePopover={
              <DateRangePopover
                from={new Date(`${week}T12:00:00`)}
                to={new Date(`${weekEnd}T12:00:00`)}
                onSelect={(r) => {
                  // The calendar moves one end of the range to the selected day.
                  const end = r.to && deviceDay(r.to);
                  const picked = end && end !== weekEnd ? end : r.from && deviceDay(r.from);
                  if (picked) setSearch({ week: mondayOf(picked), day: undefined });
                }}
              />
            }
          />
        ) : null}
        {hasContent ? (
          <>
            {failed ? failure : null}
            {shownDays.map((day) => (
              <AgendaDay key={day} day={day} today={today} items={byDay.get(day) ?? []} bots={bots.byId} tz={tz} />
            ))}
            {paused.length > 0 ? <PausedList routines={paused} bots={bots.byId} tz={tz} /> : null}
            {triggers.length > 0 ? <TriggerList triggers={triggers} bots={bots.byId} /> : null}
          </>
        ) : failed ? (
          failure
        ) : data.data ? (
          <NoRoutines {...(botSlug ? { bot: bots.bySlug.get(botSlug)?.name ?? botSlug } : {})} />
        ) : (
          <Empty>
            <Spinner />
          </Empty>
        )}
      </PageContent>
      {routineId && routineBot ? (
        <RoutineDetails key={`${routineBot}/${routineId}`} id={routineId} bot={routineBot} detail={detail} />
      ) : null}
    </AppPage>
  );
}

function BotFilter({
  bots,
  value,
  onChange,
}: {
  bots: Bot[];
  value: string | undefined;
  onChange: (slug: string | undefined) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label="Filter by Bot">
            <Icon as={ListFilter} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-[200px]">
        <DropdownMenuRadioGroup
          value={value ?? "all"}
          onValueChange={(v: string) => onChange(v === "all" ? undefined : v)}
        >
          <DropdownMenuRadioItem value="all">All bots</DropdownMenuRadioItem>
          {bots.map((b) => (
            <DropdownMenuRadioItem key={b.slug} value={b.slug}>
              <DuckAvatar character={characterOf(b)} size={16} />
              {b.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The active filter. A Bot that does not exist shows its slug, so the User can always remove it. */
function FilterPill({ slug, bot, onRemove }: { slug: string; bot: Bot | undefined; onRemove: () => void }) {
  const name = bot?.name ?? slug;
  return (
    <Box className="flex flex-row">
      <Button variant="outline" aria-label={`Remove filter: ${name}`} onClick={onRemove}>
        {bot ? <DuckAvatar character={characterOf(bot)} size={16} /> : null}
        {name}
        <Icon as={X} />
      </Button>
    </Box>
  );
}

function NoRoutines({ bot }: { bot?: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon as={CalendarDays} />
        </EmptyMedia>
        <EmptyTitle>{bot ? `No routines for ${bot}` : "No routines yet"}</EmptyTitle>
        <EmptyDescription>{`Ask ${bot ? "this" : "any"} Bot in chat to do something on a schedule.`}</EmptyDescription>
      </EmptyHeader>
    </Empty>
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
  else if (item.state === "failed") parts.push(item.stopped ? "Stopped" : "Failed");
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
  if (items.length === 0) return <AgendaSection label={header.label} meta={header.meta} hint="Nothing planned" />;
  return (
    <AgendaSection label={header.label} meta={header.meta}>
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
              separator={index > 0 && index !== nowIndex}
              {...(item.kind === "routine" && bot
                ? { onSelect: () => setSearch({ routine: item.refId, rbot: bot.slug }) }
                : {})}
            />
          </Fragment>
        );
      })}
      {nowIndex === -1 ? nowLine : null}
    </AgendaSection>
  );
}

function PausedList({ routines, bots, tz }: { routines: RoutineView[]; bots: Map<string, Bot>; tz: string }) {
  const setSearch = useSearchUpdater();
  return (
    <AgendaSection label="Paused" count={routines.length} hint="To resume a Routine, ask its Bot in chat.">
      {routines.map((r, index) => {
        const bot = bots.get(r.botId);
        return (
          <AgendaRow
            key={r.id}
            title={r.title}
            bot={bot?.name ?? "Your Bot"}
            character={characterOf(bot)}
            detail={r.timezone === tz ? cadenceLine(r) : scheduleLine(r)}
            separator={index > 0}
            {...(bot ? { onSelect: () => setSearch({ routine: r.id, rbot: bot.slug }) } : {})}
          />
        );
      })}
    </AgendaSection>
  );
}

function TriggerList({ triggers, bots }: { triggers: TriggerView[]; bots: Map<string, Bot> }) {
  return (
    <AgendaSection label="Triggers" count={triggers.length} hint="To change a Trigger, ask its Bot in chat.">
      {triggers.map((t, index) => {
        const bot = bots.get(t.botId);
        return (
          <AgendaRow
            key={t.id}
            title={t.title || `${appName(t.app)} · ${t.event}`}
            bot={bot?.name ?? "Your Bot"}
            character={characterOf(bot)}
            detail={appName(t.app)}
            separator={index > 0}
            {...(t.status === "paused" ? { status: <Badge variant="secondary">Paused</Badge> } : {})}
          />
        );
      })}
    </AgendaSection>
  );
}

// ------------------------------------------------------------ Routine details

export function routineClosePatch(missing: boolean) {
  return { routine: undefined, rbot: undefined, ...(missing ? { week: undefined, day: undefined } : {}) };
}

/** `Every weekday at 09:00`. The time is left out when the Routine has more than one. */
function cadenceLine(r: RoutineView): string {
  const [, minute, hour] = /^(\d+)\s+(\d+)\s/.exec(r.schedule) ?? [];
  const at = minute && hour ? ` at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}` : "";
  return `${r.cadence}${at}`;
}

/** `Every weekday at 09:00 · Asia/Jakarta`. */
function scheduleLine(r: RoutineView): string {
  return `${cadenceLine(r)} · ${r.timezone}`;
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
  paused: "This Bot is paused. Turn off the pause in its Policy.",
  "already-running": "This Routine is already running.",
  "run-limit": "This Bot reached its Run Limit for today. It can run again after midnight.",
  "desktop-offline": "Your Desktop is offline and no Computer is available.",
  "computer-unavailable": "Your Computer is not available.",
  "no-executor": "No Desktop or Computer is available.",
};

function RoutineRemoved() {
  const setSearch = useSearchUpdater();
  return (
    <ItemRemoved
      item="Routine"
      description="This Routine is no longer on your schedule."
      backLabel="Back to routines"
      onBack={() => setSearch(routineClosePatch(true))}
    />
  );
}

function RoutineDetails({ id, bot, detail }: { id: string; bot: string; detail: ReturnType<typeof useRoutine> }) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const tz = useTimezone();
  const runNow = useRunRoutineNow(bot);
  const review = useReviewRoutine(bot, id);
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
    <ActionDialog
      wide
      open
      onOpenChange={(open) => (!open ? close() : undefined)}
      title={r?.title ?? "Routine"}
      {...(r ? { description: scheduleLine(r) } : {})}
      {...(r
        ? {
            primaryAction: r.reviewRequired
              ? {
                  label: "Approve prompt",
                  loading: review.isPending,
                  loadingLabel: "Saving…",
                  onAction: () => review.mutate(r.prompt, { onSuccess: close, onError: () => void detail.refetch() }),
                }
              : {
                  label: "Run now",
                  loading: runNow.isPending,
                  loadingLabel: "Starting…",
                  onAction: start,
                },
            secondaryAction: { label: "Open chat", onAction: () => nav.navigate(`/chat/${bot}`) },
          }
        : {})}
    >
      {detail.isLoading ? (
        <Spinner />
      ) : !r ? (
        <LoadFailure subject="this Routine" onRetry={() => detail.refetch()} />
      ) : (
        <>
          {r.reviewRequired ? (
            <Box className="flex flex-col gap-2">
              <Text>
                Review this prompt from a Shared Bot. Approval keeps the Routine paused. You can then run it or turn it
                on in chat.
              </Text>
              <Box className="max-h-56 overflow-y-auto rounded-md border p-3">
                <Text className="whitespace-pre-wrap wrap-anywhere text-sm">{r.prompt}</Text>
              </Box>
              {review.isError ? (
                <Text className="text-sm text-destructive">
                  Could not approve this prompt. Check the Routine again.
                </Text>
              ) : null}
            </Box>
          ) : null}
          <RunTime
            label="Next Run"
            value={r.status === "paused" ? "Paused" : r.nextRunAt ? local(r.nextRunAt) : "None"}
          />
          <RunTime label="Last Run" value={last ? `${local(last.at)} · ${RUN_RESULTS[last.status]}` : "None yet"} />
          {problem ? (
            <Alert>
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          ) : null}
        </>
      )}
    </ActionDialog>
  );
}

function RunTime({ label, value }: { label: string; value: string }) {
  return (
    <Box className="flex flex-row items-start justify-between gap-3">
      <Text className="shrink-0 text-sm text-muted-foreground">{label}</Text>
      <Text className="min-w-0 shrink text-right text-sm">{value}</Text>
    </Box>
  );
}
