import { isAppOnForBot, isMcpServerOn, type AppConnection, type McpServerInfo } from "@duckbot/domain";
import { forEachBot } from "#/server/bots";

export const hasConfirmedTool = (server: McpServerInfo) => server.tools.some((t) => t.actionClass !== null);

/** In `disabledMcpServers`: the next MCP server of this App stays off for the Bot. No server has such an ID. */
const nextServerOf = (app: string) => `app:${app}`;

/**
 * The first confirmation of a catalog App gives it to the Bots. An App that is off for a Bot stays off, so
 * this runs before the confirmation.
 */
export async function keepAppOff(userId: string, { id, app }: McpServerInfo): Promise<void> {
  if (!app) return;
  const next = nextServerOf(app);
  await forEachBot(userId, async (stub) => {
    const { disabledApps, disabledMcpServers: off } = await stub.getSettings();
    if (!disabledApps.includes(app) && !off.includes(next)) return;
    if (off.includes(id) && !off.includes(next)) return;
    await stub.updateSettings({ disabledMcpServers: [...off.filter((s) => s !== id && s !== next), id] });
  });
}

/** A new connection has a new ID. So `Off` goes to the next server of this App, before `Disconnect` removes this one. */
export async function keepNextServerOff(userId: string, server: McpServerInfo): Promise<void> {
  // Without a confirmed tool, no Bot had this server, so the choice for the last one still counts.
  if (!server.app || !hasConfirmedTool(server)) return;
  const next = nextServerOf(server.app);
  await forEachBot(userId, async (stub) => {
    const settings = await stub.getSettings();
    const off = settings.disabledMcpServers;
    const isOn = isMcpServerOn(server.id, settings);
    if (isOn !== off.includes(next)) return;
    await stub.updateSettings({ disabledMcpServers: isOn ? off.filter((s) => s !== next) : [...off, next] });
  });
}

/**
 * `Disconnect` removes the accounts, and the first new account is on for the Bots. So the App itself goes off for a Bot
 * that had each account off.
 */
export async function keepComposioAppOff(userId: string, app: AppConnection): Promise<void> {
  await forEachBot(userId, async (stub) => {
    const settings = await stub.getSettings();
    const { disabledApps } = settings;
    if (disabledApps.includes(app.toolkit) || isAppOnForBot(app, settings)) return;
    await stub.updateSettings({ disabledApps: [...disabledApps, app.toolkit] });
  });
}
