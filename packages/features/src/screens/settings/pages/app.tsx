import { DetailAction } from "./detail-action";
import { useApp, useApps, usePlatform } from "@duckbot/data";
import { allAppAccounts, appStateOfBot, isAppOnForBot, type AppConnection, type AppDetails } from "@duckbot/domain";
import {
  Box,
  Button,
  DetailHeader,
  PLATFORM,
  useIsMobile,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  InlineEmpty,
  ListSection,
  LogoTile,
  Text,
  type ListSectionItem,
} from "@duckbot/ui";
import { Ellipsis, ExternalLink } from "lucide-react";
import { useState } from "react";
import { appPrompts } from "../app-prompts";
import { appLogo } from "../catalog";
import { LoadingRows, RetryButton, failedToLoad } from "../parts";
import { ConnectButton, DisconnectDialog, NotLoaded, useConnectFlow, useSyncConnections } from "./app-connect";
import { AppAccounts } from "./app-accounts";
import { onlyAccount, useDisconnectAccount } from "./disconnect-account";
import { McpAppDetailsPage } from "./app-mcp";
import { Example, TriggerWebhook, toolRow } from "./app-parts";
import { BotsOfApp } from "./bots-of-app";
import { Prompts, UsedBy, useBotsWith, usePromptChat } from "./detail-parts";
import { hasAccountSwitches } from "../../bot/pages/app-switches";

function WhatItCanDo({ details }: { details: ReturnType<typeof useApp> }) {
  if (failedToLoad(details))
    return (
      <InlineEmpty title="What it can do did not load" description="You can connect the App after this loads.">
        <RetryButton onRetry={() => details.refetch()} />
      </InlineEmpty>
    );
  if (!details.data)
    return (
      <ListSection legend="What it can do">
        <LoadingRows rows={3} />
      </ListSection>
    );
  const { tools, name } = details.data;
  if (!tools)
    return (
      <ListSection legend="What it can do">
        <Text className="text-sm text-muted-foreground">
          {`Duck Bot does not have the tool list of ${name}. The Policy of each Bot still applies to every tool.`}
        </Text>
      </ListSection>
    );
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection legend="What it can do" items={tools.map(toolRow)} />
      <Text className="text-sm text-muted-foreground">The Policy of each Bot decides what it can do on its own.</Text>
    </Box>
  );
}

const listDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function information(details: AppDetails | undefined): ListSectionItem[] {
  return [
    { id: "source", title: "Connects with", value: "Composio" },
    ...(details?.tools
      ? [{ id: "list", title: "Tool list", value: `Public Composio list, ${listDay(details.toolsCheckedOn)}` }]
      : []),
  ];
}

interface AppDetailsProps {
  toolkit: string;
  onBrowse: () => void;
  onOpenVault: () => void;
  /** The tool review of the MCP server of an App. */
  onReview: (server: string) => void;
}

/** One App (Figma G26, G32, M29). The catalog says how it connects. */
export function AppDetailsPage(props: AppDetailsProps) {
  const apps = useApps();
  const app = apps.data?.catalog.find((a) => a.toolkit === props.toolkit);
  return app?.connection === "mcp" ? (
    <McpAppDetailsPage app={app} onOpenVault={props.onOpenVault} onReview={props.onReview} />
  ) : (
    <ComposioAppDetailsPage {...props} />
  );
}

