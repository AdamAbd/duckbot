import { AsyncLocalStorage } from "node:async_hooks";
import { addOAuthServerContext, getOAuthState } from "better-auth/api";
import type { SessionInfo } from "./auth";
import { confirmSession } from "./confirm-session";

/**
 * `Confirm it's you` with a linked method. It uses the link flow of Better Auth for a method that is linked already:
 * the signed state cookie binds the answer to this browser, and Better Auth examines the session again and finds the
 * User of the account at the provider. Duck Bot adds the mark in the state, refuses a new link, and confirms the session.
 */
const starting = new AsyncLocalStorage<string>();
const MARK = "confirmSessionId";

/** Runs the request to `/link-social` as a confirmation of this session. */
export const startConfirmation = <T>({ sessionId }: Pick<SessionInfo, "sessionId">, run: () => Promise<T>) =>
  starting.run(sessionId, run);

/** In the hook before `/link-social`. True: this is a confirmation. A client cannot set the mark. */
export async function markConfirmation(): Promise<boolean> {
  const sessionId = starting.getStore();
  if (!sessionId) return false;
  await addOAuthServerContext({ [MARK]: sessionId });
  return true;
}

async function confirmation(): Promise<{ userId: string; sessionId: string } | null> {
  const state = await getOAuthState();
  const sessionId = state?.serverContext?.[MARK];
  return state?.link && typeof sessionId === "string" ? { userId: state.link.userId, sessionId } : null;
}

/** Before Better Auth saves a new method. A confirmation must not link the other account that the User selected. */
export const isConfirmation = async () => (await confirmation()) !== null;

/** After Better Auth updated a linked account. It does this only for an account of the User of the session. */
export async function finishConfirmation(): Promise<void> {
  const session = await confirmation();
  if (session) await confirmSession(session);
}
