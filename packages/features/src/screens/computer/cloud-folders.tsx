import { usePlatform, useComputerAction } from "@duckbot/data";
import { SandboxFolder, type Bot, type ComputerView } from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  ListSection,
  Text,
} from "@duckbot/ui";
import { Ellipsis, Folder, Plus } from "lucide-react";
import { useState } from "react";
import { errorMessage, TextField } from "../settings/parts";
import { FormDialog } from "../settings/unsaved";
import { FOLDER_ERROR } from "./bridge";
import { folderRow } from "./desktop-folders";
import { useOneClick } from "./one-click";

export function CloudFolders({
  view,
  legacy,
  inUse,
}: {
  view: ComputerView;
  legacy: string[];
  inUse: (path: string) => Bot[];
}) {
  const desktop = usePlatform().kind === "desktop";
  const action = useComputerAction();
  const send = useOneClick(action);
  const target = {
    account: view.account ?? "PRIMARY",
    computerId: view.computer!.id,
    folderRevision: view.folderRevision ?? 0,
  };
  const folderId = (path: string) => view.folders?.find((f) => f.path === path)?.id ?? path;
  // A refresh while the dialog is open must not retarget an edit.
  const [edit, setEdit] = useState<{ target: typeof target; previous: string; id: string } | null>(null);
  const previous = edit?.previous ?? null;
  const [folder, setFolder] = useState("");
  const open = (path: string) => {
    action.reset();
    setEdit({ target, previous: path, id: folderId(path) });
    setFolder(path);
  };
  const close = () => {
    action.reset();
    setEdit(null);
  };
  const paths = [
    ...new Set([
      ...(view.folders?.map((f) => f.path) ?? [view.folder ?? "work"]),
      ...(view.legacyBotFolders ? legacy : []),
    ]),
  ];
  const error =
    !folder || folder === previous
      ? null
      : !SandboxFolder.safeParse(folder).success
        ? FOLDER_ERROR
        : paths.includes(folder)
          ? "This folder is already in the list."
          : null;
  const disabled = !folder || folder === previous || !!error || action.isPending;
  const save = () => {
    if (disabled || !edit) return;
    send(
      previous
        ? { action: "folder", ...edit.target, folder, previous, folderId: edit.id }
        : { action: "add-folder", ...edit.target, folder },
      close,
    );
  };
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Folders"
        action={
          <Button
            variant="outline"
            size={!desktop ? "icon" : "icon-sm"}
            className="rounded-full"
            aria-label="Add folder"
            disabled={action.isPending}
            onClick={() => open("")}
          >
            <Icon as={Plus} />
          </Button>
        }
        items={
          paths.length
            ? paths.map((path, i) => {
                const users = inUse(path);
                const row = folderRow({ path, name: path }, users, i === 0 ? "Working folder" : "", !desktop ? 28 : 24);
                if (users.length) return row;
                return {
                  ...row,
                  actions: (
                    <DropdownMenu key={JSON.stringify([target.computerId, target.folderRevision, folderId(path)])}>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={path + " options"}
                            disabled={action.isPending}
                          >
                            <Icon as={Ellipsis} />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => open(path)}>Change folder</DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() =>
                            send({ action: "remove-folder", ...target, folder: path, folderId: folderId(path) })
                          }
                        >
                          Remove folder
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ),
                };
              })
            : [{ id: "empty", title: "No folders" }]
        }
      />
      <Text className="text-sm text-muted-foreground">
        {!desktop
          ? "Bots can use these folders and everything inside them."
          : "Bots can use these folders and everything in them."}
      </Text>
      {previous !== null ? (
        <FormDialog
          wide
          secondaryAction={null}
          title={previous ? "Change folder" : "Add folder"}
          description={"On " + view.computer?.name}
          onClose={close}
          unsaved={folder !== previous}
          error={action.error ? errorMessage(action.error) : null}
          primaryAction={{
            label: "Save",
            loadingLabel: "Saving…",
            loading: action.isPending,
            disabled,
            onAction: save,
          }}
        >
          <TextField
            id="computer-folder"
            leading={
              <Box className="pl-2 pr-1">
                <Icon as={Folder} />
              </Box>
            }
            label="Folder"
            placeholder="projects/app"
            autoFocus
            value={folder}
            error={error}
            onChange={setFolder}
            onEnter={save}
          />
          {!error ? (
            <Text className="text-sm text-muted-foreground">
              {previous
                ? "New Runs use this folder. Files in the old folder stay."
                : "Use a relative path inside the Bot folder."}
            </Text>
          ) : null}
        </FormDialog>
      ) : action.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
