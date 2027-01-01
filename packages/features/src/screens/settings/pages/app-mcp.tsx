import { DetailAction } from "./detail-action";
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
  MAX_APP_ACCOUNTS,
  allAppAccounts,
  appAccountLabel,
  appAccounts,
  appSource,
  appStateOfBot,
  appsOfUser,
  type AppCatalogItem,
  type AppConnection,
  type McpClientInput,
  type McpServerInfo,
} from "@duckbot/domain";
import {
  Box,
  Button,
  DetailHeader,
  PLATFORM,
  useIsMobile,
  InlineEmpty,
  ListSection,
  LogoTile,
  Text,
  type ListSectionItem,
} from "@duckbot/ui";
import { useEffect, useRef, useState } from "react";
import { appPrompts } from "../app-prompts";
import { appLogo, mcpServerProblem } from "../catalog";
import { LoadingRows, RetryButton, errorMessage, failedToLoad } from "../parts";
import { ConnectButton, useConnectFlow, useSyncConnections, type ConnectFlow } from "./app-connect";
import { AppAccounts, NameDialog, type McpAccounts } from "./app-accounts";
import { useDisconnectAccount } from "./disconnect-account";
import { AppKeyDialog } from "./app-key";
import { Example, TriggerWebhook, toolCount, toolRow } from "./app-parts";
import { BotsOfApp } from "./bots-of-app";
import { hasAccountSwitches } from "../../bot/pages/app-switches";
import { Prompts, UsedBy, useBotsWith, usePromptChat } from "./detail-parts";
import { ClientIdForm, useClientIdRequest } from "./mcp-client-id";
import { SignInCard, useSignIn } from "./mcp-sign-in";