/** What it can do before `Connect`, then its account, its Bots and three prompts. */
function ComposioAppDetailsPage({ toolkit, onBrowse, onOpenVault }: AppDetailsProps) {
  const narrow = useIsMobile();
  const apps = useApps();
  const details = useApp(toolkit);
  const connection = apps.data?.connections.find((c) => c.toolkit === toolkit);
  // One account works. It can be another one than the first.
  const connected = !!connection && allAppAccounts(connection).some((a) => a.status === "connected");
  const used = useBotsWith((settings) =>
    connection ? isAppOnForBot(connection, settings) : !settings.disabledApps.includes(toolkit),
  );
  const chat = usePromptChat(
    useBotsWith((settings) => !!connection && appStateOfBot(connection, settings) === "connected"),
  );
  const platform = usePlatform();
  const flow = useConnectFlow(apps.data);
  const [disconnecting, setDisconnecting] = useState<AppConnection | null>(null);
  const disconnect = useDisconnectAccount();
  useSyncConnections(apps.data, flow.waiting !== null);

  if (failedToLoad(apps)) return <NotLoaded onRetry={() => apps.refetch()} />;
  if (!apps.data) return <LoadingRows rows={4} />;
  const app = apps.data.catalog.find((a) => a.toolkit === toolkit);
  if (!app)
    return (
      <InlineEmpty title="Duck Bot does not have this App">
        <Button variant="outline" onClick={onBrowse}>
          Browse Apps
        </Button>
      </InlineEmpty>
    );

  const prompts = appPrompts(app);
  const { bot, openChat } = chat;
  const waiting = flow.waiting;
  const only = connection ? onlyAccount(connection) : null;
  const accountsFirst = !!connection && hasAccountSwitches(connection);
  const bots = hasAccountSwitches(connection) ? (
    <BotsOfApp legend="Bots that can use it" app={connection} />
  ) : (
    <UsedBy legend={connection ? "Used by" : "Bots that can use it"} used={used} view="apps" />
  );
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        layout={((PLATFORM as string) === "native" || narrow) && !accountsFirst ? "stacked" : "row"}
        media={
          <LogoTile
            app={appLogo(toolkit)}
            name={app.name}
            className={(PLATFORM as string) === "native" ? undefined : "rounded-full!"}
            size={accountsFirst || (!narrow && (PLATFORM as string) !== "native") ? 60 : 56}
          />
        }
        title={app.name}
        description={
          app.toolkit === "notion" && !connection ? "Read and update your pages from chat." : app.description
        }
        action={
          <Box className="flex flex-row items-center gap-2">
            {connected ? (
              <DetailAction label="Try in chat" disabled={!bot} onAction={() => openChat()} />
            ) : connection ? null : (
              <ConnectButton
                primary
                label="Connect"
                name={app.name}
                toolkit={toolkit}
                flow={flow}
                disabled={!details.data}
              />
            )}
            {connection ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label={`${app.name} options`}>
                      <Icon as={Ellipsis} />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => (only ? disconnect.ask(connection, only) : setDisconnecting(connection))}
                  >
                    Disconnect
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </Box>
        }
      />
      {flow.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{flow.error}</Text>
        </Box>
      ) : null}
      {waiting ? (
        <Box className="flex flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-muted-foreground">Finish the sign-in on the page that opened.</Text>
          {/* The same link: the browser can block the first page, and a new link is a second sign-in. */}
          <Button variant="link" size="sm" onClick={() => void platform.openExternal(waiting.url)}>
            Open it again
            <Icon as={ExternalLink} className="size-3.5" />
          </Button>
        </Box>
      ) : null}
      {!accountsFirst ? (
        connected ? (
          <Prompts prompts={prompts} chat={chat} />
        ) : (
          <Example prompt={prompts[0]} toolkit={app.toolkit} />
        )
      ) : null}
      <AppAccounts
        legend="Accounts"
        toolkit={toolkit}
        name={app.name}
        app={connection}
        flow={flow}
        disconnect={disconnect}
      />
      {accountsFirst ? bots : null}
      {accountsFirst && connected ? <Prompts prompts={prompts} chat={chat} /> : null}
      <WhatItCanDo details={details} />
      {!accountsFirst ? bots : null}
      <TriggerWebhook toolkit={toolkit} onOpenVault={onOpenVault} />
      <ListSection legend="Information" items={information(details.data)} />
      {flow.dialog}
      {disconnect.dialog}
      <DisconnectDialog app={disconnecting} onClose={() => setDisconnecting(null)} />
    </Box>
  );
}
