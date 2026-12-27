import { useMoveTask, useTasks } from "@duckbot/data";
import type { TaskStatus, TaskView } from "@duckbot/domain";
import { boardLabels, TaskStatus as TaskStatusSchema } from "@duckbot/domain";
import {
  BoardColumn,
  TaskBoard,
  Box,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  FilterSelect,
  GroupHeader,
  PageContent,
  PageHeader,
  Spinner,
  TaskCard,
  TasksToolbar,
  TopBar,
  toast,
} from "@duckbot/ui";
import { useMemo, useState } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { LoadFailure } from "../desk/load-failure";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { characterOf, hm, useBotIndex, useTimezone } from "../desk/shared";
import { errorMessage } from "../settings/parts";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskPanelHost } from "./task-panel";
import { cardLease, cardMeta, NEEDS_APPROVAL, REFRESH_MS, STATUS_LABELS, STATUSES } from "./task-lines";

/**
 * `/tasks` (I8, M7): every Task of every Bot on one page. List view groups by status;
 * `?view=board` is the Kanban (drag a card to another column). `?bot=`, `?status=` and `?label=`
 * filter; `?task=` opens the Task detail panel. Agents and Bots change Tasks in the background,
 * so the list refreshes every 10 seconds.
 */

export function TasksScreen() {
  useDocumentTitle("Tasks");
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const bots = useBotIndex();
  const timeZone = useTimezone();
  const [creating, setCreating] = useState(false);
  const botSlug = nav.search.bot;
  const statusParam = TaskStatusSchema.safeParse(nav.search.status);
  const status = statusParam.success ? statusParam.data : undefined;
  const label = nav.search.label;
  const selected = nav.search.task ?? null;
  const view = nav.search.view === "board" ? "board" : "list";

  // The full board feeds the label filter and the dependency lines; filters apply on the client.
  const all = useTasks({}, { refetchInterval: REFRESH_MS });
  const move = useMoveTask();
  const everything = all.data ?? [];
  const byId = useMemo(() => new Map(everything.map((t) => [t.id, t])), [everything]);
  const botId = botSlug ? bots.bySlug.get(botSlug)?.id : undefined;
  const list = everything.filter(
    (t) =>
      (!botSlug || t.assignedBotId === botId) &&
      (!status || t.status === status) &&
      (!label || t.labels.includes(label)),
  );
  const now = new Date();

  const botOptions = [
    { value: "all", label: "All bots" },
    ...bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) })),
  ];
  const statusOptions = [
    { value: "all", label: "All statuses" },
    ...STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
  ];
  const labels = boardLabels(everything);
  const labelOptions = [{ value: "all", label: "All labels" }, ...labels.map((l) => ({ value: l, label: l }))];

  const onDrop = (to: TaskStatus) => (taskId: string) => {
    const task = byId.get(taskId);
    if (!task || task.status === to) return;
    move.mutate(
      { task: taskId, status: to },
      { onError: (error) => toast.error(errorMessage(error, "Couldn't move this task. Try again.")) },
    );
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
        meta={cardMeta(t, byId)}
        {...(lease ? { lease } : {})}
        labels={t.labels}
        bot={bot?.name ?? "Your Bot"}
        character={characterOf(bot)}
        state={t.status === "done" ? "done" : "default"}
        selected={t.id === selected}
        {...(view === "board" ? { dragId: t.id } : {})}
        onSelect={() => setSearch({ task: t.id })}
      />
    );
  };

  const columns = status ? STATUSES.filter((s) => s === status) : STATUSES;

  return (
    <AppPage
      active="tasks"
      topBar={<TopBar />}
      rightPanel={
        selected ? <TaskPanelHost taskId={selected} onClose={() => setSearch({ task: undefined })} /> : undefined
      }
    >
      <PageContent className={view === "board" ? "max-w-none" : undefined}>
        <PageHeader title="Tasks" description="What your Bots and agents are working on." />
        <TasksToolbar
          view={view}
          onViewChange={(v) => setSearch({ view: v === "board" ? "board" : undefined })}
          filter={
            <>
              <FilterSelect
                label="Bot"
                options={botOptions}
                value={botSlug ?? "all"}
                onValueChange={(v) => setSearch({ bot: v === "all" ? undefined : v })}
              />
              <FilterSelect
                label="Status"
                options={statusOptions}
                value={status ?? "all"}
                onValueChange={(v) => setSearch({ status: v === "all" ? undefined : v })}
              />
              {labels.length > 0 ? (
                <FilterSelect
                  label="Label"
                  options={labelOptions}
                  value={label && labels.includes(label) ? label : "all"}
                  onValueChange={(v) => setSearch({ label: v === "all" ? undefined : v })}
                />
              ) : null}
              <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
                New task
              </Button>
            </>
          }
        />
        {all.isLoading ? (
          <Empty>
            <Spinner />
          </Empty>
        ) : (all.isError || all.isPaused) && everything.length === 0 ? (
          <LoadFailure subject="tasks" onRetry={() => void all.refetch()} />
        ) : everything.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyTitle>No tasks yet</EmptyTitle>
              <EmptyDescription>Add one here, or ask any Bot in chat to keep track of something.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : view === "board" ? (
          <TaskBoard>
            {columns.map((s) => {
              const items = list.filter((t) => t.status === s);
              return (
                <BoardColumn key={s} label={STATUS_LABELS[s]} count={items.length} onDropTask={onDrop(s)}>
                  {items.map(card)}
                </BoardColumn>
              );
            })}
          </TaskBoard>
        ) : list.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyTitle>No tasks match</EmptyTitle>
              <EmptyDescription>Change the filters to see more.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Box className="flex flex-col gap-6">
            {STATUSES.map((s) => {
              const items = list.filter((t) => t.status === s);
              if (items.length === 0) return null;
              return (
                <Box key={s} className="flex flex-col gap-2">
                  <GroupHeader label={STATUS_LABELS[s]} meta={String(items.length)} />
                  {items.map(card)}
                </Box>
              );
            })}
          </Box>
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
