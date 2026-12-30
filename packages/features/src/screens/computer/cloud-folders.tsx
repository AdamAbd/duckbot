import { useComputerAction } from "@duckbot/data";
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
import { Ellipsis, Plus } from "lucide-react";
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
  const action = useComputerAction();
  const send = useOneClick(action);
  const account = view.account ?? "PRIMARY";
  const [previous, setPrevious] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const open = (path: string) => {
    action.reset();
    setPrevious(path);
    setFolder(path);
  };
  const close = () => {
    action.reset();
    setPrevious(null);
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
    if (disabled) return;
    send(previous ? { action: "folder", account, folder, previous } : { action: "add-folder", account, folder }, close);
  };
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Folders"
        action={
          <Button
            variant="outline"
            size="icon-sm"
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
                return {
                  ...folderRow({ path, name: path }, users, i === 0 ? "Working folder" : ""),
                  actions: users.length ? undefined : (
                    <DropdownMenu>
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
                          onSelect={() => send({ action: "remove-folder", account, folder: path })}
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
      <Text className="text-sm text-muted-foreground">Bots can use these folders and everything in them.</Text>
      {previous !== null ? (
        <FormDialog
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
            label="Folder"
            placeholder="projects/app"
            autoFocus
            value={folder}
            error={error}
            hint={
              previous
                ? "New Runs use this folder. Files in the old folder stay."
                : "Use a relative path inside the Bot folder."
            }
            onChange={setFolder}
            onEnter={save}
          />
        </FormDialog>
      ) : action.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
