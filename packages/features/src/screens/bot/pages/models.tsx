import { useBotSettings, useComputers, useModelSlots, useSetBotBrain, useVendors } from "@duckbot/data";
import {
  type Bot,
  type BotSettings,
  type BrainOverrides,
  type ComputersView,
  type ModelSlot,
  type SlotAssignment,
  interactiveBrain,
} from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Text, SectionHeader } from "@duckbot/ui";
import { BrainCircuit, Clock, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { modelLabel } from "../../settings/catalog";
import { CodexControls, ClaudeControls, DEFAULT_VALUE, EffortSelect, ModelPicker } from "../../settings/model-picker";
import { ErrorState, LoadingRows, errorMessage } from "../../settings/parts";
import { Lead } from "./parts";

const MODEL_ROWS: { slot: ModelSlot; title: string; icon: ReactNode }[] = [
  { slot: "main", title: "Main model", icon: <Icon as={BrainCircuit} className="size-4" /> },
  { slot: "background", title: "Background model", icon: <Icon as={Clock} className="size-4" /> },
  { slot: "backup", title: "Backup model", icon: <Icon as={RotateCcw} className="size-4" /> },
];

function agentHint(settings: BotSettings, computers?: ComputersView) {
  const { agent } = settings.brain;
  if (settings.policy.levels.execute === "deny") return "Allow code execution in Policy to use this agent.";
  if (settings.execution === "cloud") return "Choose a Desktop or Instabox in Computers.";
  if (!computers) return "Check availability in Settings → Computers.";
  if (settings.execution === "computer") {
    if (agent === "agy") return "Antigravity needs a Desktop.";
    const box = settings.sandboxAccount
      ? (computers.sandboxes ?? [computers.computer]).find((v) => (v.account ?? "PRIMARY") === settings.sandboxAccount)
      : computers.computer;
    if (!box?.hasKey || !["running", "paused"].includes(box.status)) return "Connect Instabox in Settings → Computers.";
    return box.agents.some((a) => a.agent === agent && a.installed && (agent !== "codex" || a.login === "signed_in"))
      ? "Instabox uses its own credentials."
      : "Check installed agents in Settings → Computers → Instabox.";
  }
  const desktop = computers.desktops.find(
    (d) => d.presence === "online" && (!settings.desktopId || settings.desktopId === d.id),
  );
  if (!desktop) return "Bring your paired Desktop online.";
  if (settings.workingFolder && !desktop.folders.some((f) => f.path === settings.workingFolder))
    return "Choose an allowed working folder in Computers.";
  const detected = desktop.agents.find((a) => a.agent === agent);
  if (agent === "claude-code" && detected?.installed) {
    if (settings.brain.claude?.desktopAuth !== "local_login")
      return "Uses your Anthropic API key from Models or Vault.";
    return detected.login === "signed_in" && detected.authMethods.includes("local_login")
      ? "Uses your Claude Code login on this Desktop."
      : "Run claude auth login on this Computer, then check again.";
  }
  if (!detected?.installed || detected.login !== "signed_in" || !detected.authMethods.includes("local_login"))
    return "Install the agent and sign in on your Desktop.";
  return settings.workingFolder
    ? "Uses your Desktop sign-in and selected project."
    : "Uses your Desktop sign-in and a private Bot folder.";
}

export function BotModelsView({ bot, onComputers }: { bot: Bot; onComputers?: () => void }) {
  const computers = useComputers();
  const settings = useBotSettings(bot.slug);
  const vendors = useVendors();
  const slots = useModelSlots();
  const setBrain = useSetBotBrain(bot.slug);
  if (settings.isPending || vendors.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  if (vendors.isError) return <ErrorState error={vendors.error} onRetry={() => vendors.refetch()} />;
  const brain = settings.data.brain;
  const active = slots.data ? interactiveBrain(slots.data, brain) : brain;
  const change = (slot: ModelSlot, value: SlotAssignment | undefined) => {
    const next: BrainOverrides = { ...brain };
    if (slot === "main") {
      delete next.agent;
      delete next.claude;
    }
    if (value) next[slot] = value;
    else delete next[slot];
    setBrain.mutate(next);
  };
  return (
    <Box className="flex flex-col gap-5">
      <Lead>{active.agent ? "Agent mode · Direct chat" : "Model mode · Duck Bot tools"}</Lead>
      {active.agent ? (
        <Box className="flex flex-col items-start gap-2">
          <Text className="text-sm">
            {agentHint({ ...settings.data, brain: { ...brain, ...active } }, computers.data)}
          </Text>
          <Text className="text-sm text-muted-foreground">
            The agent receives recent chat text. If unavailable before it starts, Duck Bot tries Backup, then
            Background.
          </Text>
          {onComputers ? (
            <Button size="sm" variant="outline" onClick={onComputers}>
              Open Computers
            </Button>
          ) : null}
        </Box>
      ) : null}
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Models" />
        {MODEL_ROWS.map((row) => {
          const selected = row.slot === "main" ? active.agent : undefined;
          const own = brain[row.slot];
          const global =
            slots.data?.[row.slot] ?? (row.slot === "background" ? (brain.main ?? slots.data?.main) : null);
          return (
            <ListSection
              key={row.slot}
              items={[
                {
                  id: row.slot,
                  stackActionsOnMobile: true,
                  media: row.icon,
                  title: row.title,
                  description: selected
                    ? brain.agent
                      ? "Coding Agent"
                      : "Global Coding Agent"
                    : own
                      ? undefined
                      : global
                        ? modelLabel(global.model.model)
                        : "Default",
                  actions: (
                    <Box className="flex flex-row flex-wrap items-center gap-2">
                      <ModelPicker
                        label={row.title}
                        value={own?.model ?? null}
                        agent={selected}
                        onAgent={
                          row.slot === "main"
                            ? (agent) =>
                                setBrain.mutate({
                                  ...brain,
                                  agent,
                                  claude: agent === "claude-code" ? { model: "sonnet", effort: "medium" } : undefined,
                                })
                            : undefined
                        }
                        vendors={vendors.data}
                        disabled={setBrain.isPending}
                        emptyOption={{ value: DEFAULT_VALUE, label: global ? "Default" : "Default (none)" }}
                        onChange={(model) =>
                          change(
                            row.slot,
                            model ? { model, effort: own?.effort ?? global?.effort ?? "medium" } : undefined,
                          )
                        }
                      />
                      {own && !selected ? (
                        <EffortSelect
                          label={`${row.title} effort`}
                          value={own.effort}
                          disabled={setBrain.isPending}
                          onChange={(effort) => change(row.slot, { ...own, effort })}
                        />
                      ) : null}
                    </Box>
                  ),
                },
              ]}
            />
          );
        })}
        {active.agent === "codex" ? (
          <CodexControls
            value={active.codex}
            disabled={setBrain.isPending}
            onChange={(codex) => setBrain.mutate({ ...brain, agent: "codex", codex })}
          />
        ) : null}
        {active.agent === "claude-code" ? (
          <ClaudeControls
            value={active.claude}
            disabled={setBrain.isPending}
            onChange={(claude) => setBrain.mutate({ ...brain, agent: "claude-code", claude })}
          />
        ) : null}
        {setBrain.error ? <Text className="text-sm text-destructive">{errorMessage(setBrain.error)}</Text> : null}
      </Box>
    </Box>
  );
}
