import { useBotSettings, usePauseBot, useUpdatePolicy } from "@duckbot/data";
import {
  ACTION_CLASS_LABELS,
  DELETE_DESCRIPTION,
  followsPreset,
  type ActionClass,
  type Bot,
  type BotSettings,
  type PolicyLevel,
} from "@duckbot/domain";
import {
  Box,
  ChoiceSection,
  Icon,
  ListSection,
  PLATFORM,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@duckbot/ui";
import {
  CircleMinus,
  Clock,
  CreditCard,
  Eye,
  Pencil,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { showPauseResult } from "../../computer/pause-all";
import { NotReady, isConflict } from "../../settings/parts";
import { LEVEL_LABELS, PRESET_OPTIONS, policyRows, presetValue, type OfferedPreset } from "../policy-model";
import { Cards, Lead, useOptimisticSettings } from "./parts";

const CLASS_ICONS: Record<ActionClass, ReactNode> = {
  read: <Icon as={Eye} className="size-4" />,
  write: <Icon as={Pencil} className="size-4" />,
  send: <Icon as={Send} className="size-4" />,
  execute: <Icon as={Terminal} className="size-4" />,
  spend: <Icon as={CreditCard} className="size-4" />,
  destructive: <Icon as={Trash2} className="size-4" />,
};

const CLASS_DESCRIPTIONS: Partial<Record<ActionClass, string>> = {
  ...((PLATFORM as string) !== "web"
    ? { spend: "Ask requires your Approval. Deny blocks spending without a prompt." }
    : {}),
  destructive: DELETE_DESCRIPTION,
};

const PRESET_ICONS: Record<OfferedPreset, ReactNode> = {
  "ask-for-changes": <Icon as={ShieldCheck} />,
  "act-freely": <Icon as={Sparkles} />,
  "ask-everything": <Icon as={Eye} />,
};

export function heartbeatLine(s: BotSettings): string {
  if (!s.heartbeat.enabled) return "Off";
  const { start, end, enabled } = s.heartbeat.quietHours;
  return enabled === false ? "Every 4 hours" : `Every 4 hours · quiet ${start}–${end}`;
}

export function PolicyTab({
  bot,
  custom,
  onModeChange,
  onRuns,
}: {
  bot: Bot;
  /** From `&mode=`. It does not depend on Advanced Mode in Settings. */
  custom: boolean;
  onModeChange: (custom: boolean) => void;
  onRuns: () => void;
}) {
  const settings = useBotSettings(bot.slug);
  // One toast at a time. It names the Bot, because the User can open another Bot before the answer.
  const policy = useUpdatePolicy(bot.slug, () => toast(`Policy saved for ${bot.name}.`, { id: "policy-saved" }));
  const pause = usePauseBot(bot.slug, ({ computersNotAnswered }) => {
    if (computersNotAnswered?.length) showPauseResult({ computersNotAnswered });
  });
  const optimistic = useOptimisticSettings(bot.slug);
  if (!settings.data) return <NotReady queries={[settings]} rows={4} />;
  const s = settings.data;

  const setLevel = (actionClass: ActionClass, level: PolicyLevel) =>
    // A refused change (409) leaves the server state. The hook reads it again, so the control snaps back.
    policy.mutate({ levels: { [actionClass]: level } });

  return (
    <Box className={(PLATFORM as string) === "web" ? "flex flex-col gap-6" : "flex flex-col gap-5"}>
      <Box className="flex flex-col gap-2">
        <Box className="flex flex-row items-center justify-between gap-2">
          <Text as="h3" className="text-sm font-medium">
            Before it acts
          </Text>
          <ToggleGroup
            type="single"
            variant="track"
            size="sm"
            value={custom ? "custom" : "simple"}
            onValueChange={(v: string) => {
              if (v) onModeChange(v === "custom");
            }}
            aria-label="Policy mode"
          >
            <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
            <ToggleGroupItem value="custom">Custom</ToggleGroupItem>
          </ToggleGroup>
        </Box>
        {custom ? (
          policyRows(s.policy).map((row) => (
            <ListSection
              key={row.actionClass}
              className={
                (PLATFORM as string) === "web" ? "[&_[data-slot=item-description]]:line-clamp-none" : undefined
              }
              items={[
                {
                  id: row.actionClass,
                  media: CLASS_ICONS[row.actionClass],
                  title: ACTION_CLASS_LABELS[row.actionClass],
                  description: CLASS_DESCRIPTIONS[row.actionClass],
                  actions: (
                    <Select
                      value={row.level}
                      onValueChange={(v: string) => setLevel(row.actionClass, v as PolicyLevel)}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={`${ACTION_CLASS_LABELS[row.actionClass]} level`}
                        className="rounded-control"
                      >
                        <SelectValue>{LEVEL_LABELS[row.level]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        {row.options.map((o) => (
                          <SelectItem key={o} value={o}>
                            {LEVEL_LABELS[o]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
              ]}
            />
          ))
        ) : (
          <ChoiceSection
            legend="Preset"
            layout="preset"
            className="[&>legend]:sr-only"
            value={presetValue(s.policy)}
            onValueChange={(preset: string) => policy.mutate({ preset: preset as OfferedPreset })}
            options={PRESET_OPTIONS.map((o) => ({
              ...o,
              icon: PRESET_ICONS[o.value],
              after:
                o.value === "act-freely" && s.policy.preset === "act-freely" ? (
                  <ListSection
                    items={[
                      {
                        id: "auto-review",
                        media:
                          (PLATFORM as string) === "web" ? <Icon as={ShieldCheck} className="size-4" /> : undefined,
                        title: "Double-check risky steps",
                        description: "The Background model checks each step first.",
                        actions: (
                          <Switch
                            aria-label="Double-check risky steps"
                            checked={s.policy.autoReview}
                            onCheckedChange={(on: boolean) => policy.mutate({ autoReview: on })}
                          />
                        ),
                      },
                    ]}
                  />
                ) : null,
            }))}
          />
        )}
        {custom ? null : !followsPreset(s.policy) ? (
          <Lead>{bot.name} uses the levels in Custom. A preset replaces them.</Lead>
        ) : s.policy.preset === "read-only" ? (
          <Lead>{bot.name} only reads until you pick one.</Lead>
        ) : null}
        {policy.error ? (
          <Text className="text-sm text-destructive">
            {isConflict(policy.error)
              ? `Choose Ask or Deny for ${ACTION_CLASS_LABELS.spend} and ${ACTION_CLASS_LABELS.destructive}. Allow is unavailable.`
              : `Could not save the Policy of ${bot.name}. Try again.`}
          </Text>
        ) : null}
      </Box>
      <Cards
        legend="On its own"
        items={[
          custom
            ? {
                id: "heartbeat",
                media: <Icon as={Clock} className="size-4" />,
                title: "Heartbeat",
                description: s.heartbeat.enabled ? "Every 4 hours" : "Off",
                actions: (
                  <Switch
                    aria-label="Heartbeat"
                    checked={s.heartbeat.enabled}
                    onCheckedChange={(on: boolean) =>
                      optimistic.update(
                        { heartbeat: { ...s.heartbeat, enabled: on } },
                        { heartbeat: { ...s.heartbeat, enabled: on } },
                      )
                    }
                  />
                ),
              }
            : {
                id: "heartbeat",
                media: <Icon as={Clock} className="size-4" />,
                title: "Heartbeat",
                description: heartbeatLine(s),
                chevron: true,
                onSelect: onRuns,
              },
          {
            id: "pause",
            media: <Icon as={CircleMinus} className="size-4" />,
            title: "Pause this Bot",
            description: "Stops Routines and Heartbeats",
            actions: (
              <Switch
                aria-label="Pause this Bot"
                checked={pause.isPending ? pause.variables : s.paused}
                disabled={pause.isPending}
                onCheckedChange={(on: boolean) => pause.mutate(on)}
              />
            ),
          },
        ]}
      />
      {pause.error ? (
        <Text className="text-sm text-destructive">
          Could not {pause.variables ? "pause" : "resume"} {bot.name}. Try again.
        </Text>
      ) : null}
      {optimistic.error ? <Text className="text-sm text-destructive">Could not save Heartbeat. Try again.</Text> : null}
    </Box>
  );
}
