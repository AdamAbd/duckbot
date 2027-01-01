import { useBots, usePageVisible, usePlatform, useUsage, useVendors } from "@duckbot/data";
import { ModelVendor, type UsageView } from "@duckbot/domain";
import {
  Box,
  DuckAvatar,
  FilterSelect,
  Icon,
  InlineEmpty,
  PLATFORM,
  ListSection,
  RunsChart,
  Text,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useRetry,
} from "@duckbot/ui";
import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { botCharacter } from "../../bots/contacts";
import { addDays, shortDay, startOfLocalDay, useTimezone } from "../../desk/shared";
import { VENDOR_LOGOS, providerLabel } from "../catalog";
import { useHeaderAction } from "../header";
import { LoadingRows, Logo, NotReady, showError } from "../parts";
import { LimitsTab } from "./usage-limits";

export type UsageTab = "limits" | "bots";

const PERIODS = [
  { value: "1", label: "Today", total: "today", empty: "Runs from today show here." },
  { value: "7", label: "7 days", total: "in the last 7 days", empty: "Runs from the last 7 days show here." },
  { value: "30", label: "30 days", total: "in the last 30 days", empty: "Runs from the last 30 days show here." },
] as const;
type Period = (typeof PERIODS)[number];

function compact(n: number): string {
  // 999,950 and more round to 1M.
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}
const runsText = (n: number) => `${n} ${n === 1 ? "run" : "runs"}`;

/** Sums by key, the highest first. */
function totals<K extends string>(entries: ReadonlyArray<readonly [K, number]>): [K, number][] {
  const sums = new Map<K, number>();
  for (const [key, n] of entries) sums.set(key, (sums.get(key) ?? 0) + n);
  return [...sums].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
}

export function useUsageDay(today: string | undefined, timezone: string, onNewDay: () => unknown) {
  const visible = usePageVisible();
  // The open page reads the new days at midnight. A sleeping computer stops the timer, so the page also
  // looks when it is visible again.
  useEffect(() => {
    if (!today || !visible) return;
    const midnight = startOfLocalDay(addDays(today, 1), timezone).getTime();
    const timer = setTimeout(onNewDay, Math.max(0, midnight - Date.now()));
    return () => clearTimeout(timer);
  }, [today, timezone, visible, onNewDay]);
}

export function botTotals(part: UsageView["bots"]) {
  return totals(part.runs.map((r) => [r.botId, r.runs]));
}

export function BotRunList({
  perBot,
  bots,
  today,
}: {
  perBot: ReturnType<typeof botTotals>;
  bots: ReturnType<typeof useBots>;
  today?: string;
}) {
  return (
    <ListSection
      legend="Bots"
      action={today ? <Text className="text-sm text-muted-foreground">{today}</Text> : undefined}
      items={perBot.map(([botId, runs]) => {
        const bot = bots.data?.find((b) => b.id === botId);
        return {
          id: botId,
          media: <DuckAvatar character={botCharacter(bot)} size={16} />,
          // The Bot list can be newer than the numbers.
          title: bot?.name ?? (bots.data ? "Deleted Bot" : "Bot"),
          value: runsText(runs),
        };
      })}
    />
  );
}

