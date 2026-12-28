import { useBotSettings, useUpdateBotSettings } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import {
  Box,
  Icon,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
  SectionHeader,
} from "@duckbot/ui";
import { Moon } from "lucide-react";
import { ErrorState, LoadingRows, errorMessage } from "../../settings/parts";
import { Lead, useOptimisticSettings } from "./parts";

const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
const RUN_OPTIONS = [10, 25, 50, 100, 200];
const MINUTE_OPTIONS = [15, 30, 60, 120, 240];

function SmallSelect({
  label,
  value,
  options,
  onChange,
  render = (v: string) => v,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  render?: (v: string) => string;
}) {
  const all = options.includes(value) ? options : [value, ...options];
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className="rounded-control">
        <SelectValue>{render(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="max-h-64">
        {all.map((o) => (
          <SelectItem key={o} value={o}>
            {render(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function RunsView({ bot, timezone }: { bot: Bot; timezone: string }) {
  const settings = useBotSettings(bot.slug);
  const update = useUpdateBotSettings(bot.slug);
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending) return <LoadingRows rows={4} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  const s = settings.data;
  const quiet = s.heartbeat.quietHours;
  return (
    <Box className="flex flex-col gap-5">
      <Lead>When {bot.name} works on its own.</Lead>
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Heartbeat" />
        <ListSection
          items={[
            {
              id: "heartbeat",
              media: <Icon as={Moon} className="size-4" />,
              title: "Heartbeat",
              description: "Every 4 hours it looks over your calendar, email, Tasks and Desk.",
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
            },
          ]}
        />
        <ListSection
          items={[
            {
              id: "quiet",
              stackActionsOnMobile: true,
              title: "Quiet hours",
              actions: (
                <Box className="flex flex-row flex-wrap items-center gap-2">
                  <SmallSelect
                    label="Quiet hours start"
                    value={quiet.start}
                    options={HOURS}
                    onChange={(start) =>
                      update.mutate({ heartbeat: { ...s.heartbeat, quietHours: { ...quiet, start } } })
                    }
                  />
                  <SmallSelect
                    label="Quiet hours end"
                    value={quiet.end}
                    options={HOURS}
                    onChange={(end) => update.mutate({ heartbeat: { ...s.heartbeat, quietHours: { ...quiet, end } } })}
                  />
                </Box>
              ),
            },
          ]}
        />
        <Lead>{timezone} · uses Background model</Lead>
      </Box>
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Limits" />
        <ListSection
          items={[
            {
              id: "runs",
              stackActionsOnMobile: true,
              title: "Runs per day",
              description: "Routines, Triggers and Heartbeats",
              actions: (
                <SmallSelect
                  label="Runs per day"
                  value={String(s.runLimit.runsPerDay)}
                  options={RUN_OPTIONS.map(String)}
                  onChange={(v) => update.mutate({ runLimit: { ...s.runLimit, runsPerDay: Number(v) } })}
                />
              ),
            },
          ]}
        />
        <ListSection
          items={[
            {
              id: "minutes",
              stackActionsOnMobile: true,
              title: "Coding agent time limit",
              description: "Stops a Run that runs too long",
              actions: (
                <SmallSelect
                  label="Coding agent time limit"
                  value={String(s.runLimit.codingAgentMinutes)}
                  options={MINUTE_OPTIONS.map(String)}
                  render={(v) => `${v} min`}
                  onChange={(v) => update.mutate({ runLimit: { ...s.runLimit, codingAgentMinutes: Number(v) } })}
                />
              ),
            },
          ]}
        />
        <Lead>Resets at midnight, your time. Usage shows what each Bot used.</Lead>
        {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
      </Box>
    </Box>
  );
}
