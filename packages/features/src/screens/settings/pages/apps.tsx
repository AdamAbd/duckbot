import { KeyDialog } from "../key-guide";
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
import { COMPOSIO_KEY_NAME, type AppCatalogItem, type AppConnection } from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  ListSection,
  Text,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus, Server } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentsSection } from "../../control-plane/agents-section";
import { APP_CATEGORIES, appCategory, appLogo, type AppCategory } from "../catalog";
import { ConfirmDialog, ErrorState, Legend, LoadingRows, Logo, SearchField, SecretInput, errorMessage } from "../parts";

/** Composio's API host: the Composio key is only ever sent there. */
const COMPOSIO_BINDING = { host: "backend.composio.dev", header: "x-api-key", scheme: "" };
const POLL_MS = 3_000;
const LINK_TTL_MS = 10 * 60_000;

interface Tile {
  toolkit: string;
  name: string;
  description: string;
  connection: AppConnection | undefined;
}

function connectionLine(c: AppConnection): { text: string; tone?: "destructive" } {
  if (c.status === "needs-sign-in") return { text: "Sign-in expired", tone: "destructive" };
  if (c.status === "error") return { text: "Not working", tone: "destructive" };
  return { text: c.accountLabel ? `Connected · ${c.accountLabel}` : "Connected" };
}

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

function ComposioKey() {
  const [open, setOpen] = useState(false);
  const save = useSaveSecret();
  const qc = useQueryClient();
  return (
    <ListSection legend="Composio key">
      <Box className="flex flex-col gap-3 p-4">
        <Text className="text-sm text-muted-foreground">
          Apps connect through your own Composio key. It goes straight to the Vault.
        </Text>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Connect Composio
        </Button>
        {open ? (
          <KeyDialog service="composio" onClose={() => setOpen(false)} locked={save.isPending}>
            <SecretInput
              autoFocus
              label="Composio key"
              onCancel={() => setOpen(false)}
              pending={save.isPending}
              error={save.error ? errorMessage(save.error) : null}
              onSubmit={(value) =>
                save.mutate(
                  { name: COMPOSIO_KEY_NAME, kind: "composio-key", vendor: null, binding: COMPOSIO_BINDING, value },
                  {
                    onSuccess: () => {
                      setOpen(false);
                      void qc.invalidateQueries({ queryKey: queryKeys.apps });
                    },
                  },
                )
              }
            />
          </KeyDialog>
        ) : null}
      </Box>
    </ListSection>
  );
}

