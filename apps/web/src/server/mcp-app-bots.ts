import type { McpServerInfo } from "@duckbot/domain";
import { forEachBot } from "#/server/bots";

export const hasConfirmedTool = (server: McpServerInfo) => server.tools.some((t) => t.actionClass !== null);

/**
 * The first confirmation of a catalog App gives it to the Bots. An App that is off for a Bot stays off, so
 * this runs before the confirmation.
 */
export async function keepAppOff(userId: string, { id, app }: McpServerInfo): Promise<void> {
  if (app) await forEachBot(userId, (stub) => stub.keepAppOff(app, id));
}

/** Before `Disconnect`. Without a confirmed tool, no Bot had this server, so the choice for the last one still counts. */
export async function keepNextServerOff(userId: string, server: McpServerInfo): Promise<void> {
  const { id, app } = server;
  if (app && hasConfirmedTool(server)) await forEachBot(userId, (stub) => stub.keepNextServerOff(app, id));
}
