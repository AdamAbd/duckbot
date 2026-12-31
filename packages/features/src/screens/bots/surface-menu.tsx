import {
  ActionDialog,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldError,
  FieldLabel,
  Icon,
  Input,
  PLATFORM,
} from "@duckbot/ui";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, errorMessage, submitOnEnter } from "../settings/parts";

/** The request of one dialog. `reset` removes the error of an earlier try. */
interface Request {
  isPending: boolean;
  error: unknown;
  reset: () => void;
}

/**
 * More menu of a Group or Channel: `Rename`, `Who replies` (Group only), `Archive` (or `Unarchive`),
 * `Delete`. Delete asks first and is the only red item (calm UI rule: red only for destructive actions).
 */
export function SurfaceMenu({
  kind,
  name,
  archived,
  rename,
  onRename,
  onWhoReplies,
  onArchive,
  remove,
  onDelete,
}: {
  kind: "Group" | "Channel";
  /** Channel: without `#`. */
  name: string;
  archived: boolean;
  rename: Request;
  /** Call `done` after the server saved the name: it closes the dialog. */
  onRename: (name: string, done: () => void) => void;
  onWhoReplies?: () => void;
  onArchive: (archived: boolean) => void;
  remove: Request;
  onDelete: () => void;
}) {
  const native = (PLATFORM as string) === "native";
  const row = native ? undefined : "h-9 px-2.5";
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState(name);
  const save = () => {
    if (draft.trim() && !rename.isPending) onRename(draft.trim(), () => setRenaming(false));
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={native ? "size-10" : "size-9"}
              aria-label={`${kind} options`}
            >
              <Icon as={Ellipsis} className={native ? "size-5" : "size-4.5"} />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className={native ? undefined : "flex w-52 flex-col gap-0.5 p-1.5"}>
          <DropdownMenuItem
            className={row}
            onSelect={() => {
              setDraft(name);
              rename.reset();
              setRenaming(true);
            }}
          >
            Rename
          </DropdownMenuItem>
          {onWhoReplies ? (
            <DropdownMenuItem className={row} onSelect={onWhoReplies}>
              Who replies
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem className={row} onSelect={() => onArchive(!archived)}>
            {archived ? "Unarchive" : "Archive"}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={row}
            variant="destructive"
            onSelect={() => {
              remove.reset();
              setDeleting(true);
            }}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ActionDialog
        open={renaming}
        onOpenChange={setRenaming}
        title={`Rename ${kind}`}
        primaryAction={{
          label: "Save",
          disabled: !draft.trim(),
          loading: rename.isPending,
          loadingLabel: "Saving…",
          onAction: save,
        }}
      >
        <Field>
          <FieldLabel htmlFor="surface-name">{`${kind} name`}</FieldLabel>
          <Input
            id="surface-name"
            value={draft}
            maxLength={80}
            aria-invalid={rename.error ? true : undefined}
            aria-describedby={rename.error ? "surface-name-error" : undefined}
            onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
            {...submitOnEnter(save)}
          />
          {rename.error ? <FieldError id="surface-name-error">{errorMessage(rename.error)}</FieldError> : null}
        </Field>
      </ActionDialog>
      <ConfirmDialog
        wide
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${kind === "Channel" ? "#" : ""}${name}?`}
        description={`This action removes the ${kind} and its conversation. The Bots stay.`}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={onDelete}
      />
    </>
  );
}
