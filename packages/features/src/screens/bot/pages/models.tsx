import { useBotSettings, useComputers, useModelSlots, useSetBotBrain, useVendors } from "@duckbot/data";
import {
  interactiveBrain,
  settingsOnComputer,
  type AdvancedSlot,
  type Bot,
  type BotSettings,
  type BrainOverrides,
  type SetBotBrainInput,
  type ComputersView,
  type ModelSlot,
  type ModelSlots,
} from "@duckbot/domain";
import { Box, Button, PLATFORM, SectionHeader, Text } from "@duckbot/ui";
import { useState } from "react";
import { AdvancedList } from "../../settings/advanced-models";
import { NotReady, errorMessage } from "../../settings/parts";
import { SlotCards } from "../../settings/slot-cards";
import { agentPlaceOf, slotComputer } from "../../computer/agent-computers";
import { Lead } from "./parts";

function agentHint(saved: BotSettings, computers?: ComputersView) {
  const { agent } = saved.brain;
  const { computer, problem } = slotComputer(computers, saved.brain);
  const settings = computer ? settingsOnComputer(saved, agentPlaceOf(computer)) : saved;
  if (settings.policy.levels.execute === "deny") return "Allow code execution in Policy to use this agent.";
  if (saved.brain.agentComputer && problem) return `${problem} Choose another computer in Main model.`;
  if (!computers) return "Check availability in Settings → Computers.";
  if (settings.execution === "cloud") return "Choose a Desktop or Instabox in Computers.";
  if (settings.execution === "computer") {
    if (agent === "opencode") return "OpenCode needs a Desktop.";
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
  if (agent === "opencode")
    return detected?.installed && detected.version === "2.7.0"
      ? "OpenCode uses your Anthropic key for direct chat. It has no sandbox."
      : "Install OpenCode 2.7.0 on this Desktop.";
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

/**
 * The own Models of a Bot as Model Slots: an empty slot uses the choice in Settings. For an Advanced Model, an absent
 * slot does this, and `null` is `None`.
 */
const toSlots = ({ main, background, backup, advanced, ...agent }: BrainOverrides): ModelSlots => ({
  ...agent,
  main: main ?? null,
  background: background ?? null,
  backup: backup ?? null,
  advanced: advanced ?? {},
});

/** Without the Advanced Models: the server keeps a choice that the request does not have. */
function toBrain({ main, background, backup, agent, agentComputer, claude, codex }: ModelSlots): SetBotBrainInput {
  return {
    ...(agent
      ? {
          agent,
          ...(agentComputer ? { agentComputer } : {}),
          ...(claude ? { claude } : {}),
          ...(codex ? { codex } : {}),
        }
      : {}),
    ...(main ? { main } : {}),
    ...(background ? { background } : {}),
    ...(backup ? { backup } : {}),
  };
}

/** `Models` of one Bot: the cards of Settings, with `Default` first in each picker (Figma 12.02 J5, 12.04 N5). */
export function BotModelsView({
  bot,
  onComputers,
  onAddProvider,
  onOpenProvider,
}: {
  bot: Bot;
  onComputers: () => void;
  onAddProvider: () => void;
  onOpenProvider: (vendor: string) => void;
}) {
  const computers = useComputers();
  const settings = useBotSettings(bot.slug);
  const vendors = useVendors();
  const defaults = useModelSlots();
  const setBrain = useSetBotBrain(bot.slug);
  const [open, setOpen] = useState<ModelSlot | AdvancedSlot | null>(null);
  if (!settings.data || !vendors.data || !defaults.data)
    return <NotReady queries={[settings, vendors, defaults]} rows={3} />;
  const brain = settings.data.brain;
  const own = toSlots(brain);
  const active = interactiveBrain(defaults.data, brain);
  const used: ModelSlots = {
    ...active,
    main: own.main ?? defaults.data.main,
    background: own.background ?? defaults.data.background,
    backup: own.backup ?? defaults.data.backup,
  };
  const picker = {
    slots: own,
    vendors: vendors.data,
    pending: setBrain.isPending,
    error: setBrain.error,
    onAddProvider: () => {
      setOpen(null);
      onAddProvider();
    },
    onOpenProvider: (vendor: string) => {
      setOpen(null);
      onOpenProvider(vendor);
    },
  };
  const openSlot = (slot: ModelSlot | AdvancedSlot | null) => {
    setBrain.reset();
    setOpen(slot);
  };
  return (
    <Box className="flex flex-col gap-5">
      <Box className="flex flex-col gap-3">
        <SectionHeader title={`What ${bot.name} thinks with`} />
        <SlotCards
          {...picker}
          used={used}
          open={open}
          onOpen={openSlot}
          onChange={(edit) => setBrain.mutate((saved) => toBrain(edit(toSlots(saved))))}
        />
        {/* The picker shows its own error while it is open. */}
        {setBrain.error && !open ? (
          <Text className="text-sm text-destructive">{errorMessage(setBrain.error)}</Text>
        ) : null}
        {(PLATFORM as string) !== "web" ? <Lead>Default uses your choice in Settings.</Lead> : null}
      </Box>
      {active.agent ? (
        <Box className="flex flex-col items-start gap-2">
          <Text className="text-sm">
            {agentHint({ ...settings.data, brain: { ...brain, ...active } }, computers.data)}
          </Text>
          <Text className="text-sm text-muted-foreground">
            The agent receives recent chat text. If unavailable before it starts, Duck Bot tries Backup, then
            Background.
          </Text>
          <Button size="sm" variant="outline" onClick={onComputers}>
            Open Computers
          </Button>
        </Box>
      ) : null}
      <Box className={(PLATFORM as string) === "web" ? "flex flex-col gap-2" : "flex flex-col gap-3"}>
        <SectionHeader title="Advanced" />
        {(PLATFORM as string) === "web" ? <Lead>Default uses your choice in Settings.</Lead> : null}
        <AdvancedList
          {...picker}
          defaults={defaults.data}
          slot={open}
          onSlot={openSlot}
          onChange={(slot, edit) =>
            setBrain.mutate((saved) => {
              const next = edit(toSlots(saved));
              const choice = next.advanced?.[slot];
              return { ...toBrain(next), advanced: { [slot]: choice === undefined ? "default" : choice } };
            })
          }
        />
      </Box>
    </Box>
  );
}
