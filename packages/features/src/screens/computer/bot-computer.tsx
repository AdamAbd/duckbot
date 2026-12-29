import { useBotSettings, useComputers, useModelSlots, useUpdateBotSettings } from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  interactiveBrain,
  SandboxFolder,
  type BotSettings,
  type ComputerView,
  type ExecutionTarget,
} from "@duckbot/domain";
import { Box, Button, ChoiceSection, Icon, ListSection, Text } from "@duckbot/ui";
import { Cloud, Folder, Laptop, Monitor, Plus } from "lucide-react";
import { NotReady, TextField, errorMessage } from "../settings/parts";
import { useUnsaved } from "../settings/unsaved";
import { useState } from "react";
import { displayPath, FOLDER_ERROR, useBridge } from "./bridge";
import { slotComputer } from "./agent-computers";
import { desktopOf } from "./computer-name";

export interface BotComputerProps {
  /** Bot slug. */
  bot: string;
  botName: string;
  /** Instabox `Connect` when no Computer exists yet (open Settings > Computers). */
  onConnectComputer?: () => void;
}

const PRESENCE = { online: "Online", asleep: "Asleep", offline: "Offline" } as const;

const CLOUD_STATUS: Record<ComputerView["status"], string> = {
  none: "Not ready",
  creating: "Starting",
  running: "Online",
  paused: "Paused",
  error: "Could not connect",
};

/** The Sandbox folder of the selected account. Empty: the default of the Sandbox. */
const savedFolder = (settings: BotSettings | undefined) =>
  settings?.sandboxFolders?.[settings.sandboxAccount ?? "PRIMARY"] ?? "";

/** The value of the private folder of the Bot. A path starts with `/` or a drive. */
const PRIVATE = "@private";

/**
 * Bot Panel > Computers (Figma 12.02 J8, 12.04 N8): `Where <Bot> runs commands and Skills.` `Runs on` (Desktop,
 * Instabox or cloud), and `Folders` with the one where the Bot starts. The folders come only from the Desktop app
 * allowlist (`DesktopView.folders`). The server checks the choice when it saves it, and again when a Run starts.
 */
