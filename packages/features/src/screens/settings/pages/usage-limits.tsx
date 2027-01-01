import { useNotificationSettings, usePageVisible, useUpdateNotificationSettings } from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  LIMIT_WINDOW_MS,
  WARNING_LEVELS,
  limitState,
  type CodingAgent,
  type CodingAgentUsageSnapshot,
  type LimitState,
  type UsageView,
} from "@duckbot/domain";
import {
  AppLogo,
  Box,
  Button,
  FilterSelect,
  InlineEmpty,
  PLATFORM,
  LimitMeter,
  ListCard,
  ListSection,
  SectionHeader,
  Text,
  type AppLogoName,
} from "@duckbot/ui";
import { useEffect, useState } from "react";
import { addDays, dayKey, hm, startOfLocalDay } from "../../desk/shared";
import { NotReady, SaveError } from "../parts";

const AGENT_LOGOS: Record<CodingAgent, AppLogoName> = {
  "claude-code": "claude-code",
  codex: "codex",
  agy: "antigravity",
  opencode: "opencode",
};

interface Limit {
  name: "5-hour" | "Weekly";
  state: LimitState;
}

/** The limits that the vendor sent. The page hides the others. */
function limitsOf(s: CodingAgentUsageSnapshot, now: number): Limit[] {
  const all = [
    ["5-hour", s.fiveHourPercent, s.fiveHourResetsAt, LIMIT_WINDOW_MS.fiveHour],
    ["Weekly", s.sevenDayPercent, s.sevenDayResetsAt, LIMIT_WINDOW_MS.weekly],
  ] as const;
  return all.flatMap(([name, usedPercent, resetsAt, windowMs]) =>
    usedPercent === null
      ? []
      : [
          {
            name,
            state: limitState({ usedPercent, resetsAt: resetsAt ?? null, checkedAt: s.checkedAt, windowMs }, now),
          },
        ],
  );
}

/** The day of `at` in the Time zone of the User: `null` for today, `Monday` in the same week, or `4 Jan`. */
function dayLabel(at: number, now: number, timeZone: string): string | null {
  const day = dayKey(new Date(at), timeZone);
  const days = Math.round((Date.parse(day) - Date.parse(dayKey(new Date(now), timeZone))) / 86_400_000);
  if (days === 0) return null;
  const format: Intl.DateTimeFormatOptions =
    Math.abs(days) < 7 ? { weekday: "long" } : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat("en-GB", { timeZone, ...format }).format(new Date(at));
}

/** A 5-hour limit always needs the time. A weekly limit needs it only today. */
function whenLabel(name: Limit["name"], at: number, now: number, timeZone: string): string {
  return (name === "Weekly" && dayLabel(at, now, timeZone)) || hm(new Date(at), timeZone);
}

export function checkedTime(checkedAt: string, now: number, timeZone: string): string {
  const day = dayLabel(Date.parse(checkedAt), now, timeZone);
  return `${day ? `${day}, ` : ""}${hm(checkedAt, timeZone)}`;
}
const checkedText = (...at: Parameters<typeof checkedTime>) => `Checked ${checkedTime(...at)}`;

/**
 * The time of the page. One timer waits for the next time that changes a text: a limit resets or can
 * run out, or a new day starts. A sleeping computer stops the timer, so the page also looks when it
 * is visible again.
 */
export function useUsageClock(snapshots: readonly CodingAgentUsageSnapshot[], timeZone: string): number {
  const [now, setNow] = useState(() => Date.now());
  const visible = usePageVisible();
  const tomorrow = startOfLocalDay(addDays(dayKey(new Date(now), timeZone), 1), timeZone).getTime();
  const changes = snapshots
    .flatMap((s) => limitsOf(s, now))
    .flatMap(({ state }) => (state.kind === "left" ? [state.validUntil, state.runsOutAt ?? 0] : []));
  const next = Math.min(tomorrow, ...changes.filter((at) => at > now));
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.ceil(next - Date.now())));
    return () => clearTimeout(timer);
  }, [next, now, visible]);
  return now;
}

/** M1 shows the smallest current allowance. An expired check has no number. */
export function useRemainingLimit(snapshots: readonly CodingAgentUsageSnapshot[]) {
  const now = useUsageClock(snapshots, "UTC");
  const left = snapshots
    .flatMap((snapshot) => limitsOf(snapshot, now))
    .flatMap(({ state }) => (state.kind === "left" ? [state.left] : []));
  return left.length ? { value: `${Math.min(...left)}% left` } : {};
}

/** `Claude Code or Codex` */
const agentNames = (snapshots: readonly CodingAgentUsageSnapshot[]) =>
  [...new Set(snapshots.map((s) => CODING_AGENT_LABELS[s.agent]))].join(" or ");

const LEVELS = [
  { value: "off", label: "Off" },
  ...WARNING_LEVELS.map((level) => ({ value: String(level), label: `${level}% left` })),
];

