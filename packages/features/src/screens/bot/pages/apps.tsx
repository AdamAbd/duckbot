import { useApps, useBotSettings, useMcpServers } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import { Box, Button, Icon, Switch, Text, type ListSectionItem } from "@duckbot/ui";
import { Monitor, Plus } from "lucide-react";
import { appLogo } from "../../settings/catalog";
import { ErrorState, LoadingRows, Logo, errorMessage } from "../../settings/parts";
import { Cards, Lead, useOptimisticSettings } from "./parts";

export function BotAppsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useBotSettings(bot.slug);
  const apps = useApps();
  const mcp = useMcpServers();
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending || apps.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  if (apps.isError) return <ErrorState error={apps.error} onRetry={() => apps.refetch()} />;
  const s = settings.data;
  const toggle = (key: "disabledApps" | "disabledMcpServers", id: string, on: boolean) => {
    const next = on ? s[key].filter((x) => x !== id) : [...new Set([...s[key], id])];
    optimistic.update({ [key]: next }, { [key]: next });
  };
  const items: ListSectionItem[] = [
    ...apps.data.connections.map((c) => ({
      id: c.toolkit,
      media: <Logo app={appLogo(c.toolkit)} name={c.name} />,
      title: c.name,
      description:
        c.status === "connected" ? (
          (c.accountLabel ?? "Connected")
        ) : (
          <Text as="span" className="text-destructive">
            Sign-in expired
          </Text>
        ),
      actions:
        c.status === "connected" ? (
          <Switch
            aria-label={c.name}
            checked={!s.disabledApps.includes(c.toolkit)}
            onCheckedChange={(on: boolean) => toggle("disabledApps", c.toolkit, on)}
          />
        ) : (
          <Button variant="outline" size="sm" onClick={onMore}>
            Reconnect
          </Button>
        ),
    })),
    ...(mcp.data ?? []).map((m) => ({
      id: `mcp-${m.id}`,
      media: <Icon as={Monitor} className="size-4" />,
      title: m.name,
      description: "Custom MCP",
      actions: (
        <Switch
          aria-label={m.name}
          checked={!s.disabledMcpServers.includes(m.id)}
          onCheckedChange={(on: boolean) => toggle("disabledMcpServers", m.id, on)}
        />
      ),
    })),
    {
      id: "more",
      media: <Icon as={Plus} className="size-4" />,
      title: "More apps",
      description: "Connect in Settings",
      chevron: true,
      onSelect: onMore,
    },
  ];
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the apps {bot.name} can use.</Lead>
      <Cards items={items} />
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
    </Box>
  );
}
