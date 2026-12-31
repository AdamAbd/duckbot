import { ApiError, useBots, useMoveTask, useTask, useTasks } from "@duckbot/data";
import type { TaskStatus, TaskView } from "@duckbot/domain";
import { boardLabels, TaskStatus as TaskStatusSchema } from "@duckbot/domain";
import {
  BoardColumn,
  Box,
  Button,
  DuckAvatar,
  Empty,
  FilterMenu,
  GroupHeader,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  PageContent,
  Spinner,
  TaskBoard,
  TaskCard,
  TasksViewTabs,
  Text,
  TopBar,
} from "@duckbot/ui";
import { ListChecks, ListFilter, Plus, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { FilterPill } from "../desk/filter-pill";
import { ItemRemoved, PageFailure } from "../desk/page-recovery";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { characterOf, hm, useBotIndex, useTimezone } from "../desk/shared";
import { useChannelName } from "../bots/contacts";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskPanelHost } from "./task-panel";
import {
  cardLease,
  cardMeta,
  NEEDS_APPROVAL,
  REFRESH_MS,
  showMoveError,
  STATUS_ICONS,
  STATUS_LABELS,
  STATUSES,
} from "./task-lines";

/**
 * `/tasks` (I7, I8, M7): every Task of every Bot on one page. The List has one card for each status.
 * `?view=board` is the Kanban (drag a card to another column). `?bot=`, `?status=` and `?label=`
 * filter; `?task=` opens the Task detail panel, and a removed Task opens its own page. Agents and
 * Bots change Tasks in the background, so the list refreshes every 10 seconds.
 */

const NO_FILTERS = { bot: undefined, status: undefined, label: undefined };
/** A label can have any text, also `all`. */
const LABEL = "label:";

