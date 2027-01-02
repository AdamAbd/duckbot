import { usePlatform, useComputerAction, useRefreshAgentAssignments, useStopCodingRun } from "@duckbot/data";
import { type Bot, type CodingAgent, type CodingRun, type ComputerView, type DesktopView } from "@duckbot/domain";
import { ActionDialog, Box, Button, DuckAvatar, Icon, ListSection, Switch, Text } from "@duckbot/ui";
import { ChevronRight, Download, KeyRound, MessageSquare, Plus, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useOverlayNavigation } from "../settings/navigation";
import { botCharacter } from "../bots/contacts";
import { Logo, errorMessage } from "../settings/parts";
import { AGENT_NAMES, AGENT_LOGOS, AGENT_ORDER } from "./bridge";
import { useNow } from "../desk/shared";
import { UpdateButton, updateLabel } from "./agent-updates";
import { useOneClick } from "./one-click";

export function Stop({
  bot,
  run,
  label = "Stop",
  onStopped,
}: {
  bot: Bot;
  run: CodingRun;
  label?: string;
  onStopped?: () => void;
}) {
  const stop = useStopCodingRun(bot.slug);
  const send = useOneClick(stop);
  return (
    <Box className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        loading={stop.isPending}
        loadingLabel="Stopping…"
        onClick={() => send(run.id, onStopped)}
      >
        {label}
      </Button>
      {stop.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{errorMessage(stop.error)}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function runDescription(name: string, startedAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(startedAt)) / 60_000);
  if (!Number.isFinite(minutes)) return name;
  if (minutes < 1) return name + " · Less than a minute";
  return name + " · " + minutes + (minutes === 1 ? " minute" : " minutes");
}

interface Props {
  machine: { id: string; name: string };
  source: DesktopView | ComputerView;
  ready: boolean;
  assignments: { bot: Bot; agent: CodingAgent | undefined; active: { run: CodingRun }[] }[];
  onModels: (agent: CodingAgent) => void;
}

export function AgentSwitches({ machine, source, ready, assignments, onModels }: Props) {
  const { kind } = usePlatform();
  const desktop = kind === "desktop";
  const online = "presence" in source ? source.presence === "online" : source.status === "running";
  const action = useComputerAction();
  const refreshAssignments = useRefreshAgentAssignments();
  const nav = useOverlayNavigation();
  const send = useOneClick(action);
  const [dialog, setDialog] = useState<{ agent: CodingAgent; step: "details" | "off" | "remove" } | null>(null);
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);
  const now = useNow(dialog?.step === "details" ? 30_000 : null);
  const choices = AGENT_ORDER.filter((agent) => "presence" in source || (agent !== "agy" && agent !== "opencode"));
  const agents = source.agents.filter((a) => a.installed && choices.includes(a.agent));
  const available = choices.filter((agent) => source.availableAgents?.includes(agent));
  const missing = choices.filter((agent) => !available.includes(agent) && !agents.some((a) => a.agent === agent));
  const off = (agent: CodingAgent) => source.disabledAgents?.includes(agent) ?? false;
  const using = (agent: CodingAgent) =>
    assignments.flatMap(({ bot, agent: assigned, active: runs }) => {
      const active = runs.some(({ run }) => run.agent === agent);
      return active || assigned === agent ? [{ bot, active }] : [];
    });
  const close = () => {
    stop.reset();
    action.reset();
    setAdding(false);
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
        if (!enabled && using(agent).length) setDialog({ agent, step: "off" });
        else save(agent, enabled);
      }}
    />
  );
  const error = action.error ? errorMessage(action.error) : null;
  const selected = agents.find((a) => dialog?.agent === a.agent);
  const name = selected && AGENT_NAMES[selected.agent];
  const login = (state: string) => (state === "signed_in" ? "Signed in" : "Not signed in");
  const active = assignments.flatMap(({ bot, active }) =>
    active.filter(({ run }) => run.agent === selected?.agent).map(({ run }) => ({ bot, run })),
  );
  const single = active.length === 1 ? active[0] : undefined;
  const stop = useStopCodingRun(single?.bot.slug ?? "");
  const stopOnce = useOneClick(stop);
  const main = assignments.filter(({ agent }) => !!agent && agent === selected?.agent);
  const candidates = (items: CodingAgent[], installed: boolean) =>
    items.map((agent) => ({
      id: agent,
      title: AGENT_NAMES[agent],
      media: <Logo app={AGENT_LOGOS[agent]} name={AGENT_NAMES[agent]} />,
      description: { "claude-code": "By Anthropic", codex: "By OpenAI", agy: "By Google", opencode: "Open source" }[
        agent
      ],
      actions: installed ? (
        <Button
          variant="outline"
          size="sm"
          disabled={action.isPending}
          onClick={() => send({ action: "add-agent", id: machine.id, agent }, close)}
        >
          Add
        </Button>
      ) : undefined,
    }));
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Coding agents"
        action={
          available.length || missing.length ? (
            <Button
              variant="outline"
              size={!desktop ? "icon" : "icon-sm"}
              className="rounded-full"
              aria-label="Add a coding agent"
              onClick={() => {
                action.reset();
                setAdding(true);
              }}
            >
              <Icon as={Plus} />
            </Button>
          ) : undefined
        }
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
                    <Box
                      className={!desktop ? "flex flex-row items-center gap-1.5" : "flex flex-row items-center gap-3"}
                    >
                      {control(agent, label)}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className={!desktop ? "-mr-1.5" : undefined}
                        aria-label={label + " details"}
                        onClick={() => {
                          action.reset();
                          setDialog({ agent, step: "details" });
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
      {adding ? (
        <ActionDialog
          open
          wide
          title="Add a coding agent"
          description={"On " + machine.name}
          onOpenChange={(open) => {
            if (!open && !action.isPending) close();
          }}
          error={error}
        >
          {available.length ? (
            <ListSection legend="Already on this computer" items={candidates(available, true)} />
          ) : null}
          {missing.length ? (
            <>
              <ListSection legend="Not installed yet" items={candidates(missing, false)} />
              <Text className="text-sm text-muted-foreground">You can only add coding agents installed here.</Text>
            </>
          ) : null}
        </ActionDialog>
      ) : selected && name && dialog?.step === "remove" ? (
        <ActionDialog
          open
          wide
          danger={!active.length && !main.length}
          title={active.length ? name + " is in use now" : "Remove " + name + "?"}
          description={
            single
              ? "A Run started. Stop it first, then remove " + name + "."
              : active.length
                ? "Stop each Run first, then remove " + name + "."
                : main.length
                  ? "Choose another Main model for each Bot first."
                  : "Bots can no longer use it on " + machine.name + ". The app stays on the computer."
          }
          onOpenChange={(open) => {
            if (!open) close();
          }}
          error={
            single && stop.variables === single.run.id && stop.error
              ? errorMessage(stop.error)
              : active.length || main.length
                ? null
                : error
          }
          primaryAction={
            single
              ? {
                  label: "Stop the Run",
                  loading: stop.isPending,
                  disabled: action.isPending,
                  loadingLabel: "Stopping…",
                  onAction: () => stopOnce(single.run.id, () => action.reset()),
                }
              : active.length || main.length
                ? undefined
                : {
                    label: "Remove",
                    loading: action.isPending,
                    disabled: !ready || stop.isPending,
                    loadingLabel: "Removing…",
                    onAction: () => send({ action: "remove-agent", id: machine.id, agent: selected.agent }, close),
                  }
          }
          secondaryAction={{
            label: active.length ? "Close" : "Keep",
            disabled: action.isPending || stop.isPending,
            onAction: close,
          }}
        >
          {active.length || main.length ? (
            <>
              {active.length ? (
                <ListSection
                  items={active.map(({ bot, run }) => ({
                    id: run.id,
                    title: bot.name,
                    description: run.title || run.id,
                    media: <DuckAvatar character={botCharacter(bot)} size={!desktop ? 36 : 32} />,
                    actions: single ? undefined : (
                      <Stop bot={bot} run={run} label="Stop the Run" onStopped={() => action.reset()} />
                    ),
                  }))}
                />
              ) : null}
              {main.length ? (
                <ListSection
                  items={main.map(({ bot }) => ({
                    id: bot.id,
                    title: bot.name,
                    description: "Uses it as Main model",
                    chevron: true,
                    onSelect: () => nav.navigate("/chat/" + bot.slug + "?panel=profile&view=models"),
                    media: <DuckAvatar character={botCharacter(bot)} size={!desktop ? 36 : 32} />,
                  }))}
                />
              ) : null}
            </>
          ) : null}
        </ActionDialog>
      ) : selected && name && dialog ? (
        <ActionDialog
          open
          wide
          onOpenChange={(open) => {
            if (!open) close();
          }}
          title={dialog.step === "off" ? "Turn off " + name + "?" : name}
          description={dialog.step === "off" ? "New Runs can’t use it on " + machine.name + "." : "On " + machine.name}
          media={
            dialog.step === "off" ? undefined : (
              <Box
                className={`flex ${!desktop ? "size-11" : "size-10"} items-center justify-center rounded-full border border-border bg-raised shadow-solid-raised`}
              >
                <Logo app={AGENT_LOGOS[selected.agent]} name={name} size={24} />
              </Box>
            )
          }
          error={error}
          primaryAction={
            dialog.step === "off"
              ? {
                  label: "Turn off",
                  loading: action.isPending,
                  loadingLabel: "Turning off…",
                  onAction: () => save(selected.agent, false),
                }
              : undefined
          }
          secondaryAction={
            dialog.step === "off" ? { label: "Keep on", disabled: action.isPending, onAction: close } : undefined
          }
        >
          {dialog.step === "details" && active.length ? (
            <ListSection
              items={active.map(({ bot, run }) => ({
                id: run.id,
                title: run.title || run.id,
                description: runDescription(bot.name, run.startedAt, now),
                media: <DuckAvatar character={botCharacter(bot)} size={!desktop ? 36 : 32} />,
                actions: <Stop bot={bot} run={run} />,
              }))}
            />
          ) : null}
          <ListSection
            items={
              dialog.step === "off"
                ? using(selected.agent).map(({ bot, active }) => ({
                    id: bot.id,
                    title: bot.name,
                    media: <DuckAvatar character={botCharacter(bot)} size={!desktop ? 36 : 32} />,
                    description: active ? "Finishes its Run first" : "Needs another coding agent",
                  }))
                : [
                    {
                      id: "switch",
                      title: "Bots can use it",
                      media: <Icon as={MessageSquare} />,
                      description: active.length ? "If you turn it off, this Run finishes." : "For new Runs",
                      actions: control(selected.agent, "Bots can use it"),
                    },
                    {
                      id: "account",
                      title: "Account",
                      media: <Icon as={KeyRound} />,
                      description:
                        selected.login === "signed_in" ? "Signed in on this computer" : login(selected.login),
                    },
                    ...(selected.version
                      ? [
                          {
                            id: "version",
                            title: "Version",
                            media: <Icon as={Download} />,
                            description:
                              online && selected.latestVersion
                                ? (updateLabel(selected) ?? "Update ready")
                                : selected.version,
                            actions:
                              online && selected.latestVersion ? (
                                <UpdateButton id={machine.id} item={selected} />
                              ) : undefined,
                          },
                        ]
                      : []),
                    {
                      id: "models",
                      title: "Model and effort",
                      media: <Icon as={SlidersHorizontal} />,
                      description: "Choose it in Models",
                      chevron: true,
                      onSelect: () => onModels(selected.agent),
                    },
                  ]
            }
          />
          {dialog.step === "details" ? (
            <Button
              variant="ghost"
              size="action"
              className={
                !desktop
                  ? "w-full rounded-full bg-track text-destructive"
                  : "w-full rounded-full bg-muted text-destructive"
              }
              disabled={!!active.length || !ready || action.isPending || checking}
              loading={checking}
              loadingLabel="Checking…"
              onClick={async () => {
                action.reset();
                setChecking(true);
                try {
                  await refreshAssignments();
                  setDialog((current) => (current === dialog ? { agent: selected.agent, step: "remove" } : current));
                } finally {
                  setChecking(false);
                }
              }}
            >
              {active.length ? (
                "Stop the Run to remove it"
              ) : kind === "mobile" ? (
                <Text className="text-destructive">Remove</Text>
              ) : (
                "Remove"
              )}
            </Button>
          ) : null}
        </ActionDialog>
      ) : error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{error}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
