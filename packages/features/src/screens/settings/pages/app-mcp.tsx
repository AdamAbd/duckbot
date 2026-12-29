import {
  useAddMcpServer,
  useApp,
  useApps,
  useCancelMcpSignIn,
  useMcpServers,
  usePlatform,
  useRefreshMcpServer,
  useRemoveMcpServer,
  useSignInMcpServer,
} from "@duckbot/data";
import {
  ACTION_CLASSES,
  ACTION_CLASS_LABELS,
  appSource,
  appStateOfBot,
  isAppOnForBot,
  isMcpServerOn,
  type AppCatalogItem,
  type AppConnection,
  type McpClientInput,
  type McpServerInfo,
} from "@duckbot/domain";
import {
  Box,
  Button,
  DetailHeader,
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
import { Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { appPrompts } from "../app-prompts";
import { appLogo, mcpServerProblem, relativeDay } from "../catalog";
import { ConfirmDialog, LoadingRows, RetryButton, errorMessage, failedToLoad } from "../parts";
import { ConnectButton, DisconnectDialog, useConnectFlow, useSyncConnections } from "./app-connect";
import { AppAccounts } from "./app-accounts";
import { onlyAccount, useDisconnectAccount } from "./disconnect-account";
import { AppKeyDialog } from "./app-key";
import { Example, TriggerWebhook, toolCount, toolRow } from "./app-parts";
import { BotsOfApp } from "./bots-of-app";
import { hasAccountSwitches } from "../../bot/pages/app-switches";
import { Prompts, UsedBy, useBotsWith, usePromptChat } from "./detail-parts";
import { ClientIdForm, useClientIdRequest } from "./mcp-client-id";
import { SignInCard, useSignIn } from "./mcp-sign-in";

/** The tools of the server by the Action Class that the User confirmed. */
function confirmedTools(server: McpServerInfo): ListSectionItem[] {
  const waiting = server.tools.filter((t) => t.actionClass === null).length;
  return [
    ...ACTION_CLASSES.flatMap((actionClass) => {
      const names = server.tools.filter((t) => t.actionClass === actionClass).map((t) => t.name);
      return names.length ? [toolRow({ actionClass, count: names.length, examples: names.slice(0, 3) })] : [];
    }),
    ...(waiting
      ? [
          {
            id: "review",
            title: "To review",
            description: "Bots can't use these tools until you confirm them.",
            value: toolCount(waiting),
          },
        ]
      : []),
  ];
}

function WhatItCanDo({
  server,
  details,
  onReview,
}: {
  server: McpServerInfo | undefined;
  details: ReturnType<typeof useApp>;
  onReview: (server: string) => void;
}) {
  if (server?.tools.length)
    return (
      <Box className="flex flex-col gap-1.5">
        <ListSection
          legend="What it can do"
          action={
            <Button variant="ghost" size="sm" onClick={() => onReview(server.id)}>
              Review tools
            </Button>
          }
          items={confirmedTools(server)}
        />
        <Text className="text-sm text-muted-foreground">The Policy of each Bot decides what it can do on its own.</Text>
      </Box>
    );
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
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend="What it can do"
        items={(details.data.mcp?.scope ?? []).map(({ actionClass, text }) => ({
          id: actionClass,
          title: ACTION_CLASS_LABELS[actionClass],
          description: text,
        }))}
      />
      <Text className="text-sm text-muted-foreground">
        {details.data.mcp?.key ? "You see each tool after you connect." : "You see each tool after you sign in."} Bots
        use only the tools that you confirm.
      </Text>
    </Box>
  );
}

/**
 * The connection of this App through Composio. It stays until the User changes it. Without one, the User can
 * add it for Triggers, because the MCP server sends no events.
 */
function ThroughComposio({
  app,
  connection,
  server,
}: {
  app: AppCatalogItem;
  connection: AppConnection | undefined;
  server: McpServerInfo | undefined;
}) {
  const apps = useApps();
  const flow = useConnectFlow(apps.data);
  const used = useBotsWith((settings) =>
    connection ? isAppOnForBot(connection, settings) : !settings.disabledApps.includes(app.toolkit),
  );
  const [disconnecting, setDisconnecting] = useState<AppConnection | null>(null);
  useSyncConnections(apps.data, flow.waiting !== null);
  const name = `${app.name} through Composio`;
  const stays = server ? `The ${appSource(app.name, "mcp")} stays connected.` : undefined;
  const disconnect = useDisconnectAccount(stays && `They also lose the Triggers of ${app.name}. ${stays}`);
  const only = connection ? onlyAccount(connection) : null;
  return (
    <>
      <AppAccounts
        legend="Through Composio"
        toolkit={app.toolkit}
        name={app.name}
        signInName={name}
        app={connection}
        others={server ? 1 : 0}
        flow={flow}
        disconnect={disconnect}
        action={
          connection ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Disconnect ${app.name} from Composio`}
              loading={only !== null && disconnect.loading === only.id}
              onClick={() => (only ? disconnect.ask(connection, only) : setDisconnecting(connection))}
            >
              Disconnect
            </Button>
          ) : null
        }
        empty={{
          id: "composio",
          title: "Triggers",
          description: `Only needed to wake a Bot when ${app.name} changes. Uses your Composio key.`,
          actions: <ConnectButton label="Connect" name={name} toolkit={app.toolkit} flow={flow} />,
        }}
      />
      {flow.error ? <Text className="text-sm text-destructive">{flow.error}</Text> : null}
      {hasAccountSwitches(connection) ? (
        <BotsOfApp legend="Bots through Composio" app={connection} />
      ) : connection ? (
        <UsedBy legend="Used through Composio by" used={used} view="apps" />
      ) : null}
      {flow.dialog}
      {disconnect.dialog}
      <DisconnectDialog
        app={disconnecting}
        {...(stays ? { description: `Bots lose the Composio tools and Triggers of ${app.name}. ${stays}` } : {})}
        onClose={() => setDisconnecting(null)}
      />
    </>
  );
}

/** Connects the App, or signs in again. The User opens the page of the vendor with a click. */
function useMcpConnect(app: AppCatalogItem, server: McpServerInfo | undefined, onReview: (server: string) => void) {
  const platform = usePlatform();
  const add = useAddMcpServer();
  const again = useSignInMcpServer();
  const cancel = useCancelMcpSignIn();
  const remove = useRemoveMcpServer();
  const isNew = useRef(false);
  const clientId = useClientIdRequest();
  const flow = useSignIn((id) => {
    // A new sign-in keeps the confirmed tools, so the page shows the result.
    if (isNew.current) onReview(id);
    else flow.stop();
  });
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const busy = useRef(false);
  const signIn = platform.kind === "web" ? "web" : "app";
  const start = async (client?: McpClientInput | "change") => {
    if (busy.current) return;
    busy.current = true;
    isNew.current = !server;
    add.reset();
    again.reset();
    flow.stop();
    if (typeof client !== "object") clientId.close();
    try {
      const answer = server
        ? await again.mutateAsync({ id: server.id, signIn, ...(client ? { client } : {}) })
        : await add.mutateAsync({ app: app.toolkit, signIn, ...(typeof client === "object" ? { client } : {}) });
      if ("needsClientId" in answer) return clientId.ask(answer);
      clientId.close();
      if ("authorizationUrl" in answer) {
        if (onPage.current) flow.start(answer);
        else cancel.mutate(answer.id);
      } else if (onPage.current) onReview(answer.id);
      else remove.mutate(answer.id);
    } catch {
      // The page shows the error of the mutation.
    } finally {
      busy.current = false;
    }
  };
  const failure = add.error ?? again.error;
  return {
    flow,
    clientId,
    start: (client?: McpClientInput | "change") => void start(client),
    connecting: add.isPending || again.isPending || flow.opened,
    error: flow.error ?? (failure ? errorMessage(failure) : null),
  };
}

function serverRow(server: McpServerInfo): ListSectionItem {
  const problem = mcpServerProblem(server);
  return {
    id: "account",
    title: appSource(server.name, "mcp"),
    description: `Connected ${relativeDay(server.createdAt)}`,
    ...(problem ? { value: problem, valueTone: "destructive" as const } : {}),
  };
}

/** One App that connects through the MCP server of its vendor. It needs no Composio Key. */
export function McpAppDetailsPage({
  app,
  onOpenVault,
  onReview,
}: {
  app: AppCatalogItem;
  onOpenVault: () => void;
  onReview: (server: string) => void;
}) {
  const apps = useApps();
  const servers = useMcpServers();
  const details = useApp(app.toolkit);
  const server = servers.data?.find((s) => s.app === app.toolkit);
  const connection = apps.data?.connections.find((c) => c.toolkit === app.toolkit);
  const connect = useMcpConnect(app, server, onReview);
  const refresh = useRefreshMcpServer();
  const remove = useRemoveMcpServer();
  const [disconnecting, setDisconnecting] = useState(false);
  const [askingKey, setAskingKey] = useState(false);
  const used = useBotsWith((settings) => !server || isMcpServerOn(server.id, settings));
  const usable = server?.status === "connected" && server.tools.some((t) => t.actionClass !== null);
  const usedComposio = useBotsWith((settings) => !!connection && appStateOfBot(connection, settings) === "connected");
  const chat = usePromptChat(usable ? used : usedComposio);
  const { bot, openChat } = chat;

  if (failedToLoad(servers))
    return (
      <InlineEmpty title={`${app.name} did not load`} description="Check your connection. Then try again.">
        <RetryButton onRetry={() => servers.refetch()} />
      </InlineEmpty>
    );
  if (!servers.data) return <LoadingRows rows={4} />;

  const prompts = appPrompts(app);
  const canChat = usable || connection?.status === "connected";
  const info = details.data?.mcp;
  const appKey = info?.key;
  // Without a sign-in, only a new key can repair the connection.
  const needsKey = server?.status === "needs-sign-in" && !server.signedIn;
  let signInLabel = server ? "Sign in" : "Connect";
  if (needsKey) signInLabel = "Add key";
  let action;
  if (usable)
    action = (
      <Button size="sm" disabled={!bot} onClick={() => openChat()}>
        Try in chat
      </Button>
    );
  else if (server?.status === "connected")
    action = (
      <Button size="sm" onClick={() => onReview(server.id)}>
        Review tools
      </Button>
    );
  else if (server?.status === "error")
    action = (
      <Button size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate(server.id)}>
        Try again
      </Button>
    );
  else
    action = (
      <Button
        size="sm"
        disabled={
          ((!server || needsKey) && !details.data) || connect.flow.signIn !== null || connect.clientId.state !== null
        }
        loading={connect.connecting}
        loadingLabel="Connecting…"
        aria-label={server && !needsKey ? `Sign in to ${app.name}` : `${signInLabel} ${app.name}`}
        onClick={() => (appKey ? setAskingKey(true) : connect.start())}
      >
        {signInLabel}
      </Button>
    );
  const error = connect.error ?? (refresh.error ? errorMessage(refresh.error) : null);
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        media={<LogoTile app={appLogo(app.toolkit)} name={app.name} size={56} />}
        title={app.name}
        description={app.description}
        action={
          <Box className="flex flex-row items-center gap-2">
            {action}
            {server ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label={`${app.name} options`}>
                      <Icon as={Ellipsis} />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end">
                  {server.clientId ? (
                    <DropdownMenuItem onSelect={() => connect.start("change")}>Change client ID</DropdownMenuItem>
                  ) : null}
                  {appKey ? <DropdownMenuItem onSelect={() => setAskingKey(true)}>Replace key</DropdownMenuItem> : null}
                  <DropdownMenuItem variant="destructive" onSelect={() => setDisconnecting(true)}>
                    Disconnect
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </Box>
        }
      />
      {error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{error}</Text>
        </Box>
      ) : null}
      <ClientIdForm name={app.name} asked={connect.clientId} pending={connect.connecting} onSubmit={connect.start} />
      <SignInCard name={app.name} flow={connect.flow} />
      {askingKey && appKey ? (
        <AppKeyDialog
          app={app}
          appKey={appKey}
          server={server}
          onClose={() => setAskingKey(false)}
          onConnected={onReview}
        />
      ) : null}
      {canChat ? <Prompts prompts={prompts} chat={chat} /> : <Example prompt={prompts[0]} />}
      {server ? <ListSection legend="Account" items={[serverRow(server)]} /> : null}
      <WhatItCanDo server={server} details={details} onReview={onReview} />
      <UsedBy legend={server ? "Used by" : "Bots that can use it"} used={used} view="apps" />
      {connection || info?.inComposio !== false ? (
        <ThroughComposio app={app} connection={connection} server={server} />
      ) : null}
      <TriggerWebhook toolkit={app.toolkit} onOpenVault={onOpenVault} />
      <ListSection
        legend="Information"
        items={[
          ...(info ? [{ id: "developer", title: "Developer", value: info.developer }] : []),
          { id: "source", title: "Connects with", value: appSource(app.name, "mcp") },
          ...(info ? [{ id: "website", title: "Website", value: info.website }] : []),
        ]}
      />
      <ConfirmDialog
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title={`Disconnect ${app.name}?`}
        description={
          connection
            ? `Bots lose the tools of the ${appSource(app.name, "mcp")}. The connection through Composio stays.`
            : `Bots can't use this App until you connect it again.${appKey ? " The key stays in your Vault." : ""}`
        }
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={() => server && remove.mutate(server.id, { onSuccess: () => setDisconnecting(false) })}
      />
    </Box>
  );
}
