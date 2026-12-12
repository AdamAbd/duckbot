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
  pending,
  error,
}: {
  kind: "Group" | "Channel";
  name: string;
  archived: boolean;
  onRename: (name: string) => void;
  onArchive: (archived: boolean) => void;
  onDelete: () => void;
  pending: boolean;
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
      <Dialog open={renaming} onOpenChange={setRenaming}>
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
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
            <Button
              disabled={!draft.trim() || pending}
              onClick={() => {
                onRename(draft.trim());
                setRenaming(false);
              }}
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
        pending={pending}
        error={error ? errorMessage(error) : null}
        onConfirm={onDelete}
      />
    </>
  );
}
