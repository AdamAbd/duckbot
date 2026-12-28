import {
  queryKeys,
  useApps,
  useConnectApp,
  useDisconnectApp,
  useMcpServers,
  usePlatform,
  useRefreshApps,
  useSaveSecret,
} from "@duckbot/data";
import {
  COMPOSIO_KEY_NAME,
  START_APPS,
  type AppCatalogItem,
  type AppConnection,
  type McpServerInfo,
} from "@duckbot/domain";
import {
  AppLogo,
  Box,
  Button,
  Catalog,
  CatalogCard,
  CatalogSection,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  Text,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Blocks, Check, ChevronRight, Globe, KeyRound, Plug, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AgentsSection } from "../../control-plane/agents-section";
import { APP_CATEGORIES, CATALOG_CATEGORIES, appLogo } from "../catalog";
import { useHeaderAction } from "../header";
import { KeyDialog } from "../key-guide";
import { ConfirmDialog, Logo, RetryButton, errorMessage } from "../parts";

/** Composio's API host: the Composio key is only ever sent there. */
const COMPOSIO_BINDING = { host: "backend.composio.dev", header: "x-api-key", scheme: "" };
const POLL_MS = 3_000;
const LINK_TTL_MS = 10 * 60_000;
/** Names that move at the top, and Apps in the list before `Show all`. */
const MOVING_NAMES = 24;
const FIRST_APPS = 20;

/** While the list loads, only gray shapes show. */
const LOADING_NAMES = [{ label: "Apps" }];

const includes = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase());

/**
 * Connect one App: get the Composio sign-in link, open it in the system browser, then poll the
 * connection until it shows up (the link lives 10 minutes).
 */
function useAppConnect() {
  const platform = usePlatform();
  const connect = useConnectApp();
  const refresh = useRefreshApps();
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const refreshRef = useRef(refresh.mutateAsync);
  refreshRef.current = refresh.mutateAsync;

  useEffect(() => () => (timer.current ? clearInterval(timer.current) : undefined), []);

  const start = async (toolkit: string) => {
    setError(null);
    try {
      const link = await connect.mutateAsync(toolkit);
      await platform.openExternal(link.redirectUrl);
      setWaiting(toolkit);
      const until = Date.now() + LINK_TTL_MS;
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => {
        void refreshRef.current().then((apps) => {
          const done = apps.connections.some((c) => c.toolkit === toolkit && c.status === "connected");
          if (done || Date.now() > until) {
            if (timer.current) clearInterval(timer.current);
            setWaiting(null);
          }
        });
      }, POLL_MS);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return { start, waiting, connecting: connect.isPending ? connect.variables : null, error };
}

/** The User opened a sign-in page in the last 10 minutes and did not finish it. */
const isSigningIn = (c: AppConnection) =>
  c.status !== "connected" && Date.now() - Date.parse(c.updatedAt) < LINK_TTL_MS;

/** Finish a sign-in that started on another page: that page took its poll with it. */
function useFinishSignIn(connections: AppConnection[], paused: boolean) {
  const { mutate } = useRefreshApps();
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const active = !paused && connections.some(isSigningIn);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (connectionsRef.current.some(isSigningIn)) mutate();
      else clearInterval(timer);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, mutate]);
}

/** Every way to connect an App: the sign-in, and the Composio key before it when there is none. */
function useConnectFlow(configured: boolean) {
  const { start, waiting, connecting, error } = useAppConnect();
  const save = useSaveSecret();
  const qc = useQueryClient();
  const [keyDialog, setKeyDialog] = useState<{ connectNext?: string } | null>(null);
  return {
    waiting,
    connecting,
    error,
    addKey: () => setKeyDialog({}),
    connect: (toolkit: string) => (configured ? void start(toolkit) : setKeyDialog({ connectNext: toolkit })),
    dialog: keyDialog ? (
      <KeyDialog
        service="composio"
        onClose={() => setKeyDialog(null)}
        label="Composio key"
        pending={save.isPending}
        error={save.error ? errorMessage(save.error) : null}
        onSubmit={(value) =>
          save.mutate(
            { name: COMPOSIO_KEY_NAME, kind: "composio-key", vendor: null, binding: COMPOSIO_BINDING, value },
            {
              onSuccess: () => {
                setKeyDialog(null);
                void qc.invalidateQueries({ queryKey: queryKeys.apps });
                if (keyDialog.connectNext) void start(keyDialog.connectNext);
              },
            },
          )
        }
      />
    ) : null,
  };
}
type ConnectFlow = ReturnType<typeof useConnectFlow>;

