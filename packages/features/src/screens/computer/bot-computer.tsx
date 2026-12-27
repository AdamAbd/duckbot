import { useBotSettings, useComputers, useUpdateBotSettings } from "@duckbot/data";
import { SandboxFolder, type ExecutionTarget } from "@duckbot/domain";
import {
  Box,
  Input,
  Button,
  ChoiceSection,
  Icon,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from "@duckbot/ui";
import { Folder } from "lucide-react";
import { ErrorState, LoadingRows, errorMessage } from "../settings/parts";
import { useState } from "react";
import { displayPath, useBridge } from "./bridge";

export interface BotComputerProps {
  /** Bot slug. */
  bot: string;
  botName: string;
  /** Instabox `Connect` when no Computer exists yet (open Settings > Computers). */
  onConnectComputer?: () => void;
}

const PRESENCE = { online: "Online", asleep: "Asleep", offline: "Offline" } as const;

/**
 * Bot Panel > Computers (J8): `Where <Bot> runs commands and Skills.` Runs on (Desktop, Instabox
 * or cloud) and the Working folder. The folder list comes only from the Desktop app allowlist
 * (`DesktopView.folders`); the server checks it again when a Run starts.
 */
export function BotComputer({ bot, botName, onConnectComputer }: BotComputerProps) {
  const settings = useBotSettings(bot);
  const computers = useComputers();
  const update = useUpdateBotSettings(bot);
  const local = useBridge();
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The button that started the last request. The choices on this page save in the background. */
  const [started, setStarted] = useState<"start" | "folder" | null>(null);
  const waiting = update.isPending ? started : null;
  if (settings.isLoading || computers.isLoading) return <LoadingRows />;
  if (settings.error) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  if (computers.error) return <ErrorState error={computers.error} onRetry={() => computers.refetch()} />;
  const desktops = computers.data!.desktops;
  const chosen = settings.data!;
  const desktop = chosen.desktopId
    ? desktops.find((d) => d.id === chosen.desktopId)
    : (desktops.find((d) => d.presence === "online") ?? desktops[0]);
  const boxes = (computers.data!.sandboxes ?? [computers.data!.computer]).filter((v) => v.hasKey && v.computer);
  const hasComputer = boxes.length > 0;
  const execution = chosen.execution;
  const folders = desktop?.folders ?? [];
  const account = chosen.sandboxAccount ?? "PRIMARY";
  const currentFolder = chosen.sandboxFolders?.[account] ?? "";
  const sandboxFolder = draft ?? currentFolder;
  const here = local && desktop && local.status?.desktopId === desktop.id ? local.bridge : null;
  async function chooseFolder() {
    if (!here || !desktop) return;
    setFailed(false);
    try {
      const folder = await here.addFolder();
      if (!folder) return;
      await computers.refetch();
      setStarted(null);
      await update.mutateAsync({ desktopId: desktop.id, workingFolder: folder.path });
    } catch {
      setFailed(true);
    }
  }
  const options = [
    ...desktops.map((d) => ({ value: "desktop:" + d.id, title: d.name, description: PRESENCE[d.presence] })),
    ...boxes.map((b) => ({
      value: "computer:" + (b.account ?? "PRIMARY"),
      title: "Instabox · " + b.computer!.name,
      description: [b.account, b.status, b.folder ?? "work"].filter(Boolean).join(" · "),
    })),
    { value: "cloud", title: "Duck Bot cloud", description: "No commands or coding agents" },
  ];
  return (
    <Box className="flex flex-col gap-6">
      <Text className="text-sm text-muted-foreground">{`Where ${botName} runs commands and Skills.`}</Text>
      <ChoiceSection
        legend="Runs on"
        options={options}
        value={
          execution === "cloud"
            ? execution
            : execution === "desktop"
              ? "desktop:" + desktop?.id
              : "computer:" + (chosen.sandboxAccount ?? "PRIMARY")
        }
        onValueChange={(v) => {
          setDraft(null);
          const [target, id] = v.split(":");
          setStarted(null);
          update.mutate({
            execution: target as ExecutionTarget,
            desktopId: target === "desktop" ? id : null,
            ...(target === "computer" ? { sandboxAccount: id } : {}),
          });
        }}
      />
      {!hasComputer ? (
        <ListSection
          items={[
            {
              id: "instabox",
              title: "Instabox",
              description: "Runs commands and coding agents in the cloud",
              actions: onConnectComputer ? (
                <Button variant="outline" size="sm" onClick={onConnectComputer}>
                  Connect
                </Button>
              ) : undefined,
            },
          ]}
        />
      ) : null}
      {desktop && execution === "desktop" ? (
        <ListSection
          legend="Files"
          items={[
            {
              id: "working-folder",
              media: <Icon as={Folder} className="size-4" />,
              title: "Working folder",
              description: chosen.workingFolder
                ? folders.some((f) => f.path === chosen.workingFolder)
                  ? "Only this Bot uses this selection."
                  : "Folder access removed. Choose another folder."
                : "Private to this Bot. Choose a project only when needed.",
              actions: (
                <Select
                  value={chosen.workingFolder ?? "@private"}
                  onValueChange={(v: string) => {
                    if (v === "@choose") return void chooseFolder();
                    setStarted(null);
                    update.mutate({ desktopId: desktop.id, workingFolder: v === "@private" ? null : v });
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label="Working folder"
                    className="rounded-control max-w-48 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate"
                  >
                    <SelectValue placeholder="Choose" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    <SelectItem value="@private">Bot folder (Default)</SelectItem>
                    {folders.map((f) => (
                      <SelectItem key={f.path} value={f.path}>
                        {displayPath(f.path)}
                      </SelectItem>
                    ))}
                    {here ? <SelectItem value="@choose">Choose another folder</SelectItem> : null}
                  </SelectContent>
                </Select>
              ),
            },
          ]}
        />
      ) : null}
      {failed ? <Text className="text-sm text-destructive">Check folder access and try again.</Text> : null}
      {execution === "desktop" &&
      chosen.workingFolder &&
      desktop &&
      folders.some((f) => f.path === chosen.workingFolder) ? (
        <Button
          variant="outline"
          size="sm"
          disabled={update.isPending}
          loading={waiting === "start"}
          loadingLabel="Starting…"
          onClick={() => {
            setStarted("start");
            update.mutate({ desktopId: desktop.id, workingFolder: chosen.workingFolder });
          }}
        >
          Start a new coding task
        </Button>
      ) : null}
      {execution === "computer" ? (
        <Box className="flex flex-col gap-2">
          <Text className="text-sm font-medium">Working folder</Text>
          <Input
            aria-label="Sandbox working folder"
            value={sandboxFolder}
            placeholder={boxes.find((b) => (b.account ?? "PRIMARY") === account)?.folder ?? "work"}
            onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
          />
          <Text className="text-sm text-muted-foreground">
            Use a relative path for this Bot. Leave it empty to use the Sandbox default.
          </Text>
          <Button
            size="sm"
            disabled={
              update.isPending ||
              sandboxFolder === currentFolder ||
              (!!sandboxFolder && !SandboxFolder.safeParse(sandboxFolder).success)
            }
            loading={waiting === "folder"}
            loadingLabel="Saving…"
            onClick={() => {
              setStarted("folder");
              update.mutate(
                { sandboxAccount: account, sandboxFolder: sandboxFolder || null },
                { onSuccess: () => setDraft(null) },
              );
            }}
          >
            Save folder
          </Button>
        </Box>
      ) : null}
      {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
    </Box>
  );
}
