import { useDesktopFolder, usePlatform } from "@duckbot/data";
import type { Bot, DesktopView } from "@duckbot/domain";
import {
  ActionDialog,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Box,
  DuckAvatar,
  Button,
  Icon,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  InlineEmpty,
} from "@duckbot/ui";
import { Folder, Ellipsis, Plus } from "lucide-react";
import { useState } from "react";
import { FormDialog } from "../settings/unsaved";
import { errorMessage, TextField } from "../settings/parts";
import { useOneClick } from "./one-click";
import { botCharacter } from "../bots/contacts";
import { displayPath, useBridge } from "./bridge";

export function folderRow(
  folder: { name: string; path: string },
  users: Bot[],
  description = displayPath(folder.path),
  avatarSize = 24,
) {
  const first = users[0];
  const detail = description === folder.name ? undefined : description;
  return {
    id: folder.path,
    title: folder.name,
    media: <Icon as={Folder} className="size-4" />,
    actions: first ? <DuckAvatar character={botCharacter(first)} size={avatarSize} /> : undefined,
    description: first ? "In use by " + [...new Set(users.map((bot) => bot.name))].join(", ") : detail,
  };
}

const READ_WRITE = "read-write";
const NO_ACCESS = "none";

/**
 * Folders (F3), Desktop app only: "Only here, in the Desktop app. Choose what your Bots can open
 * on <device>." Each allowed folder is `Read and write`; choosing `No access` removes it
 * (`removeFolder`). `Add folder` opens the native picker (`addFolder`); the WebView never sends a
 * path. On web and mobile this renders nothing: folder access is never set there.
 */
