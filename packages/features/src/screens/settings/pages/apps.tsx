import { useApps, useMcpServers } from "@duckbot/data";
import {
  START_APPS,
  allAppAccounts,
  appAccountLabel,
  appAccounts,
  appSource,
  appsOfUser,
  type AppAccount,
  type AppCatalogItem,
  type AppConnection,
  type McpServerInfo,
} from "@duckbot/domain";
import {
  AppLogo,
  PLATFORM,
  Box,
  Button,
  Catalog,
  CatalogCard,
  CatalogSection,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  Text,
} from "@duckbot/ui";
import { Blocks, Check, Globe, KeyRound, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { APP_CATEGORIES, CATALOG_CATEGORIES, appLogo, mcpServerProblem } from "../catalog";
import { useHeaderAction } from "../header";
import { Logo, RetryButton, failedToLoad } from "../parts";
import { ConnectButton, NotLoaded, useConnectFlow, useSyncConnections, connectionProblem } from "./app-connect";
import { toolCount } from "./app-parts";

/** Names that move at the top, and Apps in the list before `Show all`. */
const MOVING_NAMES = 24;
const FIRST_APPS = 20;

/** While the list loads, only gray shapes show. */
const LOADING_NAMES = [{ label: "Apps" }];

const includes = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase());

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
  const logos = [
    ...new Set([...signedIn.map((c) => c.toolkit), ...(servers ?? []).map((s) => s.app ?? "")].map(appLogo)),
  ]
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
  onOpenApp: (toolkit: string) => void;
}

