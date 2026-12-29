import {
  type AuthorizationServerMetadata,
  checkResourceAllowed,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  IssuerMismatchError,
  OAuthError,
  type OAuthClientInformationMixed,
  type OAuthClientMetadata,
  type OAuthTokens,
  refreshAuthorization,
  registerClient,
  resourceUrlFromServerUrl,
  selectClientAuthMethod,
  startAuthorization,
  validateAuthorizationResponseIssuer,
} from "@modelcontextprotocol/client";
import { type McpClientInput, publicHttpsAddress } from "@duckbot/domain";
import { z } from "zod";
import { type AddressCheck, isPublicAddress } from "../proactivity/watch-page";
import { type McpChallenge, McpError } from "./client";

/**
 * Sign-in to an MCP server (OAuth 2.1), on the OAuth functions of the official MCP client.
 *
 * The client does the discovery, the registration, PKCE, the `issuer` checks and the token request.
 * It does not use its `auth()` function, because that one tries again by itself, continues when a
 * server does not say that it has PKCE, and ignores a refused address in the discovery. This file
 * adds those rules, the address checks, and errors that hold no text of a server.
 *
 * It saves nothing. `UserHub` seals the plan and the tokens.
 */

const REQUEST_TIMEOUT_MS = 15_000;
const REVOKE_TIMEOUT_MS = 5_000;

const UNSAFE = "The sign-in data of this server has an address that is not a public HTTPS address.";
const NO_ANSWER = "The sign-in of this server did not answer. Try again later.";
const BAD_DATA = "Duck Bot could not read the sign-in data of this server.";
const WRONG_ISSUER = "The sign-in data of this server does not match its address.";
const NO_PKCE = "This server does not support a safe sign-in (PKCE with S256).";
const NEEDS_CLIENT_ID = "This server needs a client ID. Duck Bot cannot register itself there.";
const NOT_ACCEPTED = "The server did not accept the sign-in. Try again.";
export const NOT_FINISHED = "The sign-in was not finished. Try again.";

/** Its message is one of the fixed sentences above. */
export class McpSignInError extends McpError {}
const problem = (message: string) => new McpSignInError(message, 409);

/** The User must give a client ID for this authorization server. */
export class McpClientIdError extends McpSignInError {
  constructor(readonly issuer: string) {
    super(NEEDS_CLIENT_ID, 409);
  }
}

export interface McpOAuthOptions extends AddressCheck {
  fetch?: typeof fetch;
}

/** All that the callback needs. It holds the PKCE verifier and can hold a client secret: always seal it. */
export interface McpSignInPlan {
  authorizationServerUrl: string;
  metadata: AuthorizationServerMetadata;
  client: OAuthClientInformationMixed;
  codeVerifier: string;
  redirectUrl: string;
  resource?: string;
}

/** What a connection keeps. The client and the endpoints are for the later refresh. Always seal it. */
export interface McpOAuthConnection extends Omit<McpSignInPlan, "codeVerifier" | "redirectUrl"> {
  tokens: OAuthTokens;
}

/** Checks each address before its request. The client follows a redirect only inside one origin, through here. */
class SafeRequests {
  /** The client can hide an error of the discovery and continue. A refused address must stop the sign-in. */
  refused: McpSignInError | null = null;

  /** Status of the last answer. `null`: the last request has no answer. */
  status: number | null = null;

  constructor(
    private readonly options: McpOAuthOptions,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
    /** Runs after the check, directly before the request goes out. */
    private readonly beforeSend: () => void = () => undefined,
  ) {}

  async check(address: string): Promise<void> {
    if (await isPublicAddress(address, this.options)) return;
    this.refused = problem(UNSAFE);
    throw this.refused;
  }

  readonly fetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input).href;
    await this.check(url);
    this.beforeSend();
    this.status = null;
    const signal = AbortSignal.timeout(this.timeoutMs);
    const res = await (this.options.fetch ?? fetch)(url, { ...init, redirect: "manual", signal });
    this.status = res.status;
    return res;
  };

  /** The error for the User. The text of a server never goes in it. */
  problem(error: unknown, otherwise: string): McpSignInError {
    if (this.refused) return this.refused;
    if (error instanceof McpSignInError) return error;
    if (error instanceof IssuerMismatchError) return problem(WRONG_ISSUER);
    if (error instanceof TypeError || (error as Error | null)?.name === "TimeoutError") return problem(NO_ANSWER);
    return problem(otherwise);
  }
}

