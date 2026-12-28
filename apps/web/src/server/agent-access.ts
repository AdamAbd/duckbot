import { and, eq, exists, gt, sql } from "drizzle-orm";
import { db, schema } from "./db";

/**
 * Access of a Coding Agent to the MCP Control Plane (M7). The consent row is the only source of truth: without it, the
 * agent gets no new token, and `/mcp` refuses the tokens that it has.
 */

const { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, verification } = schema;

const consentOf = (userId: string, clientId: string) =>
  and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId));

/**
 * The client, only while the User's consent for it exists. `issuedAt` is the time of the access token in seconds: a
 * token from before the consent belongs to access that the User removed.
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
    .where(consentOf(userId, clientId))
    .all();
  if (!row || row.disabled) return null;
  if (issuedAt * 1000 < (row.createdAt?.getTime() ?? 0)) return null;
  return { name: row.name };
}

/** Deletes the consent, the tokens, and the authorization codes that the agent did not use yet. False: no such agent. */
export async function removeAgentAccess(userId: string, clientId: string): Promise<boolean> {
  // Better Auth keeps a code as JSON in `verification`. Other rows there can have a value that is not JSON.
  const codeField = (path: string) =>
    sql`CASE WHEN json_valid(${verification.value}) THEN json_extract(${verification.value}, ${path}) END`;
  const own = exists(db.select({ id: oauthConsent.id }).from(oauthConsent).where(consentOf(userId, clientId)));
  // One transaction. The consent goes last, because the other statements look for it.
  const [, , , consent] = await db.batch([
    db
      .delete(verification)
      .where(
        and(
          gt(verification.expiresAt, new Date()),
          eq(codeField("$.type"), "authorization_code"),
          eq(codeField("$.userId"), userId),
          eq(codeField("$.query.client_id"), clientId),
          own,
        ),
      ),
    db
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId), own)),
    db
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId), own)),
    db.delete(oauthConsent).where(consentOf(userId, clientId)).returning({ id: oauthConsent.id }),
  ]);
  return consent.length > 0;
}

/**
 * True: the new access token belongs to an agent that the User removed while Better Auth made the token (Better Auth
 * does not examine the consent then). The refresh tokens of that agent are deleted.
 */
export async function dropTokensOfRemovedAgent(accessToken: string): Promise<boolean> {
  const { sub, azp, iat } = tokenClaims(accessToken);
  if (typeof sub !== "string" || typeof azp !== "string" || typeof iat !== "number") return false;
  if (await consentedClient(sub, azp, iat)) return false;
  await db
    .delete(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.userId, sub), eq(oauthRefreshToken.clientId, azp)))
    .run();
  return true;
}

/** Claims of a JWT that this server signed a moment ago. An opaque token has none, and `/mcp` accepts no such token. */
function tokenClaims(token: string): Record<string, unknown> {
  try {
    const payload = token.split(".")[1] ?? "";
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
  } catch {
    return {};
  }
}
