import { allAppAccounts, appAccounts, isSamePause, type AccountPause } from "@duckbot/domain";
import { forEachBot, hubStub } from "#/server/bots";

/** The Routines and Triggers of all Bots that pause when this account goes. Null: the account is not there. */
export async function accountPauses(userId: string, toolkit: string, id: string): Promise<AccountPause[] | null> {
  const app = (await (await hubStub(userId)).listApps()).find((a) => a.toolkit === toolkit);
  if (!app || !allAppAccounts(app).some((a) => a.id === id)) return null;
  return (await forEachBot(userId, (stub) => stub.pausesWithoutAccount(toolkit, id))).flat();
}

/**
 * Disconnects one App Account (#235). `shown`: what the User saw in the dialog. False: something else needs the account
 * now, and nothing changed.
 *
 * Composio deletes the account first, so nothing can use it when the Routines pause. Its record goes last: until then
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
  await forEachBot(userId, (stub) => stub.pauseWithoutAccount(toolkit, id, shown));
  const app = (await hub.listApps()).find((a) => a.toolkit === toolkit);
  // As with `Disconnect` of the App: a Bot that has the App off keeps it off after the next sign-in.
  if (app && appAccounts(app).every((a) => a.id === id))
    await forEachBot(userId, (stub) => stub.keepComposioAppOff(app));
  await hub.removeAppAccount(toolkit, id);
  return true;
}
