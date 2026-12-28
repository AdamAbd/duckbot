import { MCP_CALLBACK_PATH, MCP_CLIENT_METADATA_PATH, MCP_RETURN_PATH } from "@duckbot/data";
import { McpSignInCallback, type McpSignInStatus } from "@duckbot/domain";
import { errorFields, logEvent, mcpClientMetadata, type McpSignInStart } from "@duckbot/harness";
import type { SessionInfo } from "./auth";
import { publicOrigin } from "./control-plane-config";

/**
 * The browser side of a sign-in to an MCP server (M34). `UserHub` holds the sign-in and decides.
 *
 * Every address comes from the configuration (`publicOrigin`), never from the request. The answer of
 * the authorization server selects only one of the fixed pages below, so it cannot redirect elsewhere.
 */

const redirectUrl = () => publicOrigin() + MCP_CALLBACK_PATH;
const clientMetadataUrl = () => publicOrigin() + MCP_CLIENT_METADATA_PATH;

export const mcpSignInStart = ({ sessionId }: Pick<SessionInfo, "sessionId">): McpSignInStart => ({
  sessionId,
  redirectUrl: redirectUrl(),
  clientMetadataUrl: clientMetadataUrl(),
});

/** Client ID Metadata Document. Public: an authorization server reads it. */
export function mcpClientMetadataDocument(): Response {
  return Response.json(
    { client_id: clientMetadataUrl(), ...mcpClientMetadata(redirectUrl()) },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}

/** The code leaves the address of the browser immediately, and no page gets it as a referrer. */
const goTo = (location: string) =>
  new Response(null, {
    status: 302,
    headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });

/**
 * The authorization server returns to this route.
 *
 * - `web`: this browser must have the session that started the sign-in.
 * - `app`: the system browser has a different session or none, so it never finishes the sign-in. It
 *   gives the answer to the app in a deep link. The app sends it with its own session.
 */
export async function mcpCallback(
  request: Request,
  deps: {
    session: () => Promise<Pick<SessionInfo, "userId" | "sessionId"> | null>;
    finish: (userId: string, answer: McpSignInCallback, sessionId: string) => Promise<McpSignInStatus>;
  },
): Promise<Response> {
  const failed = `${MCP_RETURN_PATH}#failed`;
  const answer = McpSignInCallback.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!answer.success) return goTo(failed);
  if (answer.data.state.startsWith("app.")) {
    const { state, code, iss, error } = answer.data;
    const fields = Object.entries({ state, code, iss, error }).filter((f): f is [string, string] => f[1] !== undefined);
    // The browser keeps the fragment out of HTTP requests.
    return goTo(`${MCP_RETURN_PATH}#${new URLSearchParams(fields).toString()}`);
  }
  try {
    const session = await deps.session();
    if (!session) return goTo(failed);
    const { id, status } = await deps.finish(session.userId, answer.data, session.sessionId);
    return goTo(status === "connected" ? `/?settings=apps&mcp=${encodeURIComponent(id)}` : failed);
  } catch (error) {
    logEvent("warn", "mcp.callback_refused", errorFields(error));
    return goTo(failed);
  }
}
