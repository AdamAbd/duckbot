import { useCreateTask } from "@duckbot/data";
import type { TaskStatus, TaskView } from "@duckbot/domain";
import { ActionDialog, Field, FieldLabel, FilterSelect, Input } from "@duckbot/ui";
import { useState } from "react";
import { characterOf, useBotIndex } from "../desk/shared";
import { errorMessage } from "../settings/parts";
import { STATUS_LABELS, STATUSES } from "./task-lines";

/**
 * `New task` on `/tasks` (M7): a title, the Bot that owns it, and a status. Labels come later in the detail.
 * The Bot is already selected: the Bot of the active filter, or the Chief of Staff.
 * The screen mounts it only while open, so each opening starts empty.
 */
export function NewTaskDialog({
  open,
  onOpenChange,
  defaultBot,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultBot?: string | undefined;
  onCreated?: (task: TaskView) => void;
}) {
  const bots = useBotIndex();
  const create = useCreateTask();
  const [title, setTitle] = useState("");
  const [bot, setBot] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const wanted = bot || defaultBot || "";
  const owner = bots.bySlug.get(wanted) ?? bots.list.find((b) => b.role === "chief-of-staff") ?? bots.list[0];
  const chosen = owner?.slug ?? wanted;

  const submit = () => {
    const value = title.trim();
    if (!value || !chosen || create.isPending) return;
    create.mutate(
      { bot: chosen, title: value, status },
      {
        onSuccess: (task) => {
          onOpenChange(false);
          onCreated?.(task as TaskView);
        },
      },
    );
  };

  return (
    <ActionDialog
      wide
      open={open}
      onOpenChange={onOpenChange}
      title="New task"
      error={create.error ? errorMessage(create.error) : null}
      primaryAction={{
        label: "Create task",
        disabled: !title.trim() || !chosen,
        loading: create.isPending,
        loadingLabel: "Creating…",
        onAction: submit,
      }}
    >
      <Field>
        <FieldLabel className="leading-5" htmlFor="task-title">
          Title
        </FieldLabel>
        <Input
          id="task-title"
          aria-label="Title"
          value={title}
          placeholder="What needs doing?"
          onChange={(e: { target: { value: string } }) => setTitle(e.target.value)}
          onKeyDown={(e: { key: string }) => {
            if (e.key === "Enter") submit();
          }}
        />
      </Field>
      <Field orientation="horizontal" className="-mt-3 -mb-2 gap-3 md:my-0">
        <FieldLabel className="text-muted-foreground font-normal leading-5">Bot</FieldLabel>
        <FilterSelect
          plain
          label="Bot"
          options={bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) }))}
          value={chosen}
          onValueChange={setBot}
        />
      </Field>
      <Field orientation="horizontal" className="-mt-2 gap-3 md:mt-0">
        <FieldLabel className="text-muted-foreground font-normal leading-5">Status</FieldLabel>
        <FilterSelect
          plain
          label="Status"
          options={STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
          value={status}
          onValueChange={(v) => setStatus(v as TaskStatus)}
        />
      </Field>
    </ActionDialog>
  );
}