/** The OAuth client of Duck Bot. The metadata document and the automatic registration use the same data. */
export function mcpClientMetadata(redirectUrl: string): OAuthClientMetadata {
  return {
    client_name: "Duck Bot",
    client_uri: new URL("/", redirectUrl).href,
    redirect_uris: [redirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

/** A client without a secret, when the server permits it. */
function authMethod(metadata: AuthorizationServerMetadata): string {
  const methods = metadata.token_endpoint_auth_methods_supported ?? ["none"];
  return ["none", "client_secret_basic", "client_secret_post"].find((m) => methods.includes(m)) ?? "none";
}

/**
 * Finds the sign-in of a server, registers Duck Bot, and makes the address of the sign-in page.
 * `null`: the server has no sign-in data, so it uses a key.
 */
export async function startMcpSignIn(
  input: {
    serverUrl: string;
    challenge: McpChallenge;
    state: string;
    redirectUrl: string;
    /** Address of the hosted client metadata document. */
    clientMetadataUrl: string;
    /** The client of the User. It counts only at its own authorization server. `ask`: the User wants to enter one. */
    client?: McpClientInput | "ask";
  },
  options: McpOAuthOptions = {},
): Promise<{ authorizationUrl: string; plan: McpSignInPlan } | null> {
  const requests = new SafeRequests(options);
  try {
    const { resourceMetadataUrl, scope: askedScope } = input.challenge;
    const info = await discoverOAuthServerInfo(input.serverUrl, { resourceMetadataUrl, fetchFn: requests.fetch });
    if (requests.refused) throw requests.refused;
    const { authorizationServerUrl, authorizationServerMetadata: metadata, resourceMetadata } = info;
    if (!metadata && !resourceMetadata && !resourceMetadataUrl) return null;
    // Without this data, nothing says that PKCE works, or which server the token is for.
    if (!metadata || (resourceMetadataUrl && !resourceMetadata)) throw problem(BAD_DATA);

    const resource = resourceMetadata?.resource;
    const requestedResource = resourceUrlFromServerUrl(input.serverUrl);
    if (resource && !checkResourceAllowed({ requestedResource, configuredResource: resource })) {
      throw problem(WRONG_ISSUER);
    }
    if (!metadata.code_challenge_methods_supported?.includes("S256")) throw problem(NO_PKCE);
    // The browser of the User opens the first one, so no request checks it.
    for (const address of [metadata.authorization_endpoint, metadata.token_endpoint]) await requests.check(address);

    let scope = askedScope ?? resourceMetadata?.scopes_supported?.join(" ");
    if (scope && metadata.scopes_supported?.includes("offline_access") && !scope.split(" ").includes("offline_access"))
      scope += " offline_access";

    const { redirectUrl, clientMetadataUrl, state } = input;
    const own = input.client;
    let client: OAuthClientInformationMixed;
    if (own) {
      // A server can change its authorization server. The secret of one vendor must not go to another one.
      if (own === "ask" || own.issuer !== metadata.issuer) throw new McpClientIdError(metadata.issuer);
      client = { client_id: own.id, ...(own.secret ? { client_secret: own.secret } : {}) };
    }
    // A server cannot read the document from an address that is not public, for example in development.
    else if (metadata.client_id_metadata_document_supported === true && publicHttpsAddress(clientMetadataUrl)) {
      client = { client_id: clientMetadataUrl };
    } else {
      if (!metadata.registration_endpoint) throw new McpClientIdError(metadata.issuer);
      const clientMetadata = {
        ...mcpClientMetadata(redirectUrl),
        token_endpoint_auth_method: authMethod(metadata),
      };
      const registration = { metadata, clientMetadata, scope, fetchFn: requests.fetch };
      client = await registerClient(authorizationServerUrl, registration).catch((error: unknown) => {
        const why = requests.problem(error, NEEDS_CLIENT_ID);
        if (why.message !== NEEDS_CLIENT_ID) throw why;
        const later = requests.status === 429 || (requests.status ?? 0) >= 500;
        throw later ? problem(NO_ANSWER) : new McpClientIdError(metadata.issuer);
      });
    }

    const page = await startAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: client,
      redirectUrl,
      scope,
      state,
      resource,
    });
    const plan = { authorizationServerUrl, metadata, client, codeVerifier: page.codeVerifier, redirectUrl, resource };
    return { authorizationUrl: page.authorizationUrl.href, plan };
  } catch (error) {
    throw requests.problem(error, BAD_DATA);
  }
}

/** Changes the code of the callback into tokens. It sends one request and never tries again. */
export async function finishMcpSignIn(
  plan: McpSignInPlan,
  answer: { code?: string; iss?: string; error?: string },
  options: McpOAuthOptions = {},
): Promise<McpOAuthConnection> {
  const requests = new SafeRequests(options);
  const { authorizationServerUrl, metadata, client, codeVerifier, redirectUrl, resource } = plan;
  const { code, iss } = answer;
  try {
    // An answer of a different authorization server must not count, also not its error (RFC 9207).
    validateAuthorizationResponseIssuer({
      iss,
      expectedIssuer: metadata.issuer,
      issParameterSupported: metadata.authorization_response_iss_parameter_supported === true,
    });
    if (answer.error || !code) throw problem(NOT_FINISHED);
    const tokens = await exchangeAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: client,
      authorizationCode: code,
      iss,
      codeVerifier,
      redirectUri: redirectUrl,
      resource,
      fetchFn: requests.fetch,
    });
    return { authorizationServerUrl, metadata, client, resource, tokens };
  } catch (error) {
    throw requests.problem(error, NOT_ACCEPTED);
  }
}