/** One menu for each limit. It applies to all Coding Agents. */
function WarnMe() {
  const settings = useNotificationSettings();
  const fiveHour = useUpdateNotificationSettings();
  const weekly = useUpdateNotificationSettings();
  if (!settings.data) return <NotReady queries={[settings]} rows={2} />;
  const saved = settings.data;
  const row = (title: string, field: "fiveHourWarning" | "weeklyWarning", update: typeof weekly) => {
    // The choice shows at once. After a failed save, the saved level comes back.
    const shown = (update.isPending ? update.variables : saved)[field] ?? null;
    return {
      id: field,
      title,
      actions: (
        <FilterSelect
          compactMenu
          label={title}
          options={LEVELS}
          value={shown === null ? "off" : String(shown)}
          onValueChange={(value) =>
            update.mutate({ [field]: WARNING_LEVELS.find((option) => String(option) === value) ?? null })
          }
        />
      ),
    };
  };
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Warn me"
        items={[row("5-hour limit", "fiveHourWarning", fiveHour), row("Weekly limit", "weeklyWarning", weekly)]}
      />
      <Text className="text-sm text-muted-foreground">Adds a note to Desk</Text>
      {[fiveHour, weekly].map((update, i) =>
        update.error ? (
          <SaveError key={i === 0 ? "fiveHour" : "weekly"} onRetry={() => update.mutate(update.variables)}>
            {`Could not save the warning for the ${i === 0 ? "5-hour" : "weekly"} limit.`}
          </SaveError>
        ) : null,
      )}
    </Box>
  );
}

/** What is left of each Coding Agent limit (ADR 0009). It shows only numbers that Duck Bot has. */
export function LimitsTab({
  part,
  timezone,
  unchanged,
  onPair,
}: {
  part: UsageView["codingAgents"];
  timezone: string;
  /** `Refresh` found nothing newer. */
  unchanged: boolean;
  onPair: () => void;
}) {
  const now = useUsageClock(part.snapshots, timezone);
  const desktops = part.desktops;
  const nameOf = (id: string) => desktops.find((d) => d.id === id)?.name;
  const place = (names: ReadonlyArray<string | undefined>) =>
    new Set(names).size === 1 && names[0] ? names[0] : "your Desktop";

  const agents = agentLimits(part, now);
  if (agents.length === 0)
    return (
      <InlineEmpty
        className={
          (PLATFORM as string) === "web"
            ? "pt-16 [&_[data-slot=empty-header]]:gap-0.5 [&_[data-slot=empty-description]]:leading-5"
            : undefined
        }
        title="No limits yet"
        description={
          desktops.length > 0
            ? `Chat with Claude Code or Codex on ${place(desktops.map((d) => d.name))} to see what they have left.`
            : "Pair a Desktop to see what your coding agents have left."
        }
      >
        <Button variant="outline" size="sm" onClick={onPair}>
          Pair Desktop
        </Button>
      </InlineEmpty>
    );

  const old = (unchanged ? agents : agents.filter((a) => a.limits.some((l) => l.state.kind === "reset"))).map(
    (a) => a.snapshot,
  );
  return (
    <Box className="flex flex-col gap-6">
      {/* Always in the page: a screen reader reads a text that appears in it. Empty, it takes no space. */}
      <Box role="status" className={old.length > 0 ? undefined : "-mb-6"}>
        {old.length > 0 ? (
          <Text className="text-sm text-muted-foreground">
            {`No newer numbers. Chat with ${agentNames(old)} on ${place(old.map((s) => nameOf(s.desktopId)))}.`}
          </Text>
        ) : null}
      </Box>
      <AgentLimitRows agents={agents} desktops={desktops} now={now} timezone={timezone} />
      <WarnMe />
    </Box>
  );
}

export function agentLimits(part: UsageView["codingAgents"], now: number) {
  const agents = part.snapshots
    .map((snapshot) => ({ snapshot, limits: limitsOf(snapshot, now) }))
    .filter((a) => a.limits.length > 0)
    .sort(
      (a, b) =>
        a.snapshot.agent.localeCompare(b.snapshot.agent) || b.snapshot.checkedAt.localeCompare(a.snapshot.checkedAt),
    );

  return agents;
}

export function AgentLimitRows({
  agents,
  desktops,
  now,
  timezone,
  compact = false,
}: {
  agents: ReturnType<typeof agentLimits>;
  desktops: UsageView["codingAgents"]["desktops"];
  now: number;
  timezone: string;
  compact?: boolean;
}) {
  return (
    <>
      {agents.map(({ snapshot, limits }) => {
        const agent = CODING_AGENT_LABELS[snapshot.agent];
        const checked = checkedText(snapshot.checkedAt, now, timezone);
        const desktop = desktops.find((d) => d.id === snapshot.desktopId)?.name;
        return (
          <Box key={`${snapshot.desktopId}-${snapshot.agent}`} className="flex flex-col gap-1.5">
            <Box className="flex flex-row items-center gap-2">
              <AppLogo app={AGENT_LOGOS[snapshot.agent]} />
              <SectionHeader
                className="min-w-0 flex-1"
                title={agent}
                action={
                  <Text as="span" className="text-sm text-muted-foreground">
                    {desktop ? `${desktop} · ${checked}` : checked}
                  </Text>
                }
              />
            </Box>
            <ListCard>
              {limits.map(({ name, state }) => (
                <LimitMeter
                  key={name}
                  compact={compact}
                  name={name}
                  label={`${agent} ${name.toLowerCase()} limit`}
                  {...meterText(name, state, now, timezone)}
                />
              ))}
            </ListCard>
          </Box>
        );
      })}
    </>
  );
}

function meterText(name: Limit["name"], state: LimitState, now: number, timezone: string) {
  if (state.kind === "reset") return { left: null, detail: "Waiting for next check" };
  const { left, evenLeft, resetsAt, runsOutAt } = state;
  return {
    left,
    evenLeft,
    detail: resetsAt === null ? "Reset time not available" : `Resets ${whenLabel(name, resetsAt, now, timezone)}`,
    warning:
      runsOutAt === null
        ? null
        : runsOutAt <= now
          ? "May have run out"
          : `May run out ${whenLabel(name, runsOutAt, now, timezone)}`,
  };
}
