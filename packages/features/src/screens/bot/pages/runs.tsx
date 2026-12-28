import { useBotSettings } from "@duckbot/data";
import type { Bot, HeartbeatSettings, QuietHours, RunLimit } from "@duckbot/domain";
import {
  Box,
  Button,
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
import { Clock, Moon } from "lucide-react";
import { useState } from "react";
import { ErrorState, LoadingRows } from "../../settings/parts";
import { Cards, Lead, useOptimisticSettings } from "./parts";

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

export function RunsView({ bot }: { bot: Bot }) {
  const settings = useBotSettings(bot.slug);
  const { latest, update, error } = useOptimisticSettings(bot.slug);
  const [editing, setEditing] = useState(false);
  if (settings.isPending) return <LoadingRows rows={4} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  const s = settings.data;
  const quiet = s.heartbeat.quietHours;
  // Each save sends its whole group, so it starts from the newest values: a quick second change keeps the first.
  const setHeartbeat = (change: Partial<HeartbeatSettings>) => {
    const heartbeat = { ...(latest() ?? s).heartbeat, ...change };
    update({ heartbeat }, { heartbeat });
  };
  const setQuiet = (change: Partial<QuietHours>) =>
    setHeartbeat({ quietHours: { ...(latest() ?? s).heartbeat.quietHours, ...change } });
  const setLimit = (change: Partial<RunLimit>) => {
    const runLimit = { ...(latest() ?? s).runLimit, ...change };
    update({ runLimit }, { runLimit });
  };
  return (
    <Box className="flex flex-col gap-5">
      <Lead>When {bot.name} works on its own.</Lead>
      <Cards
        legend="Heartbeat"
        items={[
          {
            id: "heartbeat",
            media: <Icon as={Clock} className="size-4" />,
            title: "Every 4 hours",
            description: "Checks if something needs action.",
            actions: (
              <Switch
                aria-label="Heartbeat"
                checked={s.heartbeat.enabled}
                onCheckedChange={(enabled: boolean) => setHeartbeat({ enabled })}
              />
            ),
          },
        ]}
      />
      <Cards
        legend="Quiet hours"
        action={
          <Button
            variant="outline"
            size="sm"
            aria-label={editing ? "Close quiet hours" : "Edit quiet hours"}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Done" : "Edit"}
          </Button>
        }
        items={[
          {
            id: "quiet",
            media: <Icon as={Moon} className="size-4" />,
            title: `${quiet.start} to ${quiet.end}`,
            description: "No Heartbeat in this time.",
            actions: (
              <Switch
                aria-label="Quiet hours"
                checked={quiet.enabled !== false}
                onCheckedChange={(enabled: boolean) => setQuiet({ enabled })}
              />
            ),
          },
          ...(editing
            ? [
                {
                  id: "times",
                  title: "Time",
                  actions: (
                    <Box className="flex flex-row flex-wrap items-center gap-2">
                      <SmallSelect
                        label="Quiet hours start"
                        value={quiet.start}
                        options={HOURS}
                        onChange={(start) => setQuiet({ start })}
                      />
                      <SmallSelect
                        label="Quiet hours end"
                        value={quiet.end}
                        options={HOURS}
                        onChange={(end) => setQuiet({ end })}
                      />
                    </Box>
                  ),
                },
              ]
            : []),
        ]}
      />
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Limits" />
        <ListSection
          items={[
            {
              id: "runs",
              title: "Runs per day",
              description: "Routines, Triggers and Heartbeats",
              actions: (
                <SmallSelect
                  label="Runs per day"
                  value={String(s.runLimit.runsPerDay)}
                  options={RUN_OPTIONS.map(String)}
                  onChange={(v) => setLimit({ runsPerDay: Number(v) })}
                />
              ),
            },
            {
              id: "minutes",
              title: "Coding agent time limit",
              description: "Stops a Run that takes too long",
              actions: (
                <SmallSelect
                  label="Coding agent time limit"
                  value={String(s.runLimit.codingAgentMinutes)}
                  options={MINUTE_OPTIONS.map(String)}
                  render={(v) => `${v} min`}
                  onChange={(v) => setLimit({ codingAgentMinutes: Number(v) })}
                />
              ),
            },
          ]}
        />
        {error ? <Text className="text-sm text-destructive">Could not save. Try again.</Text> : null}
      </Box>
    </Box>
  );
}
