import { useComputerAction } from "@duckbot/data";
import { type Bot, type CodingAgent, type CodingRun, type ComputerView, type DesktopView } from "@duckbot/domain";
import { ActionDialog, Box, Button, DuckAvatar, Icon, ListSection, Switch, Text } from "@duckbot/ui";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { botCharacter } from "../bots/contacts";
import { Logo, errorMessage } from "../settings/parts";
import { AGENT_NAMES, AGENT_LOGOS } from "./bridge";
import { useOneClick } from "./one-click";

interface Props {
  machine: { id: string; name: string };
  source: DesktopView | ComputerView;
  ready: boolean;
  assignments: { bot: Bot; agent: CodingAgent | undefined; active: { run: CodingRun }[] }[];
  onModels: (agent: CodingAgent) => void;
}

export function AgentSwitches({ machine, source, ready, assignments, onModels }: Props) {
  const action = useComputerAction();
  const send = useOneClick(action);
  const [dialog, setDialog] = useState<{ agent: CodingAgent; confirm: boolean } | null>(null);
  const agents = source.agents.filter(
    (a) => a.installed && ("presence" in source || (a.agent !== "agy" && a.agent !== "opencode")),
  );
  const off = (agent: CodingAgent) => source.disabledAgents?.includes(agent) ?? false;
  const using = (agent: CodingAgent) =>
    assignments.flatMap(({ bot, agent: assigned, active: runs }) => {
      const active = runs.some(({ run }) => run.agent === agent);
      return active || assigned === agent ? [{ bot, active }] : [];
    });
  const close = () => {
    action.reset();
    setDialog(null);
  };
  const save = (agent: CodingAgent, enabled: boolean) =>
    send({ action: "agent", id: machine.id, agent, enabled }, close);
  const control = (agent: CodingAgent, label: string) => (
    <Switch
      aria-label={label}
      checked={!off(agent)}
      disabled={action.isPending || (!ready && !off(agent))}
      onCheckedChange={(enabled: boolean) => {
        action.reset();
        if (!enabled && using(agent).length) setDialog({ agent, confirm: true });
        else save(agent, enabled);
      }}
    />
  );
  const error = action.error ? errorMessage(action.error) : null;
  const selected = agents.find((a) => dialog?.agent === a.agent);
  const name = selected && AGENT_NAMES[selected.agent];
  const login = (state: string) => (state === "signed_in" ? "Signed in" : "Not signed in");
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Coding agents"
        items={
          agents.length
            ? agents.map(({ agent, login: state }) => {
                const label = AGENT_NAMES[agent];
                const users = using(agent);
                return {
                  id: agent,
                  title: label,
                  media: <Logo app={AGENT_LOGOS[agent]} name={label} />,
                  description: off(agent)
                    ? "Off"
                    : users.length
                      ? "In use by " + users.map(({ bot }) => bot.name).join(", ")
                      : login(state),
                  actions: (
                    <Box className="flex flex-row items-center gap-3">
                      {control(agent, label)}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={label + " details"}
                        onClick={() => {
                          action.reset();
                          setDialog({ agent, confirm: false });
                        }}
                      >
                        <Icon as={ChevronRight} />
                      </Button>
                    </Box>
                  ),
                };
              })
            : [{ id: "none", title: "No coding agents detected" }]
        }
      />
      {selected && name && dialog ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) close();
          }}
          title={dialog.confirm ? "Turn off " + name + "?" : name}
          description={dialog.confirm ? "New Runs can’t use it on " + machine.name + "." : "On " + machine.name}
          media={dialog.confirm ? undefined : <Logo app={AGENT_LOGOS[selected.agent]} name={name} />}
          error={error}
          primaryAction={
            dialog.confirm
              ? {
                  label: "Turn off",
                  loading: action.isPending,
                  loadingLabel: "Turning off…",
                  onAction: () => save(selected.agent, false),
                }
              : undefined
          }
          secondaryAction={
            dialog.confirm ? { label: "Keep on", disabled: action.isPending, onAction: close } : undefined
          }
        >
          <ListSection
            items={
              dialog.confirm
                ? using(selected.agent).map(({ bot, active }) => ({
                    id: bot.id,
                    title: bot.name,
                    media: <DuckAvatar character={botCharacter(bot)} size={32} />,
                    description: active ? "Finishes its Run first" : "Needs another coding agent",
                  }))
                : [
                    {
                      id: "switch",
                      title: "Bots can use it",
                      description: "For new Runs",
                      actions: control(selected.agent, "Bots can use it"),
                    },
                    { id: "account", title: "Account", description: login(selected.login) },
                    ...(selected.version ? [{ id: "version", title: "Version", value: selected.version }] : []),
                    {
                      id: "models",
                      title: "Model and effort",
                      description: "Choose it in Models",
                      chevron: true,
                      onSelect: () => onModels(selected.agent),
                    },
                  ]
            }
          />
        </ActionDialog>
      ) : error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{error}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
