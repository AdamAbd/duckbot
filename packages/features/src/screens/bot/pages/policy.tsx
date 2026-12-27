import { useBotSettings, useUpdatePolicy } from "@duckbot/data";
import type { ActionClass, BotSettings, PolicyLevel } from "@duckbot/domain";
import {
  Box,
  ChoiceSection,
  Icon,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
  ToggleGroup,
  ToggleGroupItem,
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
import { ErrorState, LoadingRows, errorMessage, isConflict } from "../../settings/parts";
import {
  ACTION_CLASS_LABELS,
  LEVEL_LABELS,
  PRESET_OPTIONS,
  policyRows,
  presetValue,
  type OfferedPreset,
} from "../policy-model";
import { Cards, Lead, useOptimisticSettings } from "./parts";

const CLASS_ICONS: Record<ActionClass, ReactNode> = {
  read: <Icon as={Eye} className="size-4" />,
  write: <Icon as={Pencil} className="size-4" />,
  send: <Icon as={Send} className="size-4" />,
  execute: <Icon as={Terminal} className="size-4" />,
  spend: <Icon as={CreditCard} className="size-4" />,
  destructive: <Icon as={Trash2} className="size-4" />,
};

const PRESET_ICONS: Record<OfferedPreset, ReactNode> = {
  "ask-for-changes": <Icon as={ShieldCheck} />,
  "act-freely": <Icon as={Sparkles} />,
  "ask-everything": <Icon as={Eye} />,
};

export function heartbeatLine(s: BotSettings): string {
  if (!s.heartbeat.enabled) return "Off";
  return `Every 4 hours · quiet ${s.heartbeat.quietHours.start}–${s.heartbeat.quietHours.end}`;
}

export function PolicyTab({
  bot,
  advanced,
  onModeChange,
  onRuns,
}: {
  bot: string;
  /** From `&mode=`; `null` = use the saved Mode. */
  advanced: boolean | null;
  onModeChange: (advanced: boolean) => void;
  onRuns: () => void;
}) {
  const settings = useBotSettings(bot);
  const policy = useUpdatePolicy(bot);
  const optimistic = useOptimisticSettings(bot);
  if (settings.isPending) return <LoadingRows rows={4} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  const s = settings.data;
  const isAdvanced = advanced ?? s.mode === "advanced";

  const setLevel = (actionClass: ActionClass, level: PolicyLevel) =>
    // A refused change (409) leaves the server state. The hook reads it again, so the control snaps back.
    policy.mutate({ levels: { [actionClass]: level } });

  return (
    <Box className="flex flex-col gap-5">
      <Box className="flex flex-col gap-2">
        <Box className="flex flex-row items-center justify-between gap-2">
          <Text as="h3" className="text-sm font-medium">
            Before it acts
          </Text>
          <ToggleGroup
            type="single"
            variant="track"
            size="sm"
            value={isAdvanced ? "advanced" : "simple"}
            onValueChange={(v: string) => {
              if (!v) return;
              const next = v === "advanced";
              onModeChange(next);
              optimistic.update({ mode: next ? "advanced" : "simple" }, { mode: next ? "advanced" : "simple" });
            }}
            aria-label="Policy mode"
          >
            <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
            <ToggleGroupItem value="advanced">Advanced</ToggleGroupItem>
          </ToggleGroup>
        </Box>
        {isAdvanced ? (
          policyRows(s.policy).map((row) => (
            <ListSection
              key={row.actionClass}
              items={[
                {
                  id: row.actionClass,
                  media: CLASS_ICONS[row.actionClass],
                  title: ACTION_CLASS_LABELS[row.actionClass],
                  description:
                    row.actionClass === "spend"
                      ? "Ask requires your Approval. Deny blocks spending without a prompt."
                      : undefined,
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
            className="[&>legend]:sr-only"
            value={presetValue(s.policy)}
            onValueChange={(preset: string) => policy.mutate({ preset: preset as OfferedPreset })}
            options={PRESET_OPTIONS.map((o) => ({ ...o, icon: PRESET_ICONS[o.value] }))}
          />
        )}
        {s.policy.preset === "read-only" && !isAdvanced ? <Lead>It only reads until you pick one.</Lead> : null}
        {s.policy.preset === "act-freely" && !isAdvanced ? (
          <ListSection
            items={[
              {
                id: "auto-review",
                title: "Double-check risky steps",
                description: "The Background model checks a step before it runs.",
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
        ) : null}
        {policy.error ? (
          <Text className="text-sm text-destructive">
            {isConflict(policy.error)
              ? "Choose Ask or Deny for Spend and Destructive. Allow is unavailable."
              : errorMessage(policy.error)}
          </Text>
        ) : null}
      </Box>
      <Cards
        legend="On its own"
        items={[
          isAdvanced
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
            // No per-Bot pause API yet (only the global kill switch).
            actions: <Switch aria-label="Pause this Bot" checked={false} disabled />,
          },
        ]}
      />
    </Box>
  );
}
