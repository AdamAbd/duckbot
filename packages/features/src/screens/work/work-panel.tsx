import {
  useActiveWork,
  useActivityLog,
  useBotSettings,
  useComputers,
  useModelSlots,
  useStopRun,
  type LiveStore,
} from "@duckbot/data";
import { interactiveBrain, type ActiveWork } from "@duckbot/domain";
import {
  ActionDialog,
  ActivityLogRow,
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  PLATFORM,
  RightPanel,
  SectionHeader,
  Spinner,
  Text,
  formatDuration,
  toast,
  type DuckCharacter,
} from "@duckbot/ui";
import { Monitor, SlidersHorizontal, Square } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { BotComputer } from "../computer/bot-computer";
import { slotComputer } from "../computer/agent-computers";
import { computerNameOf } from "../computer/computer-name";
import { Loaded, LoadFailure } from "../desk/load-failure";
import { dayKey, hm, shortDay, useNow, useTimezone } from "../desk/shared";

/** The socket of the chat reports most changes. These times find the others. */
const REFRESH_MS = { stopping: 1000, working: 5000, idle: 15_000 } as const;
const web = (PLATFORM as string) === "web";

export interface WorkPanelProps {
  /** Bot slug. */
  bot: string;
  botName: string;
  character: DuckCharacter;
  /** Live store of the open chat. */
  store: LiveStore;
}

/**
 * Work Panel (`/chat/<bot>?panel=work`): what the Bot does now, on which computer, Stop, and the
 * activity of one day. `&view=computer` shows the computer settings of the Bot. A right panel on web
 * and Desktop, and a drawer on mobile. The live screen and `Take control` come with M15.
 */
export function WorkPanel({ bot, botName, character, store }: WorkPanelProps) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const settings = nav.search["view"] === "computer";
  const back = () => setSearch({ view: undefined });

  const close = () => setSearch({ panel: undefined, view: undefined });

  const title = settings ? "Computer" : "Work";
  const body = settings ? (
    <BotComputer bot={bot} botName={botName} onConnectComputer={() => setSearch({ settings: "computers" })} />
  ) : (
    <>
      <CurrentWork
        bot={bot}
        character={character}
        store={store}
        onComputerSettings={() => setSearch({ view: "computer" })}
      />
      <Activity bot={bot} botName={botName} />
    </>
  );
  if (!web)
    return (
      <ActionDialog
        open
        title={title}
        onClose={close}
        onBack={settings ? back : undefined}
        onOpenChange={(open) => (open ? undefined : settings ? back() : close())}
      >
        {body}
      </ActionDialog>
    );
  return (
    <RightPanel
      title={title}
      keyboard={{ page: title, onEscape: settings ? back : close }}
      onClose={close}
      {...(settings ? { onBack: back } : {})}
    >
      <Box data-testid="work-panel" className="flex flex-col gap-6 px-6 pt-2 pb-4">
        {body}
      </Box>
    </RightPanel>
  );
}

/** Stop of each piece of work. It is done only when the server confirms it and the work is gone. */
function useStopWork(bot: string, work: readonly ActiveWork[] | undefined) {
  const { mutateAsync } = useStopRun(bot);
  const [stopping, setStopping] = useState<Readonly<Record<string, "asked" | "confirmed">>>({});
  const [stopped, setStopped] = useState(false);
  const set = (runId: string, state: "asked" | "confirmed" | null) =>
    setStopping(({ [runId]: _old, ...rest }) => (state ? { ...rest, [runId]: state } : rest));

  useEffect(() => {
    if (!work) return;
    const done = Object.keys(stopping).filter(
      (id) => stopping[id] === "confirmed" && !work.some((w) => w.runId === id),
    );
    if (done.length > 0) {
      setStopping((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !done.includes(id))));
      setStopped(true);
    } else if (work.length > 0) setStopped(false);
  }, [work, stopping]);

  const stop = async (runId: string) => {
    set(runId, "asked");
    try {
      const answer = await mutateAsync(runId);
      // False: the work ended before the stop.
      set(runId, answer.stopped ? "confirmed" : null);
    } catch {
      set(runId, null);
      toast.error("Couldn't stop. Try again.");
    }
  };
  return { stop, stopped, isStopping: (runId: string) => runId in stopping, busy: Object.keys(stopping).length > 0 };
}

