import {
  ACCOUNT_STOPPED,
  CHAT_POSITION_HEADER,
  CONFIRM_SIGN_IN,
  PUSH_SERVICE_WORKER_PATH,
  type ApiErrorBody,
  type ApiErrorCode,
} from "@duckbot/data";
import {
  type CustomProviderResult,
  KNOWS_CUSTOM_PROVIDERS,
  KNOWS_VENDORS,
  LATER_VENDORS,
  SPEECH_CUT_HEADER,
} from "@duckbot/domain";
import { errorFields, logEvent, ModelKeyMissingError, RPC_ERROR, SkillSourceError } from "@duckbot/harness";
import type { z } from "zod";
import { AccountStoppedError } from "./account-state";
import { getSession, type SessionInfo } from "./auth";
import { NotFoundError } from "./bots";
import { isRecentSignIn } from "./recent-sign-in";

// Desktop and mobile call from another origin with `Authorization: Bearer` (never cookies),
// so any origin may call without credentials.
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Expose-Headers": `set-auth-token, ${SPEECH_CUT_HEADER}, ${CHAT_POSITION_HEADER}`,
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

/** Older clients still get the same response body. */
export function chatJson<T extends { position?: number }>({ position, ...snapshot }: T) {
  const response = json("data" in snapshot ? snapshot.data : snapshot);
  if (position !== undefined) response.headers.set(CHAT_POSITION_HEADER, String(position));
  return response;
}

/** The entries that the app of this request can read. See `KNOWS_VENDORS`. */
export function readableBy<T extends { vendor: string | null }>(request: Request, entries: readonly T[]): T[] {
  const all = new URL(request.url).searchParams.get(KNOWS_VENDORS.name) === KNOWS_VENDORS.value;
  return entries.filter((entry) => all || !LATER_VENDORS.includes(entry.vendor ?? ""));
}

/** The service worker sent this request, so the User pressed a button of a notification. An earlier worker does it too. */
export function isNotificationAnswer(request: Request): boolean {
  const from = request.headers.get("referer");
  return !!from && URL.canParse(from) && new URL(from).pathname === PUSH_SERVICE_WORKER_PATH;
}

/** Android sends the Bot ID in the path. Earlier alerts use a slug, which cannot contain an underscore. */
export function approvalUsesBotId(request: Request, bot: string): boolean {
  return bot.startsWith("bot_") || new URL(request.url).searchParams.get("by") === "id";
}

/** The provider list. See `KNOWS_CUSTOM_PROVIDERS`. */
export function readableProviders<T extends { vendor: string; provider?: string | undefined }>(
  request: Request,
  entries: readonly T[],
): T[] {
  const { name, value } = KNOWS_CUSTOM_PROVIDERS;
  const all = new URL(request.url).searchParams.get(name) === value;
  return readableBy(request, entries).filter((entry) => all || !entry.provider);
}

/** The answer after a connection test of a custom provider. Only a saved provider has the provider list. */
export function connectionAnswer(request: Request, result: CustomProviderResult): Response {
  return json(result.status === "saved" ? { ...result, vendors: readableProviders(request, result.vendors) } : result);
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  model_key_missing: 409,
  rate_limited: 429,
  internal: 500,
  invalid_code: 400,
  expired_code: 410,
};

export function apiError(
  code: ApiErrorCode,
  message: string,
  details: Pick<ApiErrorBody["error"], "retryAfterSeconds" | "reason" | "finalDate"> = {},
  status = STATUS[code],
): Response {
  return json({ error: { code, message, ...details } }, status);
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const body: unknown = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  return apiError("bad_request", parsed.error.issues[0]?.message ?? "Invalid request body");
}

