import type { McpServerInfo } from "@duckbot/domain";
import { forEachBot } from "#/server/bots";

export const hasConfirmedTool = (server: McpServerInfo) => server.tools.some((t) => t.actionClass !== null);

/**
 * The first confirmation of a catalog App gives it to the Bots. An App that is off for a Bot stays off, so
 * this runs before the confirmation.
 */
export async function keepAppOff(userId: string, { id, app }: McpServerInfo): Promise<void> {
  if (!app) return;
  await forEachBot(userId, async (stub) => {
    const { disabledApps, disabledMcpServers } = await stub.getSettings();
    if (disabledApps.includes(app) && !disabledMcpServers.includes(id))
      await stub.updateSettings({ disabledMcpServers: [...disabledMcpServers, id] });
  });
}
