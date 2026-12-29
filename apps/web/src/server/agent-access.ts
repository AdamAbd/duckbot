import { and, eq, exists, gt, isNull, type SQL, sql } from "drizzle-orm";
import { db, schema } from "./db";

/**
 * Access of a Coding Agent to the MCP Control Plane (M7). The consent row is the only source of truth: without it, the
 * agent gets no new token, and `/mcp` refuses the tokens that it has.
 */

const { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, user, verification } = schema;

const consentOf = (userId: string, clientId: string) =>
  and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId));

/**
 * The client, only while the User's consent for it exists. `issuedAt` is the time of the access token in seconds: a
 * token from before the consent belongs to access that the User removed. Never in a stopped account (`Delete account`).
 */
export async function consentedClient(
  userId: string,
  clientId: string,
  issuedAt: number,
): Promise<{ name: string | null } | null> {
  const [row] = await db
    .select({ name: oauthClient.name, disabled: oauthClient.disabled, createdAt: oauthConsent.createdAt })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .innerJoin(user, and(eq(user.id, oauthConsent.userId), isNull(user.deletionStartedAt)))
    .where(consentOf(userId, clientId))
    .all();
  if (!row || row.disabled) return null;
  if (issuedAt * 1000 < (row.createdAt?.getTime() ?? 0)) return null;
  return { name: row.name };
}

/**
 * The statements that end the access, for one transaction: the authorization codes that no agent used yet, the tokens,
 * and the consent. They run only if `when` is true. Without `clientId`, they end the access of each agent of the User.
 * The consent goes last, because `when` can look for it.
 */
export function endAgentAccess(userId: string, when: SQL, clientId?: string) {
  // Better Auth keeps a code as JSON in `verification`. Other rows there can have a value that is not JSON.
  const codeField = (path: string) =>
    sql`CASE WHEN json_valid(${verification.value}) THEN json_extract(${verification.value}, ${path}) END`;
  const rowsIn = (table: typeof oauthAccessToken | typeof oauthRefreshToken | typeof oauthConsent) =>
    and(eq(table.userId, userId), clientId === undefined ? undefined : eq(table.clientId, clientId), when);
  return [
    db
      .delete(verification)
      .where(
        and(
          gt(verification.expiresAt, new Date()),
          eq(codeField("$.type"), "authorization_code"),
          eq(codeField("$.userId"), userId),
          clientId === undefined ? undefined : eq(codeField("$.query.client_id"), clientId),
          when,
        ),
      ),
    db.delete(oauthAccessToken).where(rowsIn(oauthAccessToken)),
    db.delete(oauthRefreshToken).where(rowsIn(oauthRefreshToken)),
    db.delete(oauthConsent).where(rowsIn(oauthConsent)).returning({ id: oauthConsent.id }),
  ] as const;
}

/** Ends the access of one agent. False: no such agent. */
export async function removeAgentAccess(userId: string, clientId: string): Promise<boolean> {
  const own = exists(db.select({ id: oauthConsent.id }).from(oauthConsent).where(consentOf(userId, clientId)));
  const [, , , consent] = await db.batch(endAgentAccess(userId, own, clientId));
  return consent.length > 0;
}

/**
 * Better Auth saves the consent before it examines the client and the address, so an `Allow` that fails would leave
 * access that no agent got. Call this before `Allow`, and call the result when `Allow` fails.
 */
export async function rememberConsent(userId: string, clientId: string): Promise<() => Promise<void>> {
  const [before] = await db.select().from(oauthConsent).where(consentOf(userId, clientId)).all();
  return async () => {
    const restored = before
      ? await db
          .update(oauthConsent)
          .set(before)
          .where(eq(oauthConsent.id, before.id))
          .returning({ id: oauthConsent.id })
      : [];
    // Also when a password reset deleted the consent from before: a newer one must not stay.
    if (restored.length === 0) await removeAgentAccess(userId, clientId);
  };
}

/**
 * Better Auth does not examine the consent when it makes a token. This gives the OAuth error for a new access token
 * that the agent must not get, or null:
 * - `invalid_target`: the token is not for `/mcp`, so it is not a JWT. It opens nothing here, and nobody could see who
 *   has it.
 * - `invalid_grant`: the User removed the agent at the same time. The refresh tokens of the agent are deleted.
 */
export async function newTokenProblem(accessToken: string): Promise<"invalid_target" | "invalid_grant" | null> {
  const { sub, azp, iat } = tokenClaims(accessToken);
  if (typeof sub !== "string" || typeof azp !== "string" || typeof iat !== "number") return "invalid_target";
  if (await consentedClient(sub, azp, iat)) return null;
  await db
    .delete(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.userId, sub), eq(oauthRefreshToken.clientId, azp)))
    .run();
  return "invalid_grant";
}

/** Claims of a JWT that this server signed a moment ago. An opaque token has none. */
function tokenClaims(token: string): Record<string, unknown> {
  try {
    const payload = token.split(".")[1] ?? "";
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
  } catch {
    return {};
  }
}