function ConnectButton({
  label,
  name,
  toolkit,
  flow,
}: {
  label: "Connect" | "Sign in";
  name: string;
  toolkit: string;
  flow: ConnectFlow;
}) {
  const waiting = flow.waiting === toolkit;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={flow.connecting !== null}
      loading={waiting || flow.connecting === toolkit}
      loadingLabel={waiting ? "Waiting…" : "Connecting…"}
      aria-label={label === "Connect" ? `Connect ${name}` : `Sign in to ${name}`}
      onClick={() => flow.connect(toolkit)}
    >
      {label}
    </Button>
  );
}

function NotLoaded({ onRetry }: { onRetry: () => unknown }) {
  return (
    <InlineEmpty
      tile
      icon={<Icon as={Plug} className="size-6" />}
      title="Apps did not load"
      description="Check your connection. Then try again."
    >
      <RetryButton onRetry={onRetry} />
    </InlineEmpty>
  );
}

function NoResults({ onAddCustom }: { onAddCustom: () => void }) {
  return (
    <InlineEmpty
      tile
      icon={<Icon as={Search} className="size-6" />}
      title="No Apps found"
      description="Add it as a custom MCP server."
    >
      <Button variant="outline" size="sm" onClick={onAddCustom}>
        Add custom MCP
      </Button>
    </InlineEmpty>
  );
}

/** `5 connected` with three logos. It opens the connected list. */
function useConnectedButton(connections: AppConnection[], servers: McpServerInfo[] | undefined, onOpen: () => void) {
  // The User never finished the first sign-in of an App without this date.
  const signedIn = connections.filter((c) => c.connectedAt !== null || c.status === "connected");
  // Google Drive, Docs and Sheets have the same logo.
  const logos = [...new Set(signedIn.map((c) => appLogo(c.toolkit)))]
    .filter((logo) => logo !== null)
    .slice(0, 3)
    .join(" ");
  const media = useMemo(
    () =>
      logos ? (
        <Box className="mr-1 flex flex-row items-center gap-1.5">
          {logos.split(" ").map((logo) => (
            <AppLogo key={logo} app={logo as NonNullable<ReturnType<typeof appLogo>>} />
          ))}
        </Box>
      ) : null,
    [logos],
  );
  const count = signedIn.length + (servers?.length ?? 0);
  // Without the MCP servers the number is not known.
  const label = !servers
    ? "Connected Apps"
    : count > 0
      ? `${count} connected`
      : `${connections.length} ${connections.length === 1 ? "needs" : "need"} sign-in`;
  useHeaderAction(connections.length > 0 || count > 0 ? { label, media, onAction: onOpen } : null);
}

interface AppsPageProps {
  q: string;
  onQueryChange: (q: string) => void;
  onAddCustom: () => void;
}