function CurrentWork({
  bot,
  character,
  store,
  onComputerSettings,
}: Pick<WorkPanelProps, "bot" | "character" | "store"> & { onComputerSettings: () => void }) {
  const [refreshMs, setRefreshMs] = useState<number>(REFRESH_MS.idle);
  const query = useActiveWork(bot, store, refreshMs);
  const { stop, stopped, isStopping, busy } = useStopWork(bot, query.data);
  const next = busy ? REFRESH_MS.stopping : query.data?.length ? REFRESH_MS.working : REFRESH_MS.idle;
  if (next !== refreshMs) setRefreshMs(next);

  const now = useNow(query.data?.length ? 1000 : null);
  const timeZone = useTimezone();
  const settings = useBotSettings(bot);
  const computers = useComputers();
  const slots = useModelSlots();
  // After a failed request, work that ran before keeps its Stop.
  const [current, ...others] = (!query.isPaused && query.data) || [];
  // Only chat uses the computer of the Coding Agent. When it is not ready, a BYOK Model works with `Runs on`.
  const slot =
    slots.data && settings.data && (!current || current.origin === "user")
      ? slotComputer(computers.data, interactiveBrain(slots.data, settings.data.brain)).computer
      : undefined;
  const agentComputer = slot?.state === "Offline" || slot?.state === "Asleep" ? undefined : slot?.id;
  const computer =
    current?.computerName ??
    (settings.data && computers.data
      ? (computerNameOf(settings.data, computers.data, agentComputer) ?? "No computer")
      : settings.isError || computers.isError || settings.isPaused || computers.isPaused
        ? "Computer not known"
        : "Loading…");
  const time = (w: ActiveWork) =>
    w.status === "waiting"
      ? `Started at ${hm(w.startedAt, timeZone)}`
      : `Working for ${formatDuration(now - Date.parse(w.startedAt))}`;
  const stopButton = (w: ActiveWork) => (
    <Button
      variant="outline"
      size={web ? "sm" : "icon-lg"}
      aria-label="Stop"
      loading={isStopping(w.runId)}
      loadingLabel="Stopping…"
      onClick={() => void stop(w.runId)}
    >
      {web ? "Stop" : <Icon as={Square} filled />}
    </Button>
  );

  const summary = (
    <Box className={web ? "flex flex-col items-center gap-0.5" : "flex flex-col gap-0.5"}>
      <Box role="status">
        <Text
          className={`text-sm font-semibold ${web ? "text-center" : ""} ${current?.status === "waiting" ? "text-warning" : ""}`}
        >
          {workTitle(current) ?? (stopped ? "Stopped" : web ? "Not working right now" : "Nothing in progress")}
        </Text>
      </Box>
      {current ? (
        <Text className={web ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>{time(current)}</Text>
      ) : null}
    </Box>
  );

  let state: ReactNode;
  if (query.isPaused)
    state = <InlineEmpty title="You're offline" description="The work shows here when you connect again." />;
  else if (query.isError && !current) state = <LoadFailure subject="the work" onRetry={() => query.refetch()} />;
  else if (!query.data) state = <Spinner />;
  else
    state = (
      <>
        <DuckAvatar
          character={character}
          size={56}
          state={current ? (current.status === "waiting" ? "waiting" : "working") : "idle"}
        />
        {web ? summary : !current ? <Text className="font-semibold">Not working right now</Text> : null}
        {current ? stopButton(current) : null}
        {query.isError ? <LoadFailure subject="the work" onRetry={() => query.refetch()} /> : null}
      </>
    );

  return (
    <Box className="flex flex-col gap-3">
      <ListCard>
        <Box
          data-testid="current-work"
          className="flex min-h-59 flex-col items-center justify-center gap-3 bg-input-fill p-4 dark:bg-track"
        >
          {state}
        </Box>
        <ListRow
          media={<Icon as={Monitor} className="size-4" />}
          title={
            <Text as="span" className="font-semibold">
              {computer}
            </Text>
          }
          className={web ? "gap-2.5 px-3.5 py-0.5" : "min-h-10 gap-2.5 px-3.5 py-0.5"}
          actions={
            <Button
              variant="ghost"
              size={web ? "icon" : "icon-lg"}
              aria-label="Computer settings"
              onClick={onComputerSettings}
            >
              <Icon as={SlidersHorizontal} className="size-4" />
            </Button>
          }
        />
      </ListCard>
      {!web && query.data && !query.isPaused && (!query.isError || current) ? summary : null}
      {others.length > 0 ? (
        <>
          <SectionHeader title="Also working" count={others.length} />
          <ListCard>
            {others.map((w) => (
              <ListRow
                key={w.runId}
                title={workTitle(w)}
                description={[time(w), w.computerName].filter(Boolean).join(" · ")}
                actions={stopButton(w)}
              />
            ))}
          </ListCard>
        </>
      ) : null}
    </Box>
  );
}

const workTitle = (work: ActiveWork | undefined) => (work?.status === "waiting" ? "Needs your Approval" : work?.title);

/** One day of the Activity Log, newest first, in the time zone of the User. */
function Activity({ bot, botName }: Pick<WorkPanelProps, "bot" | "botName">) {
  const timeZone = useTimezone();
  const today = dayKey(new Date(useNow(30_000)), timeZone);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const log = useActivityLog(bot, { day }, day === today ? { refreshMs: REFRESH_MS.idle } : {});
  // The menu keeps its days while another day loads.
  const [days, setDays] = useState<readonly string[]>([]);
  if (log.data && log.data.days !== days) setDays(log.data.days);
  const earlier = days.filter((d) => d < today);
  const entries = log.data?.entries ?? [];
  return (
    <Box className="flex flex-col gap-3">
      <SectionHeader
        title={
          <Text as="span" className="font-semibold">
            {day === today ? "Activity today" : `Activity on ${shortDay(day)}`}
          </Text>
        }
        action={
          earlier.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" className="text-muted-foreground">
                    <Text className="font-medium text-muted-foreground">Earlier days</Text>
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                {[today, ...earlier].map((d) => (
                  <DropdownMenuItem key={d} onSelect={() => setPicked(d === today ? null : d)}>
                    <Text className="text-sm">{d === today ? "Today" : shortDay(d)}</Text>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />
      <Loaded
        queries={[log]}
        subject="the activity"
        empty={
          entries.length === 0 ? (
            <InlineEmpty title="Nothing yet" description={`What ${botName} does shows here.`} />
          ) : null
        }
      >
        {!web ? (
          entries.map((e) => (
            <Box key={e.id} className="min-h-12 flex-row items-start gap-2">
              <Text className="mt-0.5 min-w-9.5 text-xs text-muted-foreground">{hm(e.createdAt, timeZone)}</Text>
              <Box className="min-w-0 flex-1 gap-0.5">
                <Text className="font-semibold">{e.summary}</Text>
                {e.detail ? (
                  <Text className={e.waiting ? "text-xs font-semibold text-warning" : "text-xs text-muted-foreground"}>
                    {e.detail}
                  </Text>
                ) : null}
              </Box>
            </Box>
          ))
        ) : entries.length > 0 ? (
          <ListCard>
            {entries.map((e) => (
              <ActivityLogRow
                key={e.id}
                kind={e.kind}
                time={hm(e.createdAt, timeZone)}
                title={
                  <Text as="span" className="font-semibold">
                    {e.summary}
                  </Text>
                }
                detail={e.detail}
                waiting={e.waiting}
              />
            ))}
          </ListCard>
        ) : null}
      </Loaded>
    </Box>
  );
}
