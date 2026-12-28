import { useBots, useUsage } from "@duckbot/data";
import { ModelVendor, type BotUsage, type UsageView } from "@duckbot/domain";
import {
  Box,
  Icon,
  ListSection,
  SectionHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  useRetry,
} from "@duckbot/ui";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { hm, useTimezone } from "../../desk/shared";
import { vendorLabel } from "../catalog";
import { useHeaderAction } from "../header";
import { ErrorState, LoadingRows, showError } from "../parts";
import { LimitsTab } from "./usage-limits";

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

/** Part 1 rows (ADR 0009): Duck Bot BYOK data only. Tokens and Runs, never money. */
export function usageRows(rows: BotUsage[], botNames: Map<string, string>) {
  const vendors = new Map<ModelVendor, number>();
  const bots = new Map<string, number>();
  for (const r of rows) {
    // A Coding Agent has no BYOK Key, so its Runs count for the Bot only.
    const vendor = ModelVendor.safeParse(r.vendor);
    if (vendor.success) vendors.set(vendor.data, (vendors.get(vendor.data) ?? 0) + r.inputTokens + r.outputTokens);
    bots.set(r.botId, (bots.get(r.botId) ?? 0) + r.runs);
  }
  return {
    vendors: [...vendors].map(([vendor, tokens]) => ({
      id: `vendor-${vendor}`,
      title: vendorLabel(vendor),
      description: `${compact(tokens)} tokens this week · your key`,
    })),
    bots: [...bots].map(([botId, runs]) => ({
      id: `bot-${botId}`,
      title: botNames.get(botId) ?? "Bot",
      description: `${runs} ${runs === 1 ? "run" : "runs"} this week`,
    })),
  };
}

function BotsTab({ rows, updatedAt, timezone }: { rows: BotUsage[]; updatedAt: number; timezone: string }) {
  const bots = useBots();
  const { vendors, bots: runs } = usageRows(rows, new Map((bots.data ?? []).map((b) => [b.id, b.name])));
  const items = [...vendors, ...runs];
  return (
    <Box className="flex flex-col gap-1.5">
      <SectionHeader
        title="Bots"
        action={
          <Text as="span" className="text-sm text-muted-foreground">
            Updated {hm(new Date(updatedAt), timezone)}
          </Text>
        }
      />
      <ListSection
        items={
          items.length > 0
            ? items
            : [{ id: "none", title: "Nothing used yet", description: "Requests and Runs of your Bots show here." }]
        }
      />
    </Box>
  );
}

/** Changes when Duck Bot has a newer check of one Coding Agent. */
const checksOf = (usage: UsageView) =>
  usage.codingAgents.snapshots.map((s) => `${s.desktopId} ${s.agent} ${s.checkedAt}`).join();

export function UsagePage({ onPair }: { onPair: () => void }) {
  const usage = useUsage(7);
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
  useHeaderAction({
    label: "Refresh",
    media: useMemo(() => <Icon as={RefreshCw} />, []),
    disabled: usage.isPending,
    loading: waiting,
    loadingLabel: "Refreshing…",
    onAction: refresh,
  });

  const state = usage.isPending ? (
    <LoadingRows rows={4} />
  ) : usage.data ? null : (
    <ErrorState error={usage.error} onRetry={() => usage.refetch()} />
  );
  return (
    <Tabs defaultValue="limits" className="gap-6">
      <TabsList>
        <TabsTrigger value="limits">Limits</TabsTrigger>
        <TabsTrigger value="bots">Bots</TabsTrigger>
      </TabsList>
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
            <BotsTab rows={usage.data.bots.rows} updatedAt={usage.dataUpdatedAt} timezone={timezone} />
          ) : null)}
      </TabsContent>
    </Tabs>
  );
}