/** The App catalog. It comes from the catalog file, so it opens without a Composio key. */
export function AppsPage({
  q,
  onQueryChange,
  onAddCustom,
  onOpenApp,
  onOpenConnected,
}: AppsPageProps & { onOpenConnected: () => void }) {
  const apps = useApps();
  const mcp = useMcpServers();
  const [category, setCategory] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const flow = useConnectFlow(apps.data);
  const catalog = apps.data?.catalog ?? [];
  const connections = new Map(apps.data?.connections.map((c) => [c.toolkit, c]));
  useConnectedButton(apps.data?.connections ?? [], mcp.data, onOpenConnected);
  if (failedToLoad(apps)) {
    const error = <NotLoaded onRetry={() => apps.refetch()} />;
    if ((PLATFORM as string) === "native") return error;
    return (
      <Catalog
        search={q}
        onSearchChange={onQueryChange}
        searchLabel="Search Apps"
        add={{ label: "Add custom MCP", onAction: onAddCustom }}
      >
        {error}
      </Catalog>
    );
  }

  // An App can have both: Composio, and the MCP server of its vendor.
  const statusOf = (toolkit: string) => {
    const servers = (mcp.data ?? []).filter((s) => s.app === toolkit).map((s) => s.status);
    const all = [connections.get(toolkit)?.status, ...servers].filter((s) => s !== undefined);
    return all.includes("connected") ? "connected" : all[0];
  };
  const composioApps = catalog.filter((a) => a.connection !== "mcp").length;

  const card = (app: AppCatalogItem) => {
    const status = statusOf(app.toolkit);
    return (
      <CatalogCard
        key={app.toolkit}
        data-testid={`app-${app.toolkit}`}
        media={<Logo app={appLogo(app.toolkit)} name={app.name} />}
        title={app.name}
        description={app.description}
        onSelect={() => onOpenApp(app.toolkit)}
        action={
          status === "connected" ? (
            <Box role="img" aria-label="Connected">
              <Icon as={Check} className="text-muted-foreground" />
            </Box>
          ) : (
            // The page shows what the App can do before the User connects it.
            <Button
              variant="outline"
              size="sm"
              aria-label={status ? `Sign in to ${app.name}` : `Connect ${app.name}`}
              onClick={() => onOpenApp(app.toolkit)}
            >
              {status ? "Sign in" : "Connect"}
            </Button>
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
              description={`Opens Gmail, Slack and ${Math.max(composioApps - 2, 0)} more Apps`}
              actions={
                <Button variant="outline" size="sm" onClick={flow.addKey}>
                  Add key
                </Button>
              }
            />
          </ListCard>
        ) : null}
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

/** One row of the connected list: an App with all its accounts, or a custom MCP server. */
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
  const source = server.app ? `${appSource(server.name, "mcp")} · ` : "";
  const problem = mcpServerProblem(server);
  // A limit ends without the User.
  if (problem) return { text: source + problem, needsUser: server.status !== "connected" };
  const review = server.tools.filter((t) => t.actionClass === null).length;
  if (review > 0) return { text: `${source}${toolCount(review)} to review`, needsUser: true };
  return { text: `${source || "Custom, "}${toolCount(server.tools.length)}`, needsUser: false };
}

/** Every App and custom MCP server that the User has. One that needs the User is first. */
export function ConnectedAppsPage({
  q,
  onQueryChange,
  onAddCustom,
  onOpenApp,
  onOpenMcp,
  onBrowse,
}: AppsPageProps & { onOpenMcp: (id: string) => void; onBrowse: () => void }) {
  const apps = useApps();
  const mcp = useMcpServers();
  const flow = useConnectFlow(apps.data);
  const [category, setCategory] = useState<string | null>(null);
  useSyncConnections(apps.data, flow.waiting !== null);
  if (failedToLoad(apps)) return <NotLoaded onRetry={() => apps.refetch()} />;

  const categoryOf = new Map(apps.data?.catalog.map((a) => [a.toolkit, a.category]));
  const isMcpApp = new Set(apps.data?.catalog.filter((a) => a.connection === "mcp").map((a) => a.toolkit));
  const servers = mcp.data ?? [];
  const appsNow = appsOfUser(apps.data?.connections ?? [], servers);
  const serverOf = (account: AppAccount) => servers.find((s) => s.id === account.server);
  /** The MCP server of an App with no other account. */
  const onlyServer = (c: AppConnection) => {
    const [account, ...others] = allAppAccounts(c);
    return account && others.length === 0 ? serverOf(account) : undefined;
  };
  /** Why an account needs the User, or null. */
  const problemOf = (account: AppAccount) => {
    const server = serverOf(account);
    if (!server) return account.status === "connected" ? null : connectionProblem(account);
    const line = serverLine({ ...server, app: null });
    return line.needsUser ? line.text : null;
  };
  const appCard = (c: AppConnection) => {
    const connected = c.status === "connected";
    const accounts = appAccounts(c);
    const several = accounts.length > 1;
    const source = isMcpApp.has(c.toolkit) && !several ? "Composio · " : "";
    // A sign-in comes before a review.
    const waiting = several
      ? (accounts.find((a) => a.status !== "connected") ?? accounts.find((a) => problemOf(a) !== null))
      : undefined;
    let line = connected ? (c.accountLabel ?? "1 account") : connectionProblem(c);
    if (several) line = `${accounts.length} accounts`;
    if (waiting) line = `${appAccountLabel(waiting, c.name)} · ${problemOf(waiting)}`;
    const works = waiting ? waiting.status === "connected" : connected;
    const isFine = works && !waiting;
    return (
      <CatalogCard
        key={c.toolkit}
        data-testid={`app-${c.toolkit}`}
        media={<Logo app={appLogo(c.toolkit)} name={c.name} />}
        title={c.name}
        description={source + line}
        tone={isFine ? "muted" : "destructive"}
        onSelect={() => onOpenApp(c.toolkit)}
        action={
          works ? undefined : several ? (
            // The page says which account needs the sign-in.
            <Button
              variant="outline"
              size="sm"
              aria-label={`Sign in to ${c.name}`}
              onClick={() => onOpenApp(c.toolkit)}
            >
              Sign in
            </Button>
          ) : (
            <ConnectButton
              label="Sign in"
              name={isMcpApp.has(c.toolkit) ? `${c.name} through Composio` : c.name}
              toolkit={c.toolkit}
              flow={flow}
              {...(accounts[0]?.id ? { input: { account: accounts[0].id } } : {})}
            />
          )
        }
      />
    );
  };
  const rows: ConnectedRow[] = [
    ...appsNow
      .filter((c) => !onlyServer(c))
      .map((c) => ({
        id: c.toolkit,
        name: c.name,
        category: categoryOf.get(c.toolkit) ?? null,
        needsUser: c.status !== "connected" || appAccounts(c).some((a) => problemOf(a) !== null),
        expired: appAccounts(c).some((a) => a.status === "needs-sign-in"),
        card: appCard(c),
      })),
    ...[...appsNow.flatMap((c) => onlyServer(c) ?? []), ...servers.filter((s) => !s.app)].map((server) => {
      const line = serverLine(server);
      const { app } = server;
      const openServer = () => (app ? onOpenApp(app) : onOpenMcp(server.id));
      return {
        id: `mcp-${server.id}`,
        name: server.name,
        category: app ? (categoryOf.get(app) ?? null) : CUSTOM.id,
        needsUser: line.needsUser,
        expired: server.status === "needs-sign-in",
        card: (
          <CatalogCard
            key={server.id}
            {...(app ? { "data-testid": `app-${app}` } : {})}
            media={app ? <Logo app={appLogo(app)} name={server.name} /> : <Icon as={Globe} />}
            title={server.name}
            description={line.text}
            tone={line.needsUser ? "destructive" : "muted"}
            onSelect={openServer}
            action={
              server.signedIn && server.status === "needs-sign-in" ? (
                <Button variant="outline" size="sm" aria-label={`Sign in to ${server.name}`} onClick={openServer}>
                  Sign in
                </Button>
              ) : undefined
            }
          />
        ),
      };
    }),
  ];
  const mcpFailed = failedToLoad(mcp);
  const loading = apps.isPending || (mcp.isPending && !mcpFailed);
  if (!loading && !mcpFailed && rows.length === 0)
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
        searchLabel={(PLATFORM as string) === "native" ? "Search connected apps" : "Search connected Apps"}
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
        {mcpFailed ? (
          <InlineEmpty title="MCP servers did not load">
            <RetryButton onRetry={() => mcp.refetch()} />
          </InlineEmpty>
        ) : null}
      </Catalog>
      {flow.dialog}
    </>
  );
}