/** The App catalog. It comes from the catalog file, so it opens without a Composio key. */
export function AppsPage({
  q,
  onQueryChange,
  onAddCustom,
  onOpenConnected,
}: AppsPageProps & { onOpenConnected: () => void }) {
  const apps = useApps();
  const mcp = useMcpServers();
  const [category, setCategory] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const flow = useConnectFlow(apps.data?.configured ?? false);
  const catalog = apps.data?.catalog ?? [];
  const connections = new Map(apps.data?.connections.map((c) => [c.toolkit, c]));
  useConnectedButton(apps.data?.connections ?? [], mcp.data, onOpenConnected);
  if (apps.isError) return <NotLoaded onRetry={() => apps.refetch()} />;

  const card = (app: AppCatalogItem) => {
    const connection = connections.get(app.toolkit);
    return (
      <CatalogCard
        key={app.toolkit}
        data-testid={`app-${app.toolkit}`}
        media={<Logo app={appLogo(app.toolkit)} name={app.name} />}
        title={app.name}
        description={app.description}
        action={
          connection?.status === "connected" ? (
            <Box role="img" aria-label="Connected">
              <Icon as={Check} className="text-muted-foreground" />
            </Box>
          ) : (
            <ConnectButton
              label={connection ? "Sign in" : "Connect"}
              name={app.name}
              toolkit={app.toolkit}
              flow={flow}
            />
          )
        }
      />
    );
  };

  const searching = q.trim() !== "";
  let body;
  if (searching || category) {
    const found = catalog.filter((a) =>
      searching ? includes(`${a.name} ${a.toolkit} ${a.description}`, q) : a.category === category,
    );
    const title = searching ? "Results" : CATALOG_CATEGORIES.find((c) => c.id === category)?.label;
    body = found.length ? (
      <CatalogSection title={title ?? ""}>{found.map(card)}</CatalogSection>
    ) : (
      <NoResults onAddCustom={onAddCustom} />
    );
  } else {
    const start = START_APPS.flatMap((toolkit) => catalog.find((a) => a.toolkit === toolkit) ?? []);
    const ranked = catalog.some((a) => typeof a.usageRank === "number");
    const others = catalog
      .filter((a) => !START_APPS.includes(a.toolkit))
      .sort((a, b) => (a.usageRank ?? catalog.length) - (b.usageRank ?? catalog.length));
    body = (
      <>
        {start.length ? <CatalogSection title="Start here">{start.map(card)}</CatalogSection> : null}
        {others.length ? (
          // Without the usage order of Composio, the list must not say that it is one.
          <CatalogSection title={ranked ? "Most used" : "More Apps"}>
            {(all ? others : others.slice(0, FIRST_APPS)).map(card)}
          </CatalogSection>
        ) : null}
        {!all && others.length > FIRST_APPS ? (
          <Button variant="ghost" size="sm" className="self-center" onClick={() => setAll(true)}>
            {`Show all ${catalog.length} Apps`}
          </Button>
        ) : null}
        {apps.data?.configured === false ? (
          <ListCard>
            <ListRow
              media={<Icon as={KeyRound} />}
              title="Add your Composio key"
              description={`Opens Gmail, Slack and ${Math.max(catalog.length - 2, 0)} more Apps`}
              actions={
                <Button variant="outline" size="sm" onClick={flow.addKey}>
                  Add key
                </Button>
              }
            />
          </ListCard>
        ) : null}
        <AgentsSection />
      </>
    );
  }

  return (
    <>
      <Catalog
        search={q}
        onSearchChange={onQueryChange}
        searchLabel={apps.data ? `Search ${catalog.length} Apps` : "Search Apps"}
        names={
          apps.data
            ? catalog.slice(0, MOVING_NAMES).map((a) => {
                const logo = appLogo(a.toolkit);
                return { label: a.name, media: logo ? <AppLogo app={logo} /> : null };
              })
            : LOADING_NAMES
        }
        categories={CATALOG_CATEGORIES}
        category={category}
        onCategoryChange={setCategory}
        add={{ label: "Add custom MCP", onAction: onAddCustom }}
        loading={apps.isPending}
      >
        {flow.error ? <Text className="text-sm text-destructive">{flow.error}</Text> : null}
        {body}
      </Catalog>
      {flow.dialog}
    </>
  );
}
const CUSTOM = { id: "custom", label: "Custom" };

/** One row of the connected list: an App or a custom MCP server. */
interface ConnectedRow {
  id: string;
  name: string;
  category: string | null;
  needsUser: boolean;
  /** It worked before and needs a new sign-in. It is the first one. */
  expired: boolean;
  card: React.ReactNode;
}

function serverLine(server: McpServerInfo): { text: string; needsUser: boolean } {
  if (server.status === "needs-sign-in") return { text: "Sign in again", needsUser: true };
  if (server.status === "error") return { text: "Not working", needsUser: true };
  const review = server.tools.filter((t) => t.actionClass === null).length;
  if (review > 0) return { text: `${review} ${review === 1 ? "tool" : "tools"} to review`, needsUser: true };
  return { text: `Custom, ${server.tools.length} ${server.tools.length === 1 ? "tool" : "tools"}`, needsUser: false };
}