/** Duck Bot data (ADR 0009): Runs for each day and each Bot, and tokens for each Model vendor. Never money. */
function BotsTab({
  part,
  period,
  timezone,
  onNewDay,
}: {
  part: UsageView["bots"];
  period: Period;
  timezone: string;
  onNewDay: () => unknown;
}) {
  const bots = useBots();
  const vendors = useVendors().data;
  useUsageDay(part.days.at(-1), timezone, onNewDay);
  const perDay = new Map(totals(part.runs.map((r) => [r.day, r.runs])));
  const perBot = botTotals(part);
  const perVendor = totals(
    part.rows.flatMap((r) => {
      // A Coding Agent has no BYOK Key, so only its Runs count.
      const vendor = ModelVendor.safeParse(r.vendor);
      return vendor.success ? [[r.provider ?? vendor.data, r.inputTokens + r.outputTokens] as const] : [];
    }),
  );
  if (perBot.length === 0 && perVendor.length === 0)
    return (
      <InlineEmpty
        className={
          (PLATFORM as string) === "web"
            ? "pt-16 [&_[data-slot=empty-header]]:gap-0.5 [&_[data-slot=empty-description]]:leading-5"
            : undefined
        }
        title="No runs yet"
        description={period.empty}
      />
    );
  if (bots.isPending && !bots.isPaused) return <LoadingRows rows={4} />;

  const label = (day: string, i: number) => {
    const left = part.days.length - 1 - i;
    if (left === 0) return "Today";
    // `Thu 24 Dec`: the day of the week in a week, or the date one time for each week.
    if (part.days.length <= 7) return shortDay(day).slice(0, 3);
    return left % 7 === 0 ? shortDay(day).slice(4) : null;
  };
  return (
    <Box className="flex flex-col gap-6">
      <RunsChart
        total={runsText(perBot.reduce((n, [, runs]) => n + runs, 0))}
        period={period.total}
        bars={part.days.map((day, i) => {
          const value = perDay.get(day) ?? 0;
          return { id: day, label: label(day, i), value, description: `${shortDay(day)}: ${runsText(value)}` };
        })}
      />
      {perBot.length > 0 ? <BotRunList bots={bots} perBot={perBot} /> : null}
      {perVendor.length > 0 ? (
        <ListSection
          legend="Models"
          items={perVendor.map(([vendor, tokens]) => ({
            id: vendor,
            media: <Logo app={VENDOR_LOGOS[vendor as ModelVendor] ?? null} name={providerLabel(vendor, vendors)} />,
            title: providerLabel(vendor, vendors),
            value: `${compact(tokens)} ${tokens === 1 ? "token" : "tokens"}`,
          }))}
        />
      ) : null}
    </Box>
  );
}

/** Changes when Duck Bot has a newer check of one Coding Agent. */
const checksOf = (usage: UsageView) =>
  usage.codingAgents.snapshots.map((s) => `${s.desktopId} ${s.agent} ${s.checkedAt}`).join();

export function UsagePage({
  tab,
  onTab,
  onPair,
}: {
  tab: UsageTab;
  onTab: (tab: UsageTab) => void;
  onPair: () => void;
}) {
  const [period, setPeriod] = useState<Period>(PERIODS[1]);
  const usage = useUsage(Number(period.value));
  const timezone = useTimezone();
  /** The checks that `Refresh` got a second time. */
  const [unchanged, setUnchanged] = useState<string | null>(null);

  // One request to Duck Bot. It answers with saved numbers and never asks a vendor (ADR 0009).
  const { waiting, retry: refresh } = useRetry(async () => {
    const before = usage.data && checksOf(usage.data);
    const next = await usage.refetch({ cancelRefetch: false });
    if (!next.data) return;
    if (next.isError) showError(next.error);
    else setUnchanged(checksOf(next.data) === before ? before : null);
  });
  const mobile = usePlatform().kind === "mobile";
  useHeaderAction({
    ...(mobile ? { variant: "icon" as const } : {}),
    label: "Refresh",
    media: useMemo(() => <Icon as={RefreshCw} />, []),
    disabled: usage.isPending,
    loading: waiting,
    loadingLabel: "Refreshing…",
    onAction: refresh,
  });

  const state = usage.data ? null : <NotReady queries={[usage]} rows={4} />;
  return (
    <Tabs value={tab} onValueChange={(next: string) => onTab(next === "bots" ? "bots" : "limits")} className="gap-6">
      <Box className="flex flex-row items-center justify-between gap-2">
        <TabsList
          className={
            (PLATFORM as string) === "web" ? "group-data-horizontal/tabs:h-[34px] [&_[role=tab]]:px-3" : undefined
          }
        >
          <TabsTrigger value="limits">Limits</TabsTrigger>
          <TabsTrigger value="bots">Bots</TabsTrigger>
        </TabsList>
        {tab === "bots" ? (
          <FilterSelect
            label="Period"
            options={PERIODS.map(({ value, label }) => ({ value, label }))}
            value={period.value}
            onValueChange={(value) => setPeriod(PERIODS.find((p) => p.value === value) ?? PERIODS[1])}
          />
        ) : null}
      </Box>
      <TabsContent value="limits">
        {state ??
          (usage.data ? (
            <LimitsTab
              part={usage.data.codingAgents}
              timezone={timezone}
              unchanged={unchanged === checksOf(usage.data)}
              onPair={onPair}
            />
          ) : null)}
      </TabsContent>
      <TabsContent value="bots">
        {state ??
          (usage.data ? (
            <BotsTab part={usage.data.bots} period={period} timezone={timezone} onNewDay={usage.refetch} />
          ) : null)}
      </TabsContent>
    </Tabs>
  );
}
