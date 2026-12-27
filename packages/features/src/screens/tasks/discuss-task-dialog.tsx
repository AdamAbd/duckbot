import { useChannels, useLinkTaskThread } from "@duckbot/data";
import type { TaskThreadLink, TaskView } from "@duckbot/domain";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  FilterSelect,
  Spinner,
  Text,
} from "@duckbot/ui";
import { useState } from "react";
import { newId } from "../chat/bot-socket";
import { LoadFailure } from "../desk/load-failure";
import { taskActionError } from "./task-lines";

/**
 * `Discuss` in the Task detail: select a Channel and start one linked Thread. The panel mounts it
 * only while open. It stays open after a failure, so `Discuss` can try again.
 */
export function DiscussTaskDialog({
  task,
  onClose,
  onLinked,
}: {
  task: Pick<TaskView, "id" | "title">;
  onClose: () => void;
  onLinked: (thread: TaskThreadLink) => void;
}) {
  const channels = useChannels();
  const link = useLinkTaskThread();
  // One key for each dialog: a double click or a retry after a lost answer starts no second Thread.
  const [idempotencyKey] = useState(() => newId("discuss"));
  const [selected, setSelected] = useState("");
  const open = (channels.data ?? []).filter((c) => !c.archived);
  const chosen = open.find((c) => c.slug === selected) ?? open[0];

  const submit = () => {
    if (!chosen || link.isPending) return;
    link.mutate(
      { task: task.id, body: { channel: chosen.slug, idempotencyKey } },
      { onSuccess: ({ thread }) => (thread ? onLinked(thread) : undefined) },
    );
  };

  return (
    // A request that started cannot be cancelled, so the dialog waits for its answer.
    <Dialog open onOpenChange={(next: boolean) => (next || link.isPending ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discuss Task</DialogTitle>
          <DialogDescription>
            {chosen ? `Start a Thread in #${chosen.slug} about ${task.title}.` : `Start a Thread about ${task.title}.`}
          </DialogDescription>
        </DialogHeader>
        {chosen ? (
          <Field>
            <FieldLabel>Channel</FieldLabel>
            <FilterSelect
              label="Channel"
              options={open.map((c) => ({ value: c.slug, label: `#${c.slug}` }))}
              value={chosen.slug}
              onValueChange={setSelected}
            />
          </Field>
        ) : channels.data ? (
          <Text className="text-sm text-muted-foreground">You have no open Channel. Create one first.</Text>
        ) : channels.isError || channels.isPaused ? (
          <LoadFailure subject="Channels" onRetry={() => void channels.refetch()} />
        ) : (
          <Spinner />
        )}
        {link.error ? (
          <Text className="text-sm text-destructive">
            {taskActionError(link.error, "Couldn't start the Thread. Try again.")}
          </Text>
        ) : null}
        <DialogFooter>
          <Button variant="outline" disabled={link.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!chosen} loading={link.isPending} loadingLabel="Starting…" onClick={submit}>
            Discuss
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
