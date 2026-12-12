import { useBots, useUsage } from "@duckbot/data";
import type { BotUsage, UsageView } from "@duckbot/domain";
import { Box, ListSection, Text } from "@duckbot/ui";
import { vendorLabel } from "../catalog";
import { ErrorState, Legend, LoadingRows } from "../parts";

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

/** Part 1 rows (ADR 0009): Duck Bot BYOK data only. Tokens and Runs, never money. */
export function usageRows(rows: BotUsage[], botNames: Map<string, string>) {
  const vendors = new Map<string, number>();
  const bots = new Map<string, number>();
  for (const r of rows) {
    vendors.set(r.vendor, (vendors.get(r.vendor) ?? 0) + r.inputTokens + r.outputTokens);
    bots.set(r.botId, (bots.get(r.botId) ?? 0) + r.runs);
  }
  return {
    vendors: [...vendors].map(([vendor, tokens]) => ({
      id: `vendor-${vendor}`,
      title: vendorLabel(vendor as BotUsage["vendor"]),
      description: `${compact(tokens)} tokens this week · your key`,
    })),
    bots: [...bots].map(([botId, runs]) => ({
      id: `bot-${botId}`,
      title: botNames.get(botId) ?? "Bot",
      description: `${runs} ${runs === 1 ? "run" : "runs"} this week`,
    })),
  };
}

function hhmm(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function CodingAgents({ part }: { part: UsageView["codingAgents"] }) {
  // Part 2 comes only from a paired Desktop (M3). Until then: the unavailable state.
  if (part.status === "unavailable" || part.snapshots.length === 0) {
    return (
      <ListSection
        legend="Coding agents"
        items={[
          {
            id: "unavailable",
            title: "No limits to show yet",
            description: "Pair a Desktop to see what Claude Code and Codex have left.",
          },
        ]}
      />
    );
  }
  return (
    <ListSection
      legend="Coding agents"
      items={part.snapshots.map((s) => ({
        id: `${s.desktopId}-${s.agent}`,
        title: s.agent === "claude-code" ? "Claude Code" : s.agent === "codex" ? "Codex" : s.agent,
        description: [
          s.fiveHourPercent !== null ? `5-hour limit ${Math.round(s.fiveHourPercent)}% used` : null,
          s.sevenDayPercent !== null ? `Weekly limit ${Math.round(s.sevenDayPercent)}% used` : null,
          `checked ${hhmm(new Date(s.checkedAt))}`,
        ]
          .filter(Boolean)
          .join(" · "),
      }))}
    />
  );
}

export function UsagePage() {
  const usage = useUsage(7);
  const bots = useBots();
  if (usage.isPending) return <LoadingRows rows={4} />;
  if (usage.isError) return <ErrorState error={usage.error} onRetry={() => void usage.refetch()} />;
  const names = new Map((bots.data ?? []).map((b) => [b.id, b.name]));
  const rows = usageRows(usage.data.bots.rows, names);
  const items = [...rows.vendors, ...rows.bots];
  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-1.5">
        <Legend
          action={
            <Text as="span" className="text-sm text-muted-foreground">
              Updated {hhmm(new Date(usage.dataUpdatedAt))}
            </Text>
          }
        >
          Bots
        </Legend>
        <ListSection
          items={
            items.length > 0
              ? items
              : [{ id: "none", title: "Nothing used yet", description: "Requests and Runs of your Bots show here." }]
          }
        />
      </Box>
      <CodingAgents part={usage.data.codingAgents} />
    </Box>
  );
}
