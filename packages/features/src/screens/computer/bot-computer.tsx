import { OpenScreen } from "./screen-view";
import { useBotSettings, useComputers, useModelSlots, useUpdateBotSettings } from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  interactiveBrain,
  SandboxFolder,
  selectedComputerFolder,
  settingsOnComputer,
  type BotSettings,
  type ComputerView,
  type DesktopView,
  type ExecutionTarget,
} from "@duckbot/domain";
import { Box, Button, ChoiceSection, Icon, ListSection, PLATFORM, Text } from "@duckbot/ui";
import { Cloud, Folder, Laptop, Monitor, Plus } from "lucide-react";
import { NotReady, TextField, errorMessage } from "../settings/parts";
import { useUnsaved } from "../settings/unsaved";
import { useState } from "react";
import { displayPath, FOLDER_ERROR, useBridge } from "./bridge";
import { slotComputer } from "./agent-computers";
import { ComputerIcon } from "./name-color";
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
  /** The button that started the last request: `folder`, or a new task on the Desktop with this ID. The choices on this page save in the background. */
  const [started, setStarted] = useState<string | null>(null);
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
  const account = chosen.sandboxAccount ?? "PRIMARY";
  const currentFolder = savedFolder(chosen);
  const cloud = boxes.find((b) => (b.account ?? "PRIMARY") === account);
  const slotCloud = agentOn?.kind === "cloud" ? boxes.find((b) => b.computer?.id === agentOn.id) : undefined;
  const cloudPlaces = [
    ...(execution === "computer" && cloud?.folders ? [cloud] : []),
    ...(slotCloud?.folders && (execution !== "computer" || slotCloud !== cloud) ? [slotCloud] : []),
  ];
  const sandboxFolder = draft ?? currentFolder;
  const folderValid = !sandboxFolder || SandboxFolder.safeParse(sandboxFolder).success;
  const options = [
    ...desktops.map((d) => ({
      value: "desktop:" + d.id,
      title: d.name,
      description: PRESENCE[d.presence],
      icon:
        (PLATFORM as string) === "web" ? (
          <ComputerIcon color={d.color} compact />
        ) : (
          <Icon as={Laptop} className="size-4" />
        ),
    })),
    ...boxes.map((b) => ({
      value: "computer:" + (b.account ?? "PRIMARY"),
      title: "Instabox · " + b.computer!.name,
      description: [
        "Cloud computer",
        ...(b.account && b.account !== "PRIMARY" ? [b.account] : []),
        CLOUD_STATUS[b.status],
      ].join(" · "),
      icon:
        (PLATFORM as string) === "web" ? (
          <ComputerIcon color={b.computer?.color ?? "cyan"} cloud compact />
        ) : (
          <Icon as={Monitor} className="size-4" />
        ),
    })),
    {
      value: "cloud",
      title: "Duck Bot cloud",
      description: "No commands or coding agents",
      icon:
        (PLATFORM as string) === "web" ? (
          <Box className="flex size-9 items-center justify-center rounded-full bg-muted">
            <Icon as={Cloud} className="size-4" />
          </Box>
        ) : (
          <Icon as={Cloud} className="size-4" />
        ),
    },
  ];
  const slotDesktop = agentOn?.kind === "desktop" ? desktops.find((d) => d.id === agentOn.id) : undefined;
  /** The Desktops that the Bot uses: the one of `Runs on`, and the one of the Coding Agent. Each has its own folder. */
  const places = [
    ...(execution === "desktop" && desktop
      ? [
          {
            desktop,
            start: chosen.workingFolder,
            change: (folder: string | null) => ({ desktopId: desktop.id, workingFolder: folder }),
          },
        ]
      : []),
    ...(slotDesktop && (execution !== "desktop" || slotDesktop.id !== desktop?.id)
      ? [
          {
            desktop: slotDesktop,
            start: settingsOnComputer(chosen, { id: slotDesktop.id, kind: "desktop" }).workingFolder,
            change: (folder: string | null) => ({ projectFolder: { desktopId: slotDesktop.id, folder } }),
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
        layout="rows"
        grouped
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
      {execution === "computer" &&
      cloud?.computer &&
      cloud.capabilities?.screenView &&
      chosen.policy.levels.read === "allow" ? (
        <OpenScreen bot={bot} targetId={cloud.computer.id} />
      ) : null}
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
      {places.map(({ desktop: on, start, change }) => (
        <DesktopPlace
          key={on.id}
          desktop={on}
          start={start}
          legend={on === desktop && execution === "desktop" ? "Folders" : `Folders on ${on.name}`}
          botName={botName}
          pending={update.isPending}
          starting={waiting === on.id}
          onAdd={
            local?.status?.desktopId === on.id
              ? async () => {
                  setFailed(false);
                  try {
                    const folder = await local.bridge.addFolder();
                    if (!folder) return;
                    await computers.refetch();
                    setStarted(null);
                    await update.mutateAsync(change(folder.path));
                  } catch {
                    setFailed(true);
                  }
                }
              : undefined
          }
          onFolder={(folder) => {
            setStarted(null);
            // The Desktop can refuse a folder that this list still shows.
            update.mutate(change(folder), { onError: () => void computers.refetch() });
          }}
          onNewTask={(folder) => {
            setStarted(on.id);
            update.mutate(change(folder));
          }}
        />
      ))}
      {failed ? <Text className="text-sm text-destructive">Check folder access and try again.</Text> : null}
      {cloudPlaces.map((place) => {
        const target = place.account ?? "PRIMARY";
        const name = place.computer!.name;
        const allowed = place.folders!;
        const saved = chosen.sandboxFolders?.[target];
        const start = selectedComputerFolder(allowed, saved, chosen.sandboxFolderIds?.[target]);
        const custom = place.legacyBotFolders && saved && !allowed.some((f) => f.path === saved) ? saved : null;
        const selected = custom ?? start?.path;
        return allowed.length ? (
          <ChoiceSection
            layout="rows"
            key={place.computer!.id}
            legend={execution === "computer" && place === cloud ? "Folders" : `Folders on ${name}`}
            options={[...(custom ? [custom] : []), ...allowed.map((f) => f.path)].map((path) => ({
              title: path,
              value: path,
              disabled: update.isPending,
              icon: <Icon as={Folder} className="size-4" />,
              ...(path === selected ? { description: "Starts here" } : {}),
            }))}
            value={selected ?? ""}
            onValueChange={(path) => {
              const folder = allowed.find((f) => f.path === path);
              if (!folder) return;
              update.mutate(
                { computerFolder: { account: target, folderId: folder.id, folder: path } },
                { onError: () => void computers.refetch() },
              );
            }}
          />
        ) : (
          <Text key={place.computer!.id} className="text-sm text-muted-foreground">
            {`Add a folder on ${name} in Settings → Computers.`}
          </Text>
        );
      })}
      {execution === "computer" && !cloud?.folders ? (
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

/** The folders of one Desktop, and the one where the Bot starts. */
function DesktopPlace({
  desktop,
  start,
  legend,
  botName,
  pending,
  starting,
  onAdd,
  onFolder,
  onNewTask,
}: {
  desktop: DesktopView;
  /** Null: the private folder of the Bot. */
  start: string | null;
  legend: string;
  botName: string;
  pending: boolean;
  starting: boolean;
  /** Only in the Desktop app on this computer. */
  onAdd?: (() => Promise<void>) | undefined;
  onFolder: (folder: string | null) => void;
  onNewTask: (folder: string) => void;
}) {
  const { folders } = desktop;
  /** The saved folder, when the Desktop does not allow it now. */
  const blocked = start && !folders.some((f) => f.path === start) ? start : null;
  const folderIcon = <Icon as={Folder} className="size-4" />;
  const options = [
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
    <>
      <Box className="flex flex-col gap-2">
        <ChoiceSection
          layout="rows"
          legend={legend}
          {...(onAdd
            ? {
                action: (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label="Add folder"
                    onClick={() => void onAdd()}
                  >
                    <Icon as={Plus} />
                  </Button>
                ),
              }
            : {})}
          options={options}
          value={start ?? PRIVATE}
          onValueChange={(v) => onFolder(v === PRIVATE ? null : v)}
        />
        <Text className="text-sm text-muted-foreground">
          {blocked
            ? `${desktop.name} does not allow ${displayPath(blocked)} now. Choose another folder.`
            : folders.length > 0
              ? `${botName} can use all of these folders and everything inside them.`
              : "Allow a project folder in the Desktop app on this computer."}
        </Text>
      </Box>
      {start && !blocked ? (
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          loading={starting}
          loadingLabel="Starting…"
          onClick={() => onNewTask(start)}
        >
          Start a new coding task
        </Button>
      ) : null}
    </>
  );
}
