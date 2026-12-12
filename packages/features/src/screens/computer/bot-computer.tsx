import { useBotSettings, useComputers, useUpdateBotSettings } from "@duckbot/data";
import type { ExecutionTarget } from "@duckbot/domain";
import {
  Box,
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
import { displayPath } from "./bridge";

export interface BotComputerProps {
  /** Bot slug. */
  bot: string;
  botName: string;
  /** Instabox `Connect` when no Computer exists yet (open Settings > Computers). */
  onConnectComputer?: () => void;
}

const PRESENCE = { online: "Online", asleep: "Asleep", offline: "Offline" } as const;

/**
 * Bot Panel > Computer (J8): `Where <Bot> runs commands and Skills.` Runs on (Desktop, Instabox
 * or cloud) and the Working folder. The folder list comes only from the Desktop app allowlist
 * (`DesktopView.folders`); the server checks it again when a Run starts.
 */
export function BotComputer({ bot, botName, onConnectComputer }: BotComputerProps) {
  const settings = useBotSettings(bot);
  const computers = useComputers();
  const update = useUpdateBotSettings(bot);
  if (settings.isLoading || computers.isLoading) return <LoadingRows />;
  if (settings.error) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  if (computers.error) return <ErrorState error={computers.error} onRetry={() => void computers.refetch()} />;
  const desktop = computers.data?.desktops[0] ?? null;
  const computer = computers.data?.computer;
  const hasComputer = Boolean(computer?.hasKey && (computer.status === "running" || computer.status === "paused"));
  const execution = settings.data!.execution;
  const folders = desktop?.folders ?? [];
  const options = [
    ...(desktop ? [{ value: "desktop", title: desktop.name, description: PRESENCE[desktop.presence] }] : []),
    ...(hasComputer
      ? [{ value: "computer", title: "Instabox", description: "Runs commands and coding agents in the cloud" }]
      : []),
    { value: "cloud", title: "Duck Bot cloud", description: "No commands or coding agents" },
  ];
  return (
    <Box className="flex flex-col gap-6">
      <Text className="text-sm text-muted-foreground">{`Where ${botName} runs commands and Skills.`}</Text>
      <ChoiceSection
        legend="Runs on"
        options={options}
        value={execution}
        onValueChange={(v) => update.mutate({ execution: v as ExecutionTarget })}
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
      {desktop ? (
        <ListSection
          legend="Files"
          items={[
            {
              id: "working-folder",
              media: <Icon as={Folder} className="size-4" />,
              title: "Working folder",
              description: "Only folders allowed in the Desktop app. Change them there.",
              actions:
                folders.length === 0 ? (
                  <Text as="span" className="text-sm text-muted-foreground">
                    No access
                  </Text>
                ) : (
                  <Select
                    value={settings.data!.workingFolder ?? ""}
                    onValueChange={(v: string) => update.mutate({ workingFolder: v })}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label="Working folder"
                      className="rounded-control max-w-48 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate"
                    >
                      <SelectValue placeholder="Choose" />
                    </SelectTrigger>
                    <SelectContent position="popper" align="end">
                      {folders.map((f) => (
                        <SelectItem key={f.path} value={f.path}>
                          {displayPath(f.path)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ),
            },
          ]}
        />
      ) : null}
      {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
    </Box>
  );
}
