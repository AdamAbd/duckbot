import { useApps, useBotSettings, useMcpServers } from "@duckbot/data";
import {
  appConnectionType,
  accountsOnForBot,
  appAccounts,
  appsOfUser,
  appStateOfBot,
  isAppOnForBot,
  isMcpServerOn,
  type AppConnection,
  type Bot,
  type BotSettings,
} from "@duckbot/domain";
import { Box, Button, Icon, ListSection, PLATFORM, Switch, Text, type ListSectionItem } from "@duckbot/ui";
import { Blocks, ChevronRight, Plus } from "lucide-react";
import { LoadFailure } from "../../desk/load-failure";
import { appLogo, mcpServerProblem } from "../../settings/catalog";
import { connectionProblem } from "../../settings/pages/app-connect";
import { LoadingRows, Logo, NotReady, errorMessage, failedToLoad } from "../../settings/parts";
import { accountNames, hasAccountSwitches, turnOnApp, useAppSwitches } from "./app-switches";
import { Lead } from "./parts";

/** `Apps` of one Bot (Figma 12.02 J6). An App that is off stays connected for the other Bots. */
export function BotAppsView({
  bot,
  onMore,
  onAccounts,
  onApp,
  onMcp,
}: {
  bot: Bot;
  onMore: () => void;
  /** The accounts of one App for this Bot. */
  onAccounts: (toolkit: string) => void;
  /** The page of one App in Settings. */
  onApp: (toolkit: string) => void;
  /** The page of one custom MCP server in Settings. */
  onMcp: (id: string) => void;
}) {
  const settings = useBotSettings(bot.slug);
  const apps = useApps();
  const mcp = useMcpServers();
  if (!settings.data || !apps.data) return <NotReady queries={[settings, apps]} rows={3} />;
  if (mcp.isPending && !mcp.isPaused) return <LoadingRows rows={3} />;
  return (
    <AppList
      bot={bot}
      settings={settings.data}
      connections={apps.data.connections}
      mcp={mcp}
      onMore={onMore}
      onAccounts={onAccounts}
      onApp={onApp}
      onMcp={onMcp}
    />
  );
}

function AppList({
  bot,
  settings: s,
  connections,
  mcp,
  onMore,
  onAccounts,
  onApp,
  onMcp,
}: Parameters<typeof BotAppsView>[0] & {
  settings: BotSettings;
  connections: AppConnection[];
  mcp: ReturnType<typeof useMcpServers>;
}) {
  const switches = useAppSwitches(bot.slug, s);
  const setApp = (c: AppConnection, on: boolean) => {
    if (!on) switches.setApp(c, false);
    else if (!turnOnApp(c, s, switches)) onAccounts(c.toolkit);
  };
  const servers = mcp.data ?? [];
  const items: ListSectionItem[] = [
    ...appsOfUser(connections, servers).map((c) => {
      const on = isAppOnForBot(c, s);
      const ready = appStateOfBot(c, s) !== "not-connected";
      const expired = accountsOnForBot(c, s).find((a) => a.status !== "connected");
      const server = servers.find((m) => m.id === (expired ?? appAccounts(c)[0])?.server);
      const needsKey = server?.status === "needs-sign-in" && !server.signedIn;
      return {
        id: c.toolkit,
        media: <Logo app={appLogo(c.toolkit)} name={c.name} />,
        title: c.name,
        description: !ready ? (
          <Text as="span" className="text-destructive">
            {(server && mcpServerProblem(server)) ?? connectionProblem(expired ?? c)}
          </Text>
        ) : on ? (
          accountNames(c, s)
        ) : (
          "Off"
        ),
        actions: (
          <Box className="flex flex-row items-center gap-1">
            {ready ? (
              <Switch
                aria-label={c.name}
                checked={on}
                // Without the MCP servers, the switch would leave the other accounts of the App on.
                disabled={!mcp.data && appConnectionType(c.toolkit) === "mcp"}
                onCheckedChange={(next: boolean) => setApp(c, next)}
              />
            ) : (
              <Button
                variant="outline"
                size="sm"
                aria-label={needsKey ? `Add key ${c.name}` : `Sign in to ${c.name}`}
                onClick={() => onApp(c.toolkit)}
              >
                {needsKey ? "Add key" : "Sign in"}
              </Button>
            )}
            {hasAccountSwitches(c) ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Accounts of ${c.name}`}
                onClick={() => onAccounts(c.toolkit)}
              >
                <Icon as={ChevronRight} />
              </Button>
            ) : null}
          </Box>
        ),
      };
    }),
    ...servers
      .filter((m) => !m.app)
      .map((m) => {
        const on = isMcpServerOn({ id: m.id }, s);
        const expired = m.signedIn && m.status === "needs-sign-in";
        return {
          id: `mcp-${m.id}`,
          media: <Icon as={Blocks} className="size-4" />,
          title: m.name,
          description: expired ? (
            <Text as="span" className="text-destructive">
              Sign in again
            </Text>
          ) : on ? (
            "Custom MCP"
          ) : (
            "Off"
          ),
          actions: expired ? (
            <Button variant="outline" size="sm" aria-label={`Sign in to ${m.name}`} onClick={() => onMcp(m.id)}>
              Sign in
            </Button>
          ) : (
            <Switch
              aria-label={m.name}
              checked={on}
              onCheckedChange={(next: boolean) => switches.setMcpServer(m.id, next)}
            />
          ),
        };
      }),
  ];
  return (
    <Box className={(PLATFORM as string) === "web" ? "flex flex-col gap-6" : "flex flex-col gap-5"}>
      <Lead>Pick the apps and accounts {bot.name} can use.</Lead>
      {items.length > 0 ? <ListSection items={items} /> : null}
      {failedToLoad(mcp) ? <LoadFailure subject="your MCP servers" onRetry={() => mcp.refetch()} /> : null}
      {switches.error ? <Text className="text-sm text-destructive">{errorMessage(switches.error)}</Text> : null}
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
