import { allAppAccounts, isAppAccount, type AppAccount, type AppConnection, type McpServerInfo } from "./tools";

/** An account through the MCP server of an App. A server from before #238 sends no `account`, so it has no ID. */
const accountOfServer = ({ id, account, status, createdAt, updatedAt }: McpServerInfo): AppAccount => ({
  id: account?.id ?? "",
  server: id,
  name: account?.name ?? null,
  identity: account?.identity ?? null,
  status,
  onForBots: account?.onForBots ?? true,
  connectedAt: account?.connectedAt ?? createdAt,
  updatedAt,
});

/**
 * Each App of the User one time, with its accounts through Composio and through MCP together (#238). Lists, switches and
 * `Disconnect` use it. A custom MCP server is not an App.
 */
export function appsOfUser(
  connections: ReadonlyArray<AppConnection>,
  servers: ReadonlyArray<McpServerInfo>,
): AppConnection[] {
  const apps = new Map(connections.map((c) => [c.toolkit, { ...c, accounts: allAppAccounts(c) }]));
  for (const server of [...servers].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    if (!server.app) continue;
    const app = apps.get(server.app);
    const { name, updatedAt } = server;
    apps.set(server.app, {
      ...(app ?? { toolkit: server.app, name, updatedAt }),
      accounts: [...(app?.accounts ?? []), accountOfServer(server)],
    } as AppConnection);
  }
  return [...apps.values()].map((app) => {
    // The same first account as in `UserHub`.
    const accounts = app.accounts.filter(isAppAccount);
    const first = accounts.find((a) => a.onForBots) ?? accounts[0] ?? app.accounts[0]!;
    const { status, connectedAt, updatedAt } = first;
    return { ...app, status, connectedAt, updatedAt, accountLabel: first.name ?? first.identity };
  });
}
