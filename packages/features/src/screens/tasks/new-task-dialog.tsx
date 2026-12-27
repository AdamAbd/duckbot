import { useCreateTask } from "@duckbot/data";
import type { TaskView } from "@duckbot/domain";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  FilterSelect,
  Input,
  Text,
} from "@duckbot/ui";
import { useState } from "react";
import { characterOf, useBotIndex } from "../desk/shared";
import { errorMessage } from "../settings/parts";

/**
 * `New task` on `/tasks` (M7): a title and the Bot that owns it. Labels come later in the detail.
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
  const chosen = bot || defaultBot || bots.list[0]?.slug || "";

  const submit = () => {
    const value = title.trim();
    if (!value || !chosen || create.isPending) return;
    create.mutate(
      { bot: chosen, title: value },
      {
        onSuccess: (task) => {
          onOpenChange(false);
          onCreated?.(task as TaskView);
        },
      },
    );
  };

  return (
    // A request that started cannot stop, so the dialog waits for its answer.
    <Dialog open={open} onOpenChange={(next: boolean) => (create.isPending && !next ? undefined : onOpenChange(next))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="task-title">Title</FieldLabel>
          <Input
            id="task-title"
            value={title}
            placeholder="What needs doing?"
            onChange={(e: { target: { value: string } }) => setTitle(e.target.value)}
            onKeyDown={(e: { key: string }) => {
              if (e.key === "Enter") submit();
            }}
          />
        </Field>
        <Field>
          <FieldLabel>Bot</FieldLabel>
          <FilterSelect
            label="Bot"
            options={bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) }))}
            value={chosen}
            onValueChange={setBot}
          />
        </Field>
        {create.error ? <Text className="text-sm text-destructive">{errorMessage(create.error)}</Text> : null}
        <DialogFooter>
          <Button variant="outline" disabled={create.isPending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!title.trim() || !chosen}
            loading={create.isPending}
            loadingLabel="Adding…"
            onClick={submit}
          >
            Add task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
