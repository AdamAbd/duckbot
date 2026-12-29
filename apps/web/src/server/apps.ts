import type { AppsResponse } from "@duckbot/data";
import { hubStub } from "#/server/bots";

/** The answer of each route that reads or changes the Apps of the User. */
export async function appsResponse(userId: string): Promise<AppsResponse> {
  const hub = await hubStub(userId);
  const [configured, catalog, connections] = await Promise.all([
    hub.appsConfigured(),
    hub.appCatalog(),
    hub.listApps(),
  ]);
  return { configured, catalog, connections };
}
