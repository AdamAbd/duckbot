import {
  useMoveTask,
  usePlatform,
  useReleaseTask,
  useTask,
  useTasks,
  useUnlinkTaskThread,
  useUpdateTask,
} from "@duckbot/data";
import { isLeaseActive, type TaskStatus } from "@duckbot/domain";
import {
  Badge,
  Box,
  Button,
  Input,
  Spinner,
  TaskDetailRow,
  TaskPanel,
  TaskStatusSelect,
  Text,
  toast,
} from "@duckbot/ui";
import { useState } from "react";
import { useNavigation } from "../../navigation";
import { LoadFailure } from "../desk/load-failure";
import { hm, useBotIndex, useTimezone } from "../desk/shared";
import { errorMessage } from "../settings/parts";
import { useChannelName } from "../bots/contacts";
import { DiscussTaskDialog } from "./discuss-task-dialog";
import {
  botNameOf,
  claimLine,
  linkLabel,
  NEEDS_APPROVAL,
  originLine,
  showMoveError,
  STATUS_LABELS,
  STATUSES,
  taskActionError,
} from "./task-lines";

/**
 * Task detail (M7, 400 right panel at `/tasks?task=`): status, Lease, dependencies, labels, link,
 * and the Channel Thread. Every change goes through `packages/data` hooks; the server applies the
 * Lease and dependency rules. `TasksScreen` shows the page of a removed Task.
 */
export function TaskPanelHost({
  taskId,
  boardPolling = false,
  onClose,
  onMoved,
}: {
  taskId: string;
  boardPolling?: boolean;
  onClose: () => void;
  /** The server moved the Task. */
  onMoved: (status: TaskStatus) => void;
}) {
  const all = useTasks({}, { poll: !boardPolling });
  const listed = all.data?.find((task) => task.id === taskId);
  const detail = useTask(all.isPending || listed ? null : taskId);
  const bots = useBotIndex();
  const timeZone = useTimezone();
  const t = listed ?? detail.data;
  const bot = t ? bots.byId.get(t.assignedBotId) : undefined;
  return (
    <TaskPanel title={t?.title ?? "Task"} {...(bot ? { description: bot.name } : {})} onClose={onClose}>
      {!t ? (
        all.isPending || (detail.isLoading && detail.errorUpdateCount === 0) ? (
          <Spinner />
        ) : (
          <LoadFailure subject="this task" onRetry={() => detail.refetch()} />
        )
      ) : (
        <TaskBody
          key={t.id}
          task={t}
          others={all.data ?? []}
          botName={botNameOf(bots.byId)}
          botSlug={(id) => bots.byId.get(id)?.slug}
          hm={(d) => hm(d, timeZone)}
          onMoved={onMoved}
        />
      )}
    </TaskPanel>
  );
}

type TaskData = NonNullable<ReturnType<typeof useTask>["data"]>;