/** The body, or `null` when it is too large. It stops the upload there: the length in the header can be wrong. */
export async function readLimited(request: Request, maxBytes: number): Promise<ArrayBuffer | null> {
  const length = Number(request.headers.get("content-length"));
  if (length > maxBytes) {
    // The local proxy can replace an early response with 500 while the client still uploads.
    // Discard at most the declared upload in development. The Worker can reject it immediately.
    if (import.meta.env.DEV && Number.isSafeInteger(length) && request.body) {
      let remaining = length;
      for await (const chunk of request.body as AsyncIterable<Uint8Array>) {
        remaining -= chunk.byteLength;
        if (remaining <= 0) break;
      }
    }
    return null;
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
}

/** Run a handler for the signed-in User (cookie or bearer), or answer 401. */
export function withUser(
  request: Request,
  route: string,
  handler: (session: SessionInfo) => Promise<Response>,
  /** False: this request does not show that the User uses the device (`Where you're logged in`). */
  isUse = true,
): Promise<Response> {
  return withGuest(request, route, async () => {
    const session = await getSession(request.headers, isUse);
    return session ? handler(session) : apiError("unauthorized", "Sign in to continue");
  });
}

/** Run a handler that needs no session, or reads it itself: the errors and the log of `withUser`. */
export async function withGuest(request: Request, route: string, handler: () => Promise<Response>): Promise<Response> {
  const started = Date.now();
  let res: Response;
  try {
    res = await handler();
  } catch (error) {
    if (error instanceof NotFoundError) res = apiError("not_found", "Not found");
    else if (error instanceof AccountStoppedError)
      res = apiError("forbidden", "This account will be deleted.", {
        reason: ACCOUNT_STOPPED,
        finalDate: error.finalDate.toISOString(),
      });
    else if (error instanceof ModelKeyMissingError || (error as Error)?.name === "ModelKeyMissingError")
      res = apiError("model_key_missing", "Add a Model key first");
    else if ((error as Error)?.name === "ZodError") res = apiError("bad_request", "Invalid request");
    else if (error instanceof SkillSourceError)
      res = apiError(error.status === 404 ? "not_found" : "bad_request", error.message);
    else if (error instanceof Error && RPC_ERROR.test(error.message)) {
      // Coded errors from Durable Object RPC (`packages/harness/src/hub/errors.ts`): fixed sentences.
      const [, code, message] = RPC_ERROR.exec(error.message) ?? [];
      // An earlier app does not know the code `model_stopped`, so it is a reason.
      res =
        code === "model_stopped"
          ? apiError("conflict", message ?? "Request failed", { reason: code })
          : apiError(code as ApiErrorCode, message ?? "Request failed");
    } else {
      logEvent("error", "api.error", { route, ...errorFields(error) });
      res = apiError("internal", "Something went wrong");
    }
  }
  logEvent("info", "api.request", {
    route,
    method: request.method,
    httpStatus: res.status,
    durationMs: Date.now() - started,
  });
  return res;
}

/**
 * `withUser` for a sensitive action: the sign-in must be from the last day. Else the answer is 403 with a reason, and
 * the client opens `Confirm it's you`. Use it for each route that changes who can enter the account, or that takes or
 * deletes all data.
 */
export function withRecentUser(
  request: Request,
  route: string,
  handler: (session: SessionInfo) => Promise<Response>,
): Promise<Response> {
  return withUser(request, route, async (session) =>
    isRecentSignIn(session.signedInAt)
      ? handler(session)
      : apiError("forbidden", "Confirm it's you first.", { reason: CONFIRM_SIGN_IN }),
  );
}

/** A JSON request from a page of this server. Another site cannot send it with the cookie of the User. */
export const isSameOrigin = (request: Request) =>
  request.headers.get("origin") === new URL(request.url).origin &&
  request.headers.get("content-type")?.split(";")[0] === "application/json";

/** Parse URL query parameters with a schema (400 on failure). */
export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T | Response {
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (parsed.success) return parsed.data;
  return apiError("bad_request", parsed.error.issues[0]?.message ?? "Invalid query");
}