const hasConfirmedTool = (server: McpServerInfo) => server.tools.some((t) => t.actionClass !== null);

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
  several,
  details,
  onReview,
}: {
  server: McpServerInfo | undefined;
  /** The App has more than one MCP account, and each one has its own tools. */
  several: boolean;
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
        <Text className="text-sm text-muted-foreground">
          {several
            ? `These are the tools of ${appAccountLabel(server.account ?? { name: null, identity: null }, server.name)}. You review the tools of each account.`
            : "The Policy of each Bot decides what it can do on its own."}
        </Text>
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
 * Another account through Composio. The User needs it only for Triggers, because the MCP server sends no events. The
 * account is then in the list of the App.
 */
function TriggersThroughComposio({
  app,
  connection,
  flow,
}: {
  app: AppCatalogItem;
  connection: AppConnection | undefined;
  flow: ConnectFlow;
}) {
  const isMore = connection !== undefined && appAccounts(connection).length > 0;
  return (
    <ListSection
      legend="Through Composio"
      items={[
        {
          id: "composio",
          title: "Triggers",
          description: `Only needed to wake a Bot when ${app.name} changes. Uses your Composio key.`,
          actions: (
            <ConnectButton
              label="Connect"
              name={`${app.name} through Composio`}
              toolkit={app.toolkit}
              flow={flow}
              {...(isMore ? { input: { add: true } } : {})}
            />
          ),
        },
      ]}
    />
  );
}

/** What a sign-in or a key is for: the first account, another one, or one that the User has. */
type Target = { server?: McpServerInfo; add?: true };

/** Connects the App, or signs in again. The User opens the page of the vendor with a click. */
function useMcpConnect(app: AppCatalogItem, onConnected: (server: string, isMore: boolean) => void) {
  const platform = usePlatform();
  const add = useAddMcpServer();
  const again = useSignInMcpServer();
  const cancel = useCancelMcpSignIn();
  const remove = useRemoveMcpServer();
  const target = useRef<Target>({});
  const [isAdding, setIsAdding] = useState(false);
  const clientId = useClientIdRequest();
  const flow = useSignIn((id) => {
    // A new sign-in keeps the confirmed tools, so the page shows the result.
    const { server, add: isMore } = target.current;
    flow.stop();
    if (!server) onConnected(id, isMore === true);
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
  const start = async (to: Target, client?: McpClientInput | "change") => {
    if (busy.current) return;
    busy.current = true;
    target.current = to;
    const { server } = to;
    setIsAdding(to.add === true);
    add.reset();
    again.reset();
    flow.stop();
    if (typeof client !== "object") clientId.close();
    try {
      const answer = server
        ? await again.mutateAsync({ id: server.id, signIn, ...(client ? { client } : {}) })
        : await add.mutateAsync({
            app: app.toolkit,
            signIn,
            ...(typeof client === "object" ? { client } : {}),
            ...(to.add ? { add: true as const } : {}),
          });
      if ("needsClientId" in answer) return clientId.ask(answer);
      clientId.close();
      if ("authorizationUrl" in answer) {
        if (onPage.current) flow.start(answer);
        else cancel.mutate(answer.id);
      } else if (onPage.current) onConnected(answer.id, to.add === true);
      else remove.mutate(answer.id);
    } catch {
      // The page shows the error of the mutation.
    } finally {
      busy.current = false;
    }
  };
  const failure = add.error ?? again.error;
  const connecting = add.isPending || again.isPending || flow.opened;
  const isBusy = connecting || flow.signIn !== null || clientId.state !== null;
  return {
    flow,
    clientId,
    start: (to: Target, client?: "change") => void start(to, client),
    /** The client ID is for the sign-in that asked for it. */
    sendClient: (client: McpClientInput) => void start(target.current, client),
    connecting,
    /** One sign-in at a time. */
    isBusy,
    isAdding: isBusy && isAdding,
    error: flow.error ?? (failure ? errorMessage(failure) : null),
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
  const narrow = useIsMobile();
  const apps = useApps();
  const servers = useMcpServers();
  const details = useApp(app.toolkit);
  const mine = (servers.data ?? []).filter((s) => s.app === app.toolkit);
  const ofApp = (list: McpServerInfo[]) =>
    appsOfUser(apps.data?.connections ?? [], list).find((c) => c.toolkit === app.toolkit);
  const connection = ofApp(mine);
  // No Bot can use an account before the User confirmed one of its tools.
  const reviewed = ofApp(mine.filter(hasConfirmedTool));
  /** The first MCP account beside an account through Composio also gets a name. */
  const hasOthers = connection !== undefined && appAccounts(connection).some((a) => !a.server);
  /** The account that waits for its name. The tool review comes after it. */
  const [naming, setNaming] = useState<string | null>(null);
  const connect = useMcpConnect(app, (id, isMore) => (isMore || hasOthers ? setNaming(id) : onReview(id)));
  const flow = useConnectFlow(apps.data);
  useSyncConnections(apps.data, flow.waiting !== null);
  const refresh = useRefreshMcpServer();
  const [keyFor, setKeyFor] = useState<Target | null>(null);
  const appKey = details.data?.mcp?.key;
  const disconnect = useDisconnectAccount({
    more: (all, account) => {
      if (account.server) return appKey ? "The key stays in your Vault." : null;
      const isLast = appAccounts(all).every((a) => a.server || a.id === account.id);
      return isLast ? `They also lose the Triggers of ${app.name}.` : null;
    },
  });
  const used = useBotsWith((settings) => !settings.disabledApps.includes(app.toolkit));
  const chat = usePromptChat(
    useBotsWith((settings) => !!reviewed && appStateOfBot(reviewed, settings) === "connected"),
  );
  const { bot, openChat } = chat;

  if (failedToLoad(servers))
    return (
      <InlineEmpty title={`${app.name} did not load`} description="Check your connection. Then try again.">
        <RetryButton onRetry={() => servers.refetch()} />
      </InlineEmpty>
    );
  if (!servers.data) return <LoadingRows rows={4} />;

  const prompts = appPrompts(app);
  const canChat = !!reviewed && allAppAccounts(reviewed).some((a) => a.status === "connected");
  const info = details.data?.mcp;
  const server = mine.find((s) => s.status === "connected" && hasConfirmedTool(s)) ?? mine[0];
  const sign = (to: Target) => (appKey ? setKeyFor(to) : connect.start(to));
  const ofServer = (id: string) => mine.find((s) => s.id === id)!;
  let action;
  if (server?.status === "connected" && hasConfirmedTool(server))
    action = <DetailAction label="Try in chat" disabled={!bot} onAction={() => openChat()} />;
  else if (server?.status === "connected")
    action = <DetailAction label="Review tools" onAction={() => onReview(server.id)} />;
  else if (!server)
    action = (
      <DetailAction
        label="Connect"
        disabled={!details.data || (connect.isBusy && !connect.connecting)}
        loading={connect.connecting}
        loadingLabel="Connecting…"
        accessibleName={`Connect ${app.name}`}
        // Beside an account through Composio, it is another account of the App.
        onAction={() => sign({})}
      />
    );
  const accounts: McpAccounts = {
    problem: (id) => mcpServerProblem(ofServer(id)),
    action: (id, label) => {
      const row = ofServer(id);
      const name = label === null ? app.name : `${app.name} as ${label}`;
      if (row.status === "connected")
        return label !== null && !hasConfirmedTool(row) ? (
          <Button variant="outline" size="sm" aria-label={`Review tools of ${label}`} onClick={() => onReview(id)}>
            Review tools
          </Button>
        ) : null;
      if (row.status === "error")
        return (
          <Button
            variant="outline"
            size="sm"
            {...(label === null ? {} : { "aria-label": `Try ${label} again` })}
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(id)}
          >
            Try again
          </Button>
        );
      // Without a sign-in, only a new key can repair the connection.
      const needsKey = !row.signedIn;
      return (
        <Button
          variant="outline"
          size="sm"
          aria-label={needsKey ? `Add key ${name}` : `Sign in to ${name}`}
          disabled={needsKey ? !appKey : connect.isBusy}
          onClick={() => (needsKey ? setKeyFor({ server: row }) : connect.start({ server: row }))}
        >
          {needsKey ? "Add key" : "Sign in"}
        </Button>
      );
    },
    menu: (id) => {
      const row = ofServer(id);
      return [
        { label: "Review tools", onSelect: () => onReview(id) },
        ...(row.clientId
          ? [{ label: "Change client ID", onSelect: () => connect.start({ server: row }, "change") }]
          : []),
        ...(appKey ? [{ label: "Replace key", onSelect: () => setKeyFor({ server: row }) }] : []),
      ];
    },
    // An App without a sign-in and without a key has only one account.
    add:
      mine.length > 0 && !mine.some((s) => s.signedIn || s.authSecretName !== null)
        ? null
        : {
            busy: connect.isAdding,
            start: () => {
              if (connect.isBusy) return;
              const to: Target = mine.length > 0 ? { add: true } : {};
              if (details.data) return sign(to);
              // The accounts can show before the details, which say if the App needs a key.
              void details.refetch({ cancelRefetch: false }).then(({ data }) => {
                if (data?.mcp?.key) setKeyFor(to);
                else if (data) connect.start(to);
              });
            },
          },
  };
  const named = connection && naming ? appAccounts(connection).find((a) => a.server === naming) : undefined;
  const isFull = connection !== undefined && appAccounts(connection).length >= MAX_APP_ACCOUNTS;
  const error = connect.error ?? (refresh.error ? errorMessage(refresh.error) : null);
  const accountsFirst = !!connection && hasAccountSwitches(connection);
  const bots = hasAccountSwitches(connection) ? (
    <BotsOfApp legend="Bots that can use it" app={connection} />
  ) : (
    <UsedBy legend="Bots that can use it" used={used} view="apps" />
  );
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        layout={((PLATFORM as string) === "native" || narrow) && !accountsFirst ? "stacked" : "row"}
        media={
          <LogoTile
            app={appLogo(app.toolkit)}
            name={app.name}
            className={(PLATFORM as string) === "native" ? undefined : "rounded-full!"}
            size={accountsFirst || (!narrow && (PLATFORM as string) !== "native") ? 60 : 56}
          />
        }
        title={app.name}
        description={
          app.toolkit === "notion" && !connection ? "Read and update your pages from chat." : app.description
        }
        action={action}
      />
      {error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{error}</Text>
        </Box>
      ) : null}
      <ClientIdForm
        name={app.name}
        asked={connect.clientId}
        pending={connect.connecting}
        onSubmit={connect.sendClient}
      />
      <SignInCard name={app.name} flow={connect.flow} />
      {keyFor && appKey ? (
        <AppKeyDialog
          app={app}
          appKey={appKey}
          server={keyFor.server}
          add={keyFor.add === true}
          several={mine.length > 1}
          onClose={() => setKeyFor(null)}
          onConnected={(id) => (keyFor.add || (hasOthers && !keyFor.server) ? setNaming(id) : onReview(id))}
        />
      ) : null}
      {connection && named ? (
        <NameDialog app={connection} account={named} isNew onClose={() => onReview(naming!)} />
      ) : null}
      {!accountsFirst ? (
        canChat ? (
          <Prompts prompts={prompts} chat={chat} />
        ) : (
          <Example prompt={prompts[0]} toolkit={app.toolkit} />
        )
      ) : null}
      <AppAccounts
        legend="Accounts"
        toolkit={app.toolkit}
        name={app.name}
        app={connection}
        flow={flow}
        disconnect={disconnect}
        mcp={accounts}
      />
      {accountsFirst ? bots : null}
      {accountsFirst && canChat ? <Prompts prompts={prompts} chat={chat} /> : null}
      <WhatItCanDo server={server} several={mine.length > 1} details={details} onReview={onReview} />
      {!accountsFirst ? bots : null}
      {info?.inComposio !== false && !isFull ? (
        <TriggersThroughComposio app={app} connection={connection} flow={flow} />
      ) : null}
      {flow.error ? <Text className="text-sm text-destructive">{flow.error}</Text> : null}
      <TriggerWebhook toolkit={app.toolkit} onOpenVault={onOpenVault} />
      <ListSection
        legend="Information"
        items={[
          ...(info ? [{ id: "developer", title: "Developer", value: info.developer }] : []),
          { id: "source", title: "Connects with", value: appSource(app.name, "mcp") },
          ...(info ? [{ id: "website", title: "Website", value: info.website }] : []),
        ]}
      />
      {flow.dialog}
      {disconnect.dialog}
    </Box>
  );
}