export function BotComputer({ bot, botName, onConnectComputer }: BotComputerProps) {
  const settings = useBotSettings(bot);
  const computers = useComputers();
  const slots = useModelSlots().data;
  const update = useUpdateBotSettings(bot);
  const local = useBridge();
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The button that started the last request. The choices on this page save in the background. */
  const [started, setStarted] = useState<"start" | "folder" | null>(null);
  const waiting = update.isPending ? started : null;
  const { leave, question } = useUnsaved(draft !== null && draft !== savedFolder(settings.data));
  if (!settings.data || !computers.data) return <NotReady queries={[settings, computers]} />;
  const desktops = computers.data.desktops;
  const chosen = settings.data;
  const desktop = desktopOf(chosen, desktops);
  // The Model picker selects this computer, so `Runs on` does not change it.
  const active = slots && interactiveBrain(slots, chosen.brain);
  const agentOn = active ? slotComputer(computers.data, active).computer : undefined;
  const boxes = (computers.data.sandboxes ?? [computers.data.computer]).filter((v) => v.hasKey && v.computer);
  const hasComputer = boxes.length > 0;
  const execution = chosen.execution;
  const folders = desktop?.folders ?? [];
  const account = chosen.sandboxAccount ?? "PRIMARY";
  const currentFolder = savedFolder(chosen);
  const sandboxFolder = draft ?? currentFolder;
  const folderValid = !sandboxFolder || SandboxFolder.safeParse(sandboxFolder).success;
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
    ...desktops.map((d) => ({
      value: "desktop:" + d.id,
      title: d.name,
      description: PRESENCE[d.presence],
      icon: <Icon as={Laptop} className="size-4" />,
    })),
    ...boxes.map((b) => ({
      value: "computer:" + (b.account ?? "PRIMARY"),
      title: "Instabox · " + b.computer!.name,
      description: [
        "Cloud computer",
        ...(b.account && b.account !== "PRIMARY" ? [b.account] : []),
        CLOUD_STATUS[b.status],
      ].join(" · "),
      icon: <Icon as={Monitor} className="size-4" />,
    })),
    {
      value: "cloud",
      title: "Duck Bot cloud",
      description: "No commands or coding agents",
      icon: <Icon as={Cloud} className="size-4" />,
    },
  ];
  const start = chosen.workingFolder;
  /** The saved folder, when the Desktop does not allow it now. */
  const blocked = start && !folders.some((f) => f.path === start) ? start : null;
  const folderIcon = <Icon as={Folder} className="size-4" />;
  const folderOptions = [
    {
      value: PRIVATE,
      title: "Private folder",
      description: start ? `Only ${botName} uses it` : "Starts here",
      icon: folderIcon,
    },
    ...folders.map((f) => ({
      value: f.path,
      title: displayPath(f.path),
      ...(f.path === start ? { description: "Starts here" } : {}),
      icon: folderIcon,
    })),
    // The saved choice stays on the page, but the User cannot select it again.
    ...(blocked
      ? [
          {
            value: blocked,
            title: displayPath(blocked),
            description: "Not allowed now",
            icon: folderIcon,
            disabled: true,
          },
        ]
      : []),
  ];
  return (
    <Box className="flex flex-col gap-6">
      <Text className="text-sm text-muted-foreground">{`Where ${botName} runs commands and Skills.`}</Text>
      {active?.agent && agentOn ? (
        <Text className="text-sm text-muted-foreground">
          {`${CODING_AGENT_LABELS[active.agent]} chat runs on ${agentOn.name}. Change it in Models.`}
        </Text>
      ) : null}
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
        onValueChange={(v) =>
          leave(() => {
            setDraft(null);
            const [target, id] = v.split(":");
            setStarted(null);
            update.mutate({
              execution: target as ExecutionTarget,
              desktopId: target === "desktop" ? id : null,
              ...(target === "computer" ? { sandboxAccount: id } : {}),
            });
          })
        }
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
        <Box className="flex flex-col gap-2">
          <ChoiceSection
            legend="Folders"
            {...(here
              ? {
                  action: (
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="rounded-full"
                      aria-label="Add folder"
                      onClick={() => void chooseFolder()}
                    >
                      <Icon as={Plus} />
                    </Button>
                  ),
                }
              : {})}
            options={folderOptions}
            value={start ?? PRIVATE}
            onValueChange={(v) => {
              setStarted(null);
              update.mutate(
                { desktopId: desktop.id, workingFolder: v === PRIVATE ? null : v },
                // The Desktop can refuse a folder that this list still shows.
                { onError: () => void computers.refetch() },
              );
            }}
          />
          <Text className="text-sm text-muted-foreground">
            {blocked
              ? `${desktop.name} does not allow ${displayPath(blocked)} now. Choose another folder.`
              : folders.length > 0
                ? `${botName} can use all of these folders and everything inside them.`
                : "Allow a project folder in the Desktop app on this computer."}
          </Text>
        </Box>
      ) : null}
      {failed ? <Text className="text-sm text-destructive">Check folder access and try again.</Text> : null}
      {execution === "desktop" && desktop && start && !blocked ? (
        <Button
          variant="outline"
          size="sm"
          disabled={update.isPending}
          loading={waiting === "start"}
          loadingLabel="Starting…"
          onClick={() => {
            setStarted("start");
            update.mutate({ desktopId: desktop.id, workingFolder: start });
          }}
        >
          Start a new coding task
        </Button>
      ) : null}
      {execution === "computer" ? (
        <Box className="flex flex-col gap-2">
          <TextField
            id="sandbox-folder"
            label="Working folder"
            value={sandboxFolder}
            placeholder={boxes.find((b) => (b.account ?? "PRIMARY") === account)?.folder ?? "work"}
            error={folderValid ? null : FOLDER_ERROR}
            hint="Use a relative path for this Bot. Leave it empty to use the Sandbox default."
            onChange={setDraft}
          />
          <Button
            size="sm"
            disabled={update.isPending || sandboxFolder === currentFolder || !folderValid}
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
      {question}
    </Box>
  );
}
