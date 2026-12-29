import { useApps, useBotSettings, useMcpServers } from "@duckbot/data";
import { appConnectionType, appSource, appStateOfBot, type Bot } from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Switch, Text, type ListSectionItem } from "@duckbot/ui";
import { Blocks, Plus } from "lucide-react";
import { LoadFailure } from "../../desk/load-failure";
import { appLogo } from "../../settings/catalog";
import { connectionProblem } from "../../settings/pages/app-connect";
import { LoadingRows, Logo, NotReady, errorMessage, failedToLoad } from "../../settings/parts";
import { Lead, useOptimisticSettings } from "./parts";

const withSource = (source: string | null, text: string) => (source ? `${source} · ${text}` : text);

/** `Apps` of one Bot (Figma 12.02 J6). An App that is off stays connected for the other Bots. */
export function BotAppsView({
  bot,
  onMore,
  onApp,
  onMcp,
}: {
  bot: Bot;
  onMore: () => void;
  /** The page of one App in Settings. */
  onApp: (toolkit: string) => void;
  /** The page of one custom MCP server in Settings. */
  onMcp: (id: string) => void;
}) {
  const settings = useBotSettings(bot.slug);
  const apps = useApps();
  const mcp = useMcpServers();
  const optimistic = useOptimisticSettings(bot.slug);
  if (!settings.data || !apps.data) return <NotReady queries={[settings, apps]} rows={3} />;
  if (mcp.isPending && !mcp.isPaused) return <LoadingRows rows={3} />;
  const s = settings.data;
  const toggle = (key: "disabledApps" | "disabledMcpServers", id: string) => (on: boolean) => {
    const others = (optimistic.latest() ?? s)[key].filter((x) => x !== id);
    const next = on ? others : [...others, id];
    optimistic.update({ [key]: next }, { [key]: next });
  };
  // An App can have two connections. Then each row and its switch say which one they are.
  const both = new Set((mcp.data ?? []).flatMap((m) => (m.app ? [m.app] : [])));
  const items: ListSectionItem[] = [
    ...apps.data.connections.map((c) => {
      const on = !s.disabledApps.includes(c.toolkit);
      const ready = c.status === "connected";
      const mcpApp = appConnectionType(c.toolkit) === "mcp";
      // Two rows with the same name need their source in each state.
      const source = mcpApp ? "Composio" : null;
      const label = both.has(c.toolkit) ? `${c.name} through Composio` : c.name;
      return {
        id: c.toolkit,
        media: <Logo app={appLogo(c.toolkit)} name={c.name} />,
        title: c.name,
        description: !ready ? (
          <Text as="span" className="text-destructive">
            {withSource(source, connectionProblem(c))}
          </Text>
        ) : !on ? (
          withSource(source, "Off")
        ) : appStateOfBot(c, s) === "connected" ? (
          withSource(source, c.accountLabel ?? "Connected")
        ) : (
          withSource(source, `${bot.name} can't use the accounts yet`)
        ),
        actions: ready ? (
          <Switch aria-label={label} checked={on} onCheckedChange={toggle("disabledApps", c.toolkit)} />
        ) : (
          <Button variant="outline" size="sm" aria-label={`Sign in to ${label}`} onClick={() => onApp(c.toolkit)}>
            Sign in
          </Button>
        ),
      };
    }),
    ...(mcp.data ?? []).map((m) => {
      const on = !s.disabledMcpServers.includes(m.id);
      const expired = m.signedIn && m.status === "needs-sign-in";
      const source = m.app ? appSource(m.name, "mcp") : null;
      return {
        id: `mcp-${m.id}`,
        media: m.app ? <Logo app={appLogo(m.app)} name={m.name} /> : <Icon as={Blocks} className="size-4" />,
        title: m.name,
        description: expired ? (
          <Text as="span" className="text-destructive">
            {withSource(source, "Sign in again")}
          </Text>
        ) : on ? (
          (source ?? "Custom MCP")
        ) : (
          withSource(source, "Off")
        ),
        actions: expired ? (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Sign in to ${m.name}`}
            onClick={() => (m.app ? onApp(m.app) : onMcp(m.id))}
          >
            Sign in
          </Button>
        ) : (
          <Switch aria-label={m.name} checked={on} onCheckedChange={toggle("disabledMcpServers", m.id)} />
        ),
      };
    }),
  ];
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the apps {bot.name} can use.</Lead>
      {items.length > 0 ? <ListSection items={items} /> : null}
      {failedToLoad(mcp) ? <LoadFailure subject="your MCP servers" onRetry={() => mcp.refetch()} /> : null}
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
      <ListSection
        items={[
          {
            id: "more",
            media: <Icon as={Plus} className="size-4" />,
            title: "More apps",
            description: "Connect in Settings",
            chevron: true,
            onSelect: onMore,
          },
        ]}
      />
    </Box>
  );
}
