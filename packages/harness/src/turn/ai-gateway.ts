import { logEvent } from "../observability/log";

/** The AI Gateway of this server. Both values come from the operator, never from a User. */
export interface GatewayConfig {
  AI_GATEWAY_URL?: string;
  /** Secret of the server, for a gateway that needs authentication. */
  AI_GATEWAY_TOKEN?: string;
}

/**
 * The headers of each request to `AI_GATEWAY_URL`, and of no other request. AI Gateway keeps its metadata log (tokens,
 * status, time) but never the prompt or the reply.
 */
export function gatewayHeaders({ AI_GATEWAY_TOKEN }: GatewayConfig): Record<string, string> {
  const token = AI_GATEWAY_TOKEN?.trim() ?? "";
  return {
    "cf-aig-collect-log-payload": "false",
    // `fetch` quotes a header with a wrong character in its error. Without the header, the gateway refuses the request.
    ...(/^[\x21-\x7e]+$/.test(token) ? { "cf-aig-authorization": `Bearer ${token}` } : {}),
  };
}

/** What the User reads when the gateway refuses the server. */
export const GATEWAY_REFUSED_MESSAGE = "The server could not reach the model. Your key is not the problem.";

/** Replaces the 401 of the gateway. No SDK sends the request again. */
export const GATEWAY_REFUSED_STATUS = 424;

/** The text of that answer. The adapters put it in their errors. No vendor sends it. */
export const GATEWAY_REFUSED = "AI Gateway refused this server";

/** `error`: the error of an adapter, or its message. */
export const gatewayRefused = (error: unknown): boolean =>
  (error instanceof Error ? error.message : String(error)).includes(GATEWAY_REFUSED);

/**
 * Did the vendor write this 401 or 403? Cloudflare does not document how the 401 of the gateway is different. The
 * vendors send `error` as an object, or `detail` (ElevenLabs). The gateway sends
 * `{"success":false,"error":[{"code":2009,"message":"Unauthorized"}]}`, and it uses 2009 also for a key that the vendor
 * refused, then with the message "Credential error: ...". Each other answer counts as a problem of the server: a User
 * must not replace a good key.
 * https://developers.cloudflare.com/ai-gateway/reference/troubleshooting/
 */
function isVendorAnswer(text: string): boolean {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return false;
  }
  // Google can send its error in a list.
  const answer = (Array.isArray(body) ? body[0] : body) as Record<string, unknown> | null | undefined;
  if (!answer || typeof answer !== "object") return false;
  const { success, error, errors, detail } = answer;
  if (success === false)
    return [error, errors]
      .flat()
      .some((e) => /^credential error/i.test(String((e as { message?: unknown } | null | undefined)?.message)));
  return Boolean(detail || (error && !Array.isArray(error)));
}

/**
 * `fetch` that finds a refusal of the gateway itself. It gives `GATEWAY_REFUSED_STATUS` in place of 401, so nothing
 * after it reads a problem of the BYOK Key. Answers from other addresses do not change.
 */
export function gatewayFetch(
  { AI_GATEWAY_URL }: GatewayConfig,
  send: typeof fetch = (url, init) => fetch(url, init),
): typeof fetch {
  if (!AI_GATEWAY_URL) return send;
  const base = `${new URL(AI_GATEWAY_URL).href.replace(/\/$/, "")}/`;
  return async (input, init) => {
    const res = await send(input, init);
    if (res.status !== 401 && res.status !== 403) return res;
    if (!new URL(input instanceof Request ? input.url : input).href.startsWith(base)) return res;
    const text = await res
      .clone()
      .text()
      .catch(() => null);
    if (text === null || isVendorAnswer(text)) return res;
    logEvent("error", "models.gateway_refused", { httpStatus: res.status });
    return Response.json(
      { error: { code: GATEWAY_REFUSED_STATUS, message: GATEWAY_REFUSED } },
      { status: GATEWAY_REFUSED_STATUS, headers: { "x-should-retry": "false" } },
    );
  };
}
