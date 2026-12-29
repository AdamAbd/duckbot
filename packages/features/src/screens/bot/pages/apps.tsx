import { useApps, useBotSettings, useMcpServers } from "@duckbot/data";
import {
  accountsOnForBot,
  appAccounts,
  appConnectionType,
  appSource,
  appStateOfBot,
  isAppOnForBot,
  isMcpServerOn,
  type AppConnection,
  type Bot,
  type BotSettings,
} from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Switch, Text, type ListSectionItem } from "@duckbot/ui";
import { Blocks, ChevronRight, Plus } from "lucide-react";
import { LoadFailure } from "../../desk/load-failure";
import { appLogo } from "../../settings/catalog";
import { connectionProblem } from "../../settings/pages/app-connect";
import { LoadingRows, Logo, NotReady, errorMessage, failedToLoad } from "../../settings/parts";
import { accountNames, hasAccountSwitches, useAppSwitches } from "./app-switches";
import { Lead } from "./parts";

const withSource = (source: string | null, text: string) => (source ? `${source} · ${text}` : text);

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
    if (!on || accountsOnForBot(c, s.appAccountChoices).length > 0 || !hasAccountSwitches(c))
      return switches.setApp(c.toolkit, on);
    // No account is on. One account needs no question. With more, the User selects.
    const [only, ...others] = appAccounts(c);
    if (only && others.length === 0) return switches.setApp(c.toolkit, true, { [only.id]: true });
    switches.setApp(c.toolkit, true);
    onAccounts(c.toolkit);
  };
  // An App can have two connections. Then each row and its switch say which one they are.
  const both = new Set((mcp.data ?? []).flatMap((m) => (m.app ? [m.app] : [])));
  const items: ListSectionItem[] = [
    ...connections.map((c) => {
      const on = isAppOnForBot(c, s);
      const ready = appStateOfBot(c, s) !== "not-connected";
      const expired = accountsOnForBot(c, s.appAccountChoices).find((a) => a.status !== "connected");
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
            {withSource(source, connectionProblem(expired ?? c))}
          </Text>
        ) : !on ? (
          withSource(source, "Off")
        ) : (
          withSource(source, accountNames(c, s))
        ),
        actions: (
          <Box className="flex flex-row items-center gap-1">
            {ready ? (
              <Switch aria-label={label} checked={on} onCheckedChange={(next: boolean) => setApp(c, next)} />
            ) : (
              <Button variant="outline" size="sm" aria-label={`Sign in to ${label}`} onClick={() => onApp(c.toolkit)}>
                Sign in
              </Button>
            )}
            {hasAccountSwitches(c) ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Accounts of ${label}`}
                onClick={() => onAccounts(c.toolkit)}
              >
                <Icon as={ChevronRight} />
              </Button>
            ) : null}
          </Box>
        ),
      };
    }),
    ...(mcp.data ?? []).map((m) => {
      const on = isMcpServerOn(m.id, s);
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
    <Box className="flex flex-col gap-5">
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