function AppTile({
  tile,
  waiting,
  connecting,
  busy,
  onConnect,
  onDisconnect,
}: {
  tile: Tile;
  waiting: boolean;
  connecting: boolean;
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const c = tile.connection;
  const line = c ? connectionLine(c) : { text: tile.description };
  let action;
  if (waiting) {
    action = (
      <Button variant="outline" size="sm" loading loadingLabel="Waiting…">
        Connect
      </Button>
    );
  } else if (c && c.status !== "connected") {
    action = (
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        loading={connecting}
        loadingLabel="Connecting…"
        aria-label={`Reconnect ${tile.name}`}
        onClick={onConnect}
      >
        Reconnect
      </Button>
    );
  } else if (c) {
    action = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${tile.name} options`}>
            <Icon as={ChevronRight} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onConnect}>Add another account</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={onDisconnect}>
            Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else {
    action = (
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        loading={connecting}
        loadingLabel="Connecting…"
        aria-label={`Connect ${tile.name}`}
        onClick={onConnect}
      >
        <Icon as={Plus} />
        Connect
      </Button>
    );
  }
  return (
    <Item size="sm" className="px-0 py-1.5" data-testid={`app-${tile.toolkit}`}>
      <ItemMedia className="size-9 rounded-full border border-border">
        <Logo app={appLogo(tile.toolkit)} name={tile.name} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>{tile.name}</ItemTitle>
        <ItemDescription className={line.tone === "destructive" ? "truncate text-destructive" : "truncate"}>
          {line.text}
        </ItemDescription>
      </ItemContent>
      <ItemActions>{action}</ItemActions>
    </Item>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <Box className="grid grid-cols-2 gap-x-4">{children}</Box>;
}

export function AppsPage({
  q,
  onQueryChange,
  onAddCustom,
  onOpenMcp,
}: {
  q: string;
  onQueryChange: (q: string) => void;
  onAddCustom: () => void;
  onOpenMcp: (id: string) => void;
}) {
  const apps = useApps();
  const mcp = useMcpServers();
  const disconnect = useDisconnectApp();
  const connector = useAppConnect();
  const [category, setCategory] = useState<AppCategory | null>(null);
  const [confirm, setConfirm] = useState<Tile | null>(null);

  if (apps.isPending) return <LoadingRows rows={5} />;
  if (apps.isError) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;

  const byToolkit = new Map(apps.data.connections.map((c) => [c.toolkit, c]));
  const toTile = (item: AppCatalogItem): Tile => ({
    toolkit: item.toolkit,
    name: item.name,
    description: item.description,
    connection: byToolkit.get(item.toolkit),
  });
  const query = q.trim().toLowerCase();
  const catalog = apps.data.catalog
    .map(toTile)
    .filter((t) => !query || `${t.name} ${t.toolkit} ${t.description}`.toLowerCase().includes(query))
    .filter((t) => !category || appCategory(t.toolkit) === category);
  const connected = apps.data.connections.map((c) => ({
    toolkit: c.toolkit,
    name: c.name,
    description: "",
    connection: c,
  }));

  const tile = (t: Tile) => (
    <AppTile
      key={t.toolkit}
      tile={t}
      waiting={connector.waiting === t.toolkit}
      connecting={connector.connecting === t.toolkit}
      busy={connector.connecting !== null}
      onConnect={() => void connector.start(t.toolkit)}
      onDisconnect={() => setConfirm(t)}
    />
  );
  const groups = [...APP_CATEGORIES, "More" as const]
    .map((cat) => ({ cat, tiles: catalog.filter((t) => appCategory(t.toolkit) === cat) }))
    .filter((g) => g.tiles.length > 0);

  return (
    <Box className="flex flex-col gap-4">
      {apps.data.configured ? null : <ComposioKey />}
      <Box className="flex flex-row items-center gap-2">
        <SearchField
          value={q}
          onChange={onQueryChange}
          placeholder="Search apps"
          count={query ? `${catalog.length} ${catalog.length === 1 ? "result" : "results"}` : undefined}
        />
        <Button variant="outline" size="sm" onClick={onAddCustom}>
          <Icon as={Plus} />
          Add custom
        </Button>
      </Box>
      <Box className="flex flex-row flex-wrap gap-2" role="group" aria-label="Categories">
        {APP_CATEGORIES.map((cat) => (
          <Button
            key={cat}
            variant={category === cat ? "default" : "secondary"}
            size="sm"
            aria-pressed={category === cat}
            onClick={() => setCategory(category === cat ? null : cat)}
          >
            {cat}
          </Button>
        ))}
      </Box>
      {connector.error ? <Text className="text-sm text-destructive">{connector.error}</Text> : null}
      {query || category ? (
        catalog.length > 0 ? (
          <Grid>{catalog.map(tile)}</Grid>
        ) : (
          <Text className="text-sm text-muted-foreground">
            No apps match. Try another name or add a custom MCP server.
          </Text>
        )
      ) : (
        <>
          {connected.length > 0 ? (
            <Box className="flex flex-col gap-2">
              <Legend count={connected.length}>Connected</Legend>
              <Grid>{connected.map(tile)}</Grid>
            </Box>
          ) : null}
          {groups.map((g) => (
            <Box key={g.cat} className="flex flex-col gap-2">
              <Legend count={g.tiles.length}>{g.cat}</Legend>
              <Grid>{g.tiles.map(tile)}</Grid>
            </Box>
          ))}
        </>
      )}
      {mcp.data && mcp.data.length > 0 ? (
        <ListSection
          legend="Custom"
          items={mcp.data.map((s) => {
            const unconfirmed = s.tools.filter((t) => t.actionClass === null).length;
            return {
              id: s.id,
              media: <Icon as={Server} className="size-4" />,
              title: s.name,
              description:
                s.status === "needs-sign-in" ? (
                  <Text as="span" className="text-destructive">
                    Sign-in needed
                  </Text>
                ) : unconfirmed > 0 ? (
                  `${unconfirmed} tools to review`
                ) : (
                  `${s.tools.length} tools`
                ),
              actions: <Icon as={ChevronRight} className="size-4" />,
              onSelect: () => onOpenMcp(s.id),
            };
          })}
        />
      ) : null}
      <AgentsSection />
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
    </Box>
  );
}
