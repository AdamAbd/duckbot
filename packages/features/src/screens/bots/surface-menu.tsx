import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldError,
  FieldLabel,
  Icon,
  Input,
} from "@duckbot/ui";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, errorMessage } from "../settings/parts";

/**
 * More menu of a Group or Channel: `Rename`, `Archive` (or `Unarchive`), `Delete`. Delete asks
 * first and is the only red item (calm UI rule: red only for destructive actions).
 */
export function SurfaceMenu({
  kind,
  name,
  archived,
  onRename,
  onArchive,
  onDelete,
  renameError,
  savingName,
  removing,
  error,
}: {
  kind: "Group" | "Channel";
  name: string;
  archived: boolean;
  /** Call `done` after the server saved the name: it closes the dialog. */
  onRename: (name: string, done: () => void) => void;
  renameError: unknown;
  onArchive: (archived: boolean) => void;
  onDelete: () => void;
  /** The server saves the new name. */
  savingName: boolean;
  /** The server deletes it. */
  removing: boolean;
  error: unknown;
}) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState(name);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${kind} options`}>
            <Icon as={Ellipsis} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setDraft(name);
              setRenaming(true);
            }}
          >
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onArchive(!archived)}>
            {archived ? "Unarchive" : "Archive"}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={renaming} onOpenChange={(open: boolean) => (savingName && !open ? undefined : setRenaming(open))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Rename ${kind.toLowerCase()}`}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="surface-name">Name</FieldLabel>
            <Input
              id="surface-name"
              value={draft}
              onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
            />
            {renameError ? <FieldError>{errorMessage(renameError)}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button variant="outline" disabled={savingName} onClick={() => setRenaming(false)}>
              Cancel
            </Button>
            <Button
              disabled={!draft.trim()}
              loading={savingName}
              loadingLabel="Saving…"
              onClick={() => onRename(draft.trim(), () => setRenaming(false))}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${name}?`}
        description={`This deletes the ${kind.toLowerCase()} and its messages. The Bots stay.`}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={removing}
        error={error ? errorMessage(error) : null}
        onConfirm={onDelete}
      />
    </>
  );
}