/** Every App and custom MCP server that the User has. One that needs the User is first. */
export function ConnectedAppsPage({
  q,
  onQueryChange,
  onAddCustom,
  onOpenMcp,
  onBrowse,
}: AppsPageProps & { onOpenMcp: (id: string) => void; onBrowse: () => void }) {
  const apps = useApps();
  const mcp = useMcpServers();
  const disconnect = useDisconnectApp();
  const flow = useConnectFlow(apps.data?.configured ?? false);
  const [category, setCategory] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<AppConnection | null>(null);
  useFinishSignIn(apps.data?.connections ?? [], flow.waiting !== null);
  if (apps.isError) return <NotLoaded onRetry={() => apps.refetch()} />;

  const categoryOf = new Map(apps.data?.catalog.map((a) => [a.toolkit, a.category]));
  const appCard = (c: AppConnection) => {
    const connected = c.status === "connected";
    const problem = c.status === "error" ? "Not working" : c.connectedAt ? "Sign in again" : "Sign-in not finished";
    return (
      <CatalogCard
        key={c.toolkit}
        data-testid={`app-${c.toolkit}`}
        media={<Logo app={appLogo(c.toolkit)} name={c.name} />}
        title={c.name}
        description={connected ? (c.accountLabel ?? "1 account") : problem}
        tone={connected ? "muted" : "destructive"}
        action={
          <>
            {connected ? null : <ConnectButton label="Sign in" name={c.name} toolkit={c.toolkit} flow={flow} />}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`${c.name} options`}>
                    <Icon as={ChevronRight} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                {connected ? (
                  <DropdownMenuItem onSelect={() => flow.connect(c.toolkit)}>Add another account</DropdownMenuItem>
                ) : null}
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(c)}>
                  Disconnect
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
    );
  };
  const rows: ConnectedRow[] = [
    ...(apps.data?.connections ?? []).map((c) => ({
      id: c.toolkit,
      name: c.name,
      category: categoryOf.get(c.toolkit) ?? null,
      needsUser: c.status !== "connected",
      expired: c.status === "needs-sign-in" && c.connectedAt !== null,
      card: appCard(c),
    })),
    ...(mcp.data ?? []).map((server) => {
      const line = serverLine(server);
      return {
        id: `mcp-${server.id}`,
        name: server.name,
        category: CUSTOM.id,
        needsUser: line.needsUser,
        expired: server.status === "needs-sign-in",
        card: (
          <CatalogCard
            key={server.id}
            media={<Icon as={Globe} />}
            title={server.name}
            description={line.text}
            tone={line.needsUser ? "destructive" : "muted"}
            onSelect={() => onOpenMcp(server.id)}
          />
        ),
      };
    }),
  ];
  const loading = apps.isPending || mcp.isPending;
  if (!loading && !mcp.isError && rows.length === 0)
    return (
      <InlineEmpty
        tile
        icon={<Icon as={Blocks} className="size-6" />}
        title="No connected Apps"
        description="Connect one from the catalog."
      >
        <Button variant="outline" size="sm" onClick={onBrowse}>
          Browse Apps
        </Button>
      </InlineEmpty>
    );

  const searching = q.trim() !== "";
  const categories = [...APP_CATEGORIES, CUSTOM].filter((c) => rows.some((row) => row.category === c.id));
  // The User can disconnect the last App of the open category.
  const open = categories.some((c) => c.id === category) ? category : null;
  const shown = rows.filter((row) => (searching ? includes(row.name, q) : !open || row.category === open));
  const needsUser = shown.filter((row) => row.needsUser).sort((a, b) => Number(b.expired) - Number(a.expired));
  const working = shown.filter((row) => !row.needsUser);
  return (
    <>
      <Catalog
        search={q}
        onSearchChange={onQueryChange}
        searchLabel="Search connected Apps"
        categories={categories}
        category={open}
        onCategoryChange={setCategory}
        add={{ label: "Add custom MCP", onAction: onAddCustom }}
        loading={loading}
      >
        {flow.error ? <Text className="text-sm text-destructive">{flow.error}</Text> : null}
        {needsUser.length ? <CatalogSection title="Needs you">{needsUser.map((r) => r.card)}</CatalogSection> : null}
        {working.length ? <CatalogSection title="Connected">{working.map((r) => r.card)}</CatalogSection> : null}
        {searching && shown.length === 0 ? <NoResults onAddCustom={onAddCustom} /> : null}
        {mcp.isError ? (
          <InlineEmpty title="Custom MCP servers did not load">
            <RetryButton onRetry={() => mcp.refetch()} />
          </InlineEmpty>
        ) : null}
      </Catalog>
      {flow.dialog}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title={`Disconnect ${confirm?.name ?? ""}?`}
        description="Bots can't use this app until you connect it again."
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={disconnect.isPending}
        error={disconnect.error ? errorMessage(disconnect.error) : null}
        onConfirm={() => confirm && disconnect.mutate(confirm.toolkit, { onSuccess: () => setConfirm(null) })}
      />
    </>
  );
}