export function DesktopFolders({
  desktop,
  inUse,
  refreshRuns,
}: { desktop?: DesktopView; inUse?: (path: string) => Bot[]; refreshRuns?: () => void } = {}) {
  const local = useBridge();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (!local) return null;
  const { bridge, status } = local;
  const folders = status?.folders ?? [];
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(null);
    void fn()
      .then(() => bridge.status())
      .catch((error: unknown) => {
        if (error === "folder in use") {
          refreshRuns?.();
          setFailure("Stop the Run before you remove this folder.");
        } else {
          setFailure("Could not change the folder access. Try again.");
        }
      })
      .finally(() => setBusy(false));
  };
  return (
    <Box className="flex flex-col gap-4">
      <Box className="flex flex-col gap-1">
        <Text as="h3" className="text-2xl font-medium">
          Folders
        </Text>
        <Text className="text-sm text-muted-foreground">
          {`Only here, in the Desktop app. Choose what your Bots can open on ${status?.deviceName ?? "this Desktop"}.`}
        </Text>
      </Box>
      {desktop?.folderRequest ? <ListSection items={[pendingRow(desktop, desktop.folderRequest)]} /> : null}
      {folders.length === 0 ? (
        <InlineEmpty
          title="No access"
          description="Bots can chat in private folders. Allow a project to work on its files."
        />
      ) : (
        <ListSection
          legend={status?.deviceName}
          items={folders.map((f) => {
            const using = inUse?.(f.path) ?? [];
            const row = folderRow(f, using);
            if (using.length) return row;
            return {
              ...row,
              actions: (
                <Select
                  value={READ_WRITE}
                  disabled={busy}
                  onValueChange={(v: string) => {
                    if (v === NO_ACCESS) run(() => bridge.removeFolder(f.id));
                  }}
                >
                  <SelectTrigger size="sm" aria-label={`Access to ${f.name}`} className="rounded-control">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    <SelectItem value={READ_WRITE}>Read and write</SelectItem>
                    <SelectItem value={NO_ACCESS}>No access</SelectItem>
                  </SelectContent>
                </Select>
              ),
            };
          })}
        />
      )}
      <Box className="flex flex-row gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => bridge.addFolder())}>
          Add folder
        </Button>
        {desktop?.canRequestFolder ? <RequestDialog desktop={desktop} local /> : null}
      </Box>
      {failure ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{failure}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function RemoteFolders({
  desktop,
  inUse,
  refreshRuns,
}: {
  desktop: DesktopView;
  inUse: (path: string) => Bot[];
  refreshRuns: () => void;
}) {
  const kind = usePlatform().kind;
  const action = useDesktopFolder(desktop.id);
  const request = desktop.folderRequest;

  const send = useOneClick(action);
  const [target, setTarget] = useState<{ path: string; updatedAt: number } | null>(null);
  const close = () => {
    setTarget(null);
    action.reset();
  };
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Folders"
        action={desktop.canRequestFolder ? <RequestDialog desktop={desktop} /> : undefined}
        items={[
          ...(request
            ? [pendingRow(desktop, request)]
            : desktop.folders.length
              ? []
              : [{ id: "none", title: "No access" }]),
          ...desktop.folders.map((f) => {
            const users = inUse(f.path);
            const label = displayPath(f.path);
            const row = folderRow({ ...f, name: label }, users, label, kind === "desktop" ? 24 : 28);
            if (users.length || !desktop.canRemoveFolder || !desktop.foldersUpdatedAt) return row;
            const updatedAt = Date.parse(desktop.foldersUpdatedAt);
            return {
              ...row,
              actions: (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button variant="ghost" size="icon-sm" aria-label={label + " options"}>
                        <Icon as={Ellipsis} />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem variant="destructive" onSelect={() => setTarget({ path: f.path, updatedAt })}>
                      Remove folder
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ),
            };
          }),
        ]}
      />
      {desktop.folders.length ? (
        <Text className="text-sm text-muted-foreground">
          {desktop.canRemoveFolder
            ? "Bots can use these folders and everything inside them."
            : "Update Desktop to remove a folder from here."}
        </Text>
      ) : null}
      {!target && action.error ? <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text> : null}
      {target ? (
        <ActionDialog
          open
          danger
          wide
          onOpenChange={(open) => {
            if (!open) close();
          }}
          title="Remove this folder?"
          description={
            "Bots can no longer use " + displayPath(target.path) + ". Your files stay on " + desktop.name + "."
          }
          secondaryAction={{ label: "Keep", onAction: close }}
          primaryAction={{
            label: "Remove",
            loading: action.isPending,
            loadingLabel: "Removing…",
            onAction: () => {
              refreshRuns();
              send({ action: "remove", ...target }, close);
            },
          }}
          error={action.error ? errorMessage(action.error) : undefined}
        />
      ) : null}
    </Box>
  );
}

function RequestDialog({ desktop, local = false }: { desktop: DesktopView; local?: boolean }) {
  const kind = usePlatform().kind;
  const action = useDesktopFolder(desktop.id);
  const send = useOneClick(action);
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState("");
  const ask = (value: string) => {
    if (!value.trim() || value.length > 1024 || action.isPending) return;
    send({ action: "request", path: value, surface: kind }, () => {
      setAdding(false);
      setPath("");
    });
  };

  return (
    <>
      {local ? (
        <Button variant="outline" size="sm" disabled={!!desktop.folderRequest} onClick={() => setAdding(true)}>
          Enter path
        </Button>
      ) : (
        <Button
          variant="outline"
          size={kind === "desktop" ? "icon-sm" : "icon"}
          className="rounded-full"
          aria-label="Add folder"
          disabled={!!desktop.folderRequest}
          onClick={() => {
            action.reset();
            setAdding(true);
          }}
        >
          <Icon as={Plus} />
        </Button>
      )}
      {adding ? (
        <FormDialog
          wide
          title="Add a folder"
          description={"On " + desktop.name}
          secondaryAction={null}
          unsaved={!!path}
          onClose={() => {
            setAdding(false);
            setPath("");
            action.reset();
          }}
          error={action.error ? errorMessage(action.error) : null}
          primaryAction={{
            label: "Send request",
            loading: action.isPending,
            loadingLabel: "Sending…",
            disabled: !path.trim() || path.length > 1024,
            onAction: () => ask(path),
          }}
        >
          <TextField
            id="desktop-folder"
            label="Folder"
            autoFocus
            leading={
              <Box className={kind === "mobile" ? "pl-1" : "pl-1.5 pr-1"}>
                <Icon as={Folder} className="text-foreground" />
              </Box>
            }
            placeholder="~/Work/site"
            value={path}
            onChange={setPath}
            onEnter={() => ask(path)}
            error={path.length > 1024 ? "Use at most 1024 characters." : null}
          />
          <Text className="text-sm text-muted-foreground">
            {desktop.name + " asks you to allow it. You have 24 hours."}
          </Text>
        </FormDialog>
      ) : null}
    </>
  );
}

type RequestRow = NonNullable<DesktopView["folderRequest"]>;
function pendingRow(desktop: DesktopView, request: RequestRow) {
  return {
    id: request.id,
    title: request.path,
    media: <Icon as={Folder} className="size-4" />,
    description: request.failed
      ? "Check the folder on " + desktop.name
      : request.expired
        ? "No yes in 24 hours"
        : "Allow it on " + desktop.name,
    actions: <RequestActions desktop={desktop} request={request} />,
  };
}

function RequestActions({ desktop, request }: { desktop: DesktopView; request: RequestRow }) {
  const kind = usePlatform().kind;
  const action = useDesktopFolder(desktop.id);
  const send = useOneClick(action);
  const retry = request.expired || request.failed;
  return (
    <>
      <Box className="flex flex-row gap-1">
        {retry ? (
          <Button
            size="sm"
            variant="outline"
            disabled={action.isPending}
            onClick={() => send({ action: "request", path: request.path, surface: kind })}
          >
            Ask again
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={action.isPending}
          onClick={() => send({ action: "cancel", id: request.id })}
        >
          Cancel
        </Button>
      </Box>
      {action.error ? <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text> : null}
    </>
  );
}