export function TasksScreen() {
  useDocumentTitle("Tasks");
  const nav = useNavigation();
  const updateSearch = useSearchUpdater();
  const bots = useBotIndex();
  const botsQuery = useBots();
  const channelName = useChannelName();
  const timeZone = useTimezone();
  const [creating, setCreating] = useState(false);
  /** The mobile board shows one column at a time. It stays here while a Task is open. */
  const [column, setColumn] = useState<TaskStatus>("todo");
  const { bot: botSlug, label } = nav.search;
  const statusParam = TaskStatusSchema.safeParse(nav.search.status);
  const status = statusParam.success ? statusParam.data : undefined;
  const selected = nav.search.task ?? null;
  const view = nav.search.view === "board" ? "board" : "list";

  // The full board feeds the label filter and the dependency lines; filters apply on the client.
  const all = useTasks({}, { refetchInterval: REFRESH_MS });
  const detail = useTask(selected, { refetchInterval: REFRESH_MS });
  // A new request clears the error of a Task without data. The page of a removed Task must not flicker then.
  const [removedId, setRemovedId] = useState<string | null>(null);
  const missing = detail.error instanceof ApiError && detail.error.status === 404;
  if (missing && removedId !== selected) setRemovedId(selected);
  const removed = missing || (selected !== null && removedId === selected && !detail.data);
  const move = useMoveTask(showMoveError);
  const everything = all.data ?? [];
  const byId = useMemo(() => new Map(everything.map((t) => [t.id, t])), [everything]);
  const filterBot = botSlug ? bots.bySlug.get(botSlug) : undefined;
  const filtered = Boolean(botSlug || status || label);
  const list = everything.filter(
    (t) =>
      (!botSlug || t.assignedBotId === filterBot?.id) &&
      (!status || t.status === status) &&
      (!label || t.labels.includes(label)),
  );
  // The Bot filter also needs the list of Bots. Without it, no Task matches.
  const needed = botSlug ? [all, botsQuery] : [all];
  // After a failed first load, the error stays during the next requests until Tasks arrive.
  const failed = needed.filter((q) => q.isError || q.isPaused || (!q.data && q.errorUpdateCount > 0));
  const loaded = needed.every((q) => q.data !== undefined);
  const now = new Date();

  // A new view or filter on the page of a removed Task goes back to the Tasks.
  const setSearch = (patch: Record<string, string | undefined>) =>
    updateSearch(removed ? { task: undefined, ...patch } : patch);
  const setFilter = (key: "bot" | "status") => (value: string) =>
    setSearch({ [key]: value === "all" ? undefined : value });

  const onDrop = (to: TaskStatus) => (taskId: string) => {
    const task = byId.get(taskId);
    if (task && task.status !== to) move.mutate({ task: taskId, status: to });
  };

  const card = (t: TaskView) => {
    const bot = bots.byId.get(t.assignedBotId);
    const lease = cardLease(t, now, (d) => hm(d, timeZone));
    return (
      <TaskCard
        key={t.id}
        title={t.title}
        {...(t.detailLine ? { detail: t.detailLine } : {})}
        {...(t.approval ? { attention: NEEDS_APPROVAL } : {})}
        meta={cardMeta(t, byId, channelName)}
        {...(lease ? { lease } : {})}
        labels={t.labels}
        bot={bot?.name ?? "Your Bot"}
        character={characterOf(bot)}
        state={t.status === "done" ? "done" : "default"}
        selected={t.id === selected}
        dragId={t.id}
        onSelect={() => setSearch({ task: t.id })}
      />
    );
  };

  const row = (t: TaskView) => {
    const bot = bots.byId.get(t.assignedBotId);
    const lines = [
      t.approval ? "" : t.detailLine,
      ...cardMeta(t, byId, channelName),
      cardLease(t, now, (d) => hm(d, timeZone)),
      t.labels.join(", "),
    ].filter(Boolean);
    return (
      <ListRow
        key={t.id}
        media={<Icon as={STATUS_ICONS[t.status]} className="text-muted-foreground" />}
        title={
          t.status === "done" ? (
            <Text as="span" className="font-semibold text-muted-foreground">
              {t.title}
            </Text>
          ) : (
            <Text as="span" className="font-semibold">
              {t.title}
            </Text>
          )
        }
        description={
          t.approval ? (
            <Text as="span">
              <Text as="span" className="text-warning">
                {NEEDS_APPROVAL}
              </Text>
              {lines.length > 0 ? (
                <Text as="span" className="text-muted-foreground">{` · ${lines.join(" · ")}`}</Text>
              ) : null}
            </Text>
          ) : (
            lines.join(" · ")
          )
        }
        value={<DuckAvatar character={characterOf(bot)} size={28} label={bot?.name ?? "Your Bot"} />}
        {...(t.id === selected ? { className: "bg-muted" } : {})}
        onSelect={() => setSearch({ task: t.id })}
      />
    );
  };

  const labels = boardLabels(everything);
  const columns = status ? [status] : STATUSES;
  const failure = (
    <PageFailure
      subject="tasks"
      description="We could not get your task list. Try again in a moment."
      onRetry={() => Promise.all(failed.map((q) => q.refetch()))}
    />
  );

  return (
    <AppPage
      active="tasks"
      topBar={
        <TopBar
          title="Tasks"
          leading={
            <TasksViewTabs view={view} onViewChange={(v) => setSearch({ view: v === "board" ? "board" : undefined })} />
          }
          actions={
            <>
              <Button variant="ghost" size="icon" aria-label="New task" onClick={() => setCreating(true)}>
                <Icon as={Plus} />
              </Button>
              <FilterMenu
                label="Filter Tasks"
                groups={[
                  {
                    label: "Bot",
                    value: botSlug ?? "all",
                    onValueChange: setFilter("bot"),
                    options: [
                      { value: "all", label: "All bots" },
                      ...bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) })),
                    ],
                  },
                  {
                    label: "Status",
                    value: status ?? "all",
                    onValueChange: setFilter("status"),
                    options: [
                      { value: "all", label: "All statuses" },
                      ...STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
                    ],
                  },
                  ...(labels.length > 0
                    ? [
                        {
                          label: "Label",
                          value: label ? LABEL + label : "all",
                          onValueChange: (v: string) =>
                            setSearch({ label: v === "all" ? undefined : v.slice(LABEL.length) }),
                          options: [
                            { value: "all", label: "All labels" },
                            ...labels.map((l) => ({ value: LABEL + l, label: l })),
                          ],
                        },
                      ]
                    : []),
                ]}
              />
            </>
          }
        />
      }
      rightPanel={
        selected && !removed ? (
          <TaskPanelHost taskId={selected} onClose={() => setSearch({ task: undefined })} onMoved={setColumn} />
        ) : undefined
      }
    >
      <PageContent
        className={view === "board" && !removed ? "min-h-full max-w-none" : undefined}
        fill={view === "board" && !removed && loaded && list.length > 0}
      >
        {filtered ? (
          <Box className="flex flex-row flex-wrap gap-2">
            {botSlug ? (
              <FilterPill
                name={filterBot?.name ?? botSlug}
                bot={filterBot}
                onRemove={() => setSearch({ bot: undefined })}
              />
            ) : null}
            {status ? (
              <FilterPill
                name={STATUS_LABELS[status]}
                icon={<Icon as={STATUS_ICONS[status]} />}
                onRemove={() => setSearch({ status: undefined })}
              />
            ) : null}
            {label ? (
              <FilterPill name={label} icon={<Icon as={Tag} />} onRemove={() => setSearch({ label: undefined })} />
            ) : null}
          </Box>
        ) : null}
        {removed ? (
          <ItemRemoved
            item="Task"
            description="This task was removed or you no longer have access."
            backLabel="Back to tasks"
            onBack={() => setSearch({ task: undefined })}
          />
        ) : (
          <>
            {failed.length > 0 ? failure : null}
            {!loaded ? (
              failed.length > 0 ? null : (
                <Empty>
                  <Spinner />
                </Empty>
              )
            ) : list.length === 0 ? (
              failed.length > 0 ? null : everything.length === 0 ? (
                <InlineEmpty
                  tile
                  icon={<Icon as={ListChecks} />}
                  title="No tasks yet"
                  description="Add one here, or ask any Bot in chat to keep track of something."
                >
                  <Button onClick={() => setCreating(true)}>New task</Button>
                </InlineEmpty>
              ) : (
                <InlineEmpty
                  tile
                  icon={<Icon as={ListFilter} />}
                  title="No matching Tasks"
                  description="Try another filter."
                >
                  <Button variant="outline" onClick={() => setSearch(NO_FILTERS)}>
                    Clear filters
                  </Button>
                </InlineEmpty>
              )
            ) : view === "board" ? (
              <TaskBoard
                column={Math.max(0, columns.indexOf(column))}
                onColumnChange={(i) => setColumn(columns[i] ?? column)}
              >
                {columns.map((s) => {
                  const items = list.filter((t) => t.status === s);
                  return (
                    <BoardColumn key={s} label={STATUS_LABELS[s]} count={items.length} onDropTask={onDrop(s)}>
                      {items.map(card)}
                    </BoardColumn>
                  );
                })}
              </TaskBoard>
            ) : (
              STATUSES.map((s) => {
                const items = list.filter((t) => t.status === s);
                return items.length > 0 ? (
                  <Box key={s} role="region" aria-label={STATUS_LABELS[s]} className="flex flex-col gap-2.5">
                    <GroupHeader size="lg" label={STATUS_LABELS[s]} count={items.length} />
                    <ListCard>{items.map(row)}</ListCard>
                  </Box>
                ) : null;
              })
            )}
          </>
        )}
      </PageContent>
      {creating ? (
        <NewTaskDialog
          open
          onOpenChange={setCreating}
          defaultBot={botSlug}
          onCreated={(task) => setSearch({ task: task.id })}
        />
      ) : null}
    </AppPage>
  );
}