function TaskBody({
  task,
  others,
  botName,
  botSlug,
  hm,
  onMoved,
}: {
  task: TaskData;
  others: readonly TaskData[];
  botName: (id: string) => string | undefined;
  botSlug: (id: string) => string | undefined;
  hm: (d: Date) => string;
  onMoved: (status: TaskStatus) => void;
}) {
  const nav = useNavigation();
  const platform = usePlatform();
  const move = useMoveTask(showMoveError);
  const release = useReleaseTask();
  const update = useUpdateTask();
  const onError = (fallback: string) => (error: unknown) => toast.error(errorMessage(error, fallback));
  const now = new Date();
  const byId = new Map(others.map((o) => [o.id, o]));
  const { approval } = task;
  const askedBy = approval ? botSlug(approval.botId) : undefined;

  return (
    <Box className="flex flex-col gap-4">
      {approval ? (
        <Box className="flex flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-sm text-warning">{NEEDS_APPROVAL}</Text>
          <Button
            variant="outline"
            size="sm"
            disabled={!approval.background && !askedBy}
            onClick={() =>
              nav.navigate(
                approval.background ? { pathname: "/desk", search: { item: approval.id } } : `/chat/${askedBy}`,
              )
            }
          >
            Open Approval
          </Button>
        </Box>
      ) : null}
      {task.detail ? <Text className="text-sm text-muted-foreground">{task.detail}</Text> : null}
      <TaskDetailRow label="Status">
        <TaskStatusSelect
          title={task.title}
          options={STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
          value={task.status}
          onValueChange={(v) =>
            // `showMoveError` tells the User about a refused move. The answer can come after the panel closed.
            void move.mutateAsync({ task: task.id, status: v as TaskStatus }).then(
              (moved) => onMoved(moved.status),
              () => {},
            )
          }
        />
      </TaskDetailRow>
      <TaskDetailRow label="From">
        <Text className="text-sm">{originLine(task, botName)}</Text>
      </TaskDetailRow>
      <TaskDetailRow label="Claimed by">
        <Text className="text-sm">{claimLine(task, now, hm)}</Text>
        {isLeaseActive(task.lease, now) ? (
          <Box className="flex flex-row">
            <Button
              variant="outline"
              size="sm"
              loading={release.isPending}
              loadingLabel="Releasing…"
              onClick={() =>
                release.mutate(task.id, {
                  onError: (e) => toast.error(taskActionError(e, "Couldn't release this task. Try again.")),
                })
              }
            >
              Release
            </Button>
          </Box>
        ) : null}
      </TaskDetailRow>
      {task.dependsOn.length > 0 ? (
        <TaskDetailRow label="Waits on">
          {task.dependsOn.map((id) => {
            const dep = byId.get(id);
            return (
              <Text key={id} className="text-sm">
                {dep ? `${dep.title} · ${STATUS_LABELS[dep.status]}` : "A deleted task"}
              </Text>
            );
          })}
        </TaskDetailRow>
      ) : null}
      <LabelsRow
        labels={task.labels}
        pending={update.isPending}
        onSave={(labels) =>
          update.mutate({ task: task.id, body: { labels } }, { onError: onError("Couldn't save the labels.") })
        }
      />
      {task.link ? (
        <TaskDetailRow label="Link">
          <Box className="flex flex-row">
            <Button variant="outline" size="sm" onClick={() => void platform.openExternal(task.link!)}>
              {linkLabel(task.link)}
            </Button>
          </Box>
        </TaskDetailRow>
      ) : null}
      {task.notes ? (
        <TaskDetailRow label="Notes">
          <Text className="text-sm whitespace-pre-wrap">{task.notes}</Text>
        </TaskDetailRow>
      ) : null}
      <ThreadRow
        task={task}
        onOpen={(slug, thread) => nav.navigate({ pathname: `/channels/${slug}`, search: { thread } })}
      />
    </Box>
  );
}

function LabelsRow({
  labels,
  pending,
  onSave,
}: {
  labels: readonly string[];
  pending: boolean;
  onSave: (labels: string[]) => void;
}) {
  const [draft, setDraft] = useState(labels.join(", "));
  const parsed = [
    ...new Set(
      draft
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ].slice(0, 10);
  const changed = parsed.join(",") !== labels.join(",");
  return (
    <TaskDetailRow label="Labels">
      {labels.length > 0 ? (
        <Box className="flex flex-row flex-wrap gap-1">
          {labels.map((l) => (
            <Badge key={l} variant="secondary" className="text-xs">
              {l}
            </Badge>
          ))}
        </Box>
      ) : null}
      <Box className="flex flex-row items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          aria-label="Labels"
          value={draft}
          placeholder="bug, launch"
          onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
        />
        {changed ? (
          <Button variant="outline" size="sm" loading={pending} loadingLabel="Saving…" onClick={() => onSave(parsed)}>
            Save
          </Button>
        ) : null}
      </Box>
    </TaskDetailRow>
  );
}

/** The linked Channel Thread, or `Discuss`: a dialog that starts a new Thread with the Task card. */
function ThreadRow({ task, onOpen }: { task: TaskData; onOpen: (slug: string, thread: string) => void }) {
  const unlink = useUnlinkTaskThread();
  const channelName = useChannelName();
  const [discussing, setDiscussing] = useState(false);
  const thread = task.thread;
  return (
    <TaskDetailRow label="Thread">
      {thread ? <Text className="text-sm">{`#${channelName(thread.channelSlug)}`}</Text> : null}
      <Box className="flex flex-row gap-2">
        {thread ? (
          <>
            <Button variant="outline" size="sm" onClick={() => onOpen(thread.channelSlug, thread.threadId)}>
              Open thread
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={unlink.isPending}
              loadingLabel="Unlinking…"
              onClick={() =>
                unlink.mutate(task.id, { onError: (e) => toast.error(errorMessage(e, "Couldn't unlink the thread.")) })
              }
            >
              Unlink
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setDiscussing(true)}>
            Discuss
          </Button>
        )}
      </Box>
      {/* After a lost answer the Task can already have its Thread. The dialog stays for the retry. */}
      {discussing ? (
        <DiscussTaskDialog
          task={task}
          onClose={() => setDiscussing(false)}
          onLinked={(linked) => {
            // Mobile keeps this page mounted below the Channel: close the dialog first.
            setDiscussing(false);
            onOpen(linked.channelSlug, linked.threadId);
          }}
        />
      ) : null}
    </TaskDetailRow>
  );
}
