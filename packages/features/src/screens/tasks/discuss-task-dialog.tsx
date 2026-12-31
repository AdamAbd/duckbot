import { useChannels, useLinkTaskThread } from "@duckbot/data";
import type { TaskThreadLink, TaskView } from "@duckbot/domain";
import { ActionDialog, Field, FieldLabel, FilterSelect, Spinner, Text } from "@duckbot/ui";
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
    <ActionDialog
      wide
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title="Discuss Task"
      description={
        chosen ? `Start a Thread in #${chosen.name} about ${task.title}.` : `Start a Thread about ${task.title}.`
      }
      error={link.error ? taskActionError(link.error, "Couldn't start the Thread. Try again.") : null}
      primaryAction={{
        label: "Discuss",
        disabled: !chosen,
        loading: link.isPending,
        loadingLabel: "Starting…",
        onAction: submit,
      }}
    >
      {chosen ? (
        <Field>
          <FieldLabel>Channel</FieldLabel>
          <FilterSelect
            label="Channel"
            options={open.map((c) => ({ value: c.slug, label: `#${c.name}` }))}
            value={chosen.slug}
            onValueChange={setSelected}
          />
        </Field>
      ) : channels.data ? (
        <Text className="text-sm text-muted-foreground">You have no open Channel. Create one first.</Text>
      ) : channels.isError || channels.isPaused ? (
        <LoadFailure subject="Channels" onRetry={() => channels.refetch()} />
      ) : (
        <Spinner />
      )}
    </ActionDialog>
  );
}
