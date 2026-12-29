import {
  allAppAccounts,
  appAccounts,
  appsOfUser,
  isSamePause,
  type AccountPause,
  type AppConnection,
} from "@duckbot/domain";
import { forEachBot, hubStub } from "#/server/bots";

/** The App with its accounts through Composio and MCP together. */
async function appOfUser(userId: string, toolkit: string): Promise<AppConnection | undefined> {
  const hub = await hubStub(userId);
  const [apps, servers] = await Promise.all([hub.listApps(), hub.listCustomMcpServers()]);
  return appsOfUser(apps, servers).find((a) => a.toolkit === toolkit);
}

/** Before the last account of an App goes: a Bot that has the App off keeps it off after the next connection. */
export async function keepNextAccountOff(userId: string, toolkit: string, id: string): Promise<void> {
  const app = await appOfUser(userId, toolkit);
  if (app && appAccounts(app).every((a) => a.id === id))
    await forEachBot(userId, (stub) => stub.keepNextAccountOff(app));
}

/** The Routines and Triggers of all Bots that pause when this account goes. Null: the account is not there. */
export async function accountPauses(userId: string, toolkit: string, id: string): Promise<AccountPause[] | null> {
  const app = await appOfUser(userId, toolkit);
  if (!app || !allAppAccounts(app).some((a) => a.id === id)) return null;
  return (await forEachBot(userId, (stub) => stub.pausesWithoutAccount(toolkit, id))).flat();
}

/**
 * Disconnects one App Account (#235). `shown`: what the User saw in the dialog. False: something else needs the account,
 * so the User must see the new list. It pauses nothing that the User did not see.
 *
 * Composio deletes the account first, or the tokens of the MCP server go first, so nothing can use it when the Routines pause. Its record goes last: until then
 * a second `Disconnect` finds the same Routines and continues after a stop in the middle.
 */
export async function disconnectAccount(
  userId: string,
  toolkit: string,
  id: string,
  shown: AccountPause[],
): Promise<boolean> {
  const needed = await accountPauses(userId, toolkit, id);
  if (!needed) return true;
  if (needed.some((item) => !shown.some((s) => isSamePause(s, item)))) return false;
  const hub = await hubStub(userId);
  await hub.endAppAccount(toolkit, id);
  await forEachBot(userId, (stub) => stub.pauseShown(toolkit, id, shown));
  // A Bot can add a Routine or resume a Trigger during the steps before.
  if ((await accountPauses(userId, toolkit, id))?.length) return false;
  await keepNextAccountOff(userId, toolkit, id);
  await hub.removeAppAccount(toolkit, id);
  return true;
}

/** Disconnects all Composio accounts of an App. Its Triggers pause, because a new connection has a new account. */
export async function disconnectApp(userId: string, toolkit: string): Promise<void> {
  const hub = await hubStub(userId);
  const app = await appOfUser(userId, toolkit);
  if (app && appAccounts(app).every((a) => !a.server)) await forEachBot(userId, (stub) => stub.keepNextAccountOff(app));
  await hub.disconnectApp(toolkit);
  await forEachBot(userId, (stub) => stub.pauseAppTriggers(toolkit));
}