/**
 * Why a refresh gave no token. `ended`: the refresh token does not work any more, or nobody knows if
 * the server used it. The User must sign in. Otherwise the connection stays, and a later try can work.
 */
export class McpRefreshError extends McpError {
  constructor(readonly ended: boolean) {
    super(ended ? "The MCP server needs sign-in" : NO_ANSWER, ended ? 401 : 504);
  }
}

/** With these OAuth error codes, the server says that it did not use the refresh token. */
const TEMPORARY = ["temporarily_unavailable", "too_many_requests", "slow_down"];

/**
 * Gets a new access token. It sends the refresh token one time and never tries again. Many servers
 * accept it only one time, and they end the sign-in when it comes back.
 *
 * `beforeSend` runs directly before the refresh token goes out.
 */
export async function refreshMcpSignIn(
  connection: McpOAuthConnection,
  beforeSend: () => void,
  options: McpOAuthOptions = {},
): Promise<McpOAuthConnection> {
  const { authorizationServerUrl, metadata, client, resource, tokens } = connection;
  if (!tokens.refresh_token) throw new McpRefreshError(true);
  // A request without a token first: when the server is down, the refresh token stays unused.
  const probe = new SafeRequests(options);
  try {
    const res = await probe.fetch(metadata.token_endpoint);
    await res.body?.cancel();
  } catch {
    throw new McpRefreshError(false);
  }
  if ([502, 503, 504].includes(probe.status!)) throw new McpRefreshError(false);

  let sent = false;
  const requests = new SafeRequests(options, REQUEST_TIMEOUT_MS, () => {
    beforeSend();
    sent = true;
  });
  try {
    const next = await refreshAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: client,
      refreshToken: tokens.refresh_token,
      resource,
      fetchFn: requests.fetch,
    });
    // The ID token says who signed in. Most refreshes give no new one.
    return { ...connection, tokens: tokens.id_token ? { id_token: tokens.id_token, ...next } : next };
  } catch (error) {
    if (!sent) throw new McpRefreshError(false);
    // Only a clear "not now" keeps the refresh token. A refusal, no answer, and an answer that nobody
    // can read all end the sign-in, because the server can have used the token.
    const later = error instanceof OAuthError && TEMPORARY.includes(String(error.code));
    throw new McpRefreshError(requests.status !== 429 && !later);
  }
}

/** The type of the client does not have these fields of RFC 8414, and it does not check them. */
const Revocation = z.object({
  revocation_endpoint: z.string().optional(),
  revocation_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

/** Ends the sign-in at the vendor (RFC 7009), when the vendor supports it. It tries one time. */
export async function revokeMcpSignIn(
  { metadata, client, tokens }: McpOAuthConnection,
  options: McpOAuthOptions = {},
): Promise<"revoked" | "not-supported" | "failed"> {
  const { data } = Revocation.safeParse(metadata);
  const endpoint = data?.revocation_endpoint;
  if (!endpoint) return "not-supported";
  const methods =
    data.revocation_endpoint_auth_methods_supported ?? metadata.token_endpoint_auth_methods_supported ?? [];
  const method = selectClientAuthMethod(client, methods);
  const requests = new SafeRequests(options, REVOKE_TIMEOUT_MS);
  const revoke = async (token: string, hint: string) => {
    const body = new URLSearchParams({ token, token_type_hint: hint });
    const headers = new Headers({ accept: "application/json" });
    if (method === "client_secret_basic")
      headers.set("authorization", `Basic ${btoa(`${client.client_id}:${client.client_secret}`)}`);
    else body.set("client_id", client.client_id);
    if (method === "client_secret_post" && client.client_secret) body.set("client_secret", client.client_secret);
    const res = await requests.fetch(endpoint, { method: "POST", headers, body });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`Revocation failed (${res.status})`);
  };
  // The end of the refresh token does not end the access token at each vendor.
  const results = await Promise.allSettled([
    ...(tokens.refresh_token ? [revoke(tokens.refresh_token, "refresh_token")] : []),
    revoke(tokens.access_token, "access_token"),
  ]);
  return results.every((r) => r.status === "fulfilled") ? "revoked" : "failed";
}

/** Each value of a sign-in that must not leave `UserHub`. */
export function secretsOf({ tokens, client }: Pick<McpOAuthConnection, "tokens" | "client">): string[] {
  return [tokens.access_token, tokens.refresh_token, tokens.id_token, client.client_secret].filter(
    (value) => value !== undefined,
  );
}
