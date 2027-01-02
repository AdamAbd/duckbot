import { DESKTOP_CALLBACK_URL } from "@duckbot/data";
import { logEvent } from "@duckbot/harness";
import { and, eq, isNotNull, notExists } from "drizzle-orm";
import { auth, DESKTOP_FINISH_PATH, desktopProviders } from "./auth";
import { db, schema } from "./db";
import { appOfRequest } from "./device-names";
import { env } from "./env";
import { apiError, CORS_HEADERS, json } from "./http";

/**
 * Desktop/mobile OAuth through the system browser (apps/desktop/src/auth/desktop-oauth.ts).
 *
 * 1. `GET /api/auth/desktop/start?provider=&state=&timezone=` starts Better Auth social sign-in.
 *    A new User gets this device `timezone`.
 * 2. Better Auth returns to `GET /api/auth/desktop/finish?state=` with a session cookie. The
 *    server stores the session token under a single-use code (KV, 60 s) and redirects to
 *    `duckbot://auth/callback?code=&state=`. The token never travels in the deep link.
 * 3. `POST /api/auth/desktop/exchange {code}` makes a session for the app and answers with its token in
 *    `set-auth-token`. The browser keeps its own session, so each of them can log out and confirm alone.
 */

const STATE = /^[A-Za-z0-9_-]{8,256}$/;
const CODE_TTL_SECONDS = 60;
const codeKey = (code: string) => `desktop-code:${code}`;

function randomCode(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function redirect(location: string, setCookies: string[] = []): Response {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const c of setCookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
}

export async function desktopStart(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!STATE.test(state)) return apiError("bad_request", "Invalid state");
  if (!desktopProviders.has(provider)) return apiError("bad_request", "This sign-in provider is not set up");

  const finish = new URLSearchParams({ state });
  if (url.searchParams.get("surface") === "desktop") finish.set("surface", "desktop");
  const callbackURL = `${DESKTOP_FINISH_PATH}?${finish.toString()}`;
  const res = await auth.handler(
    new Request(new URL("/api/auth/sign-in/social", url.origin), {
      method: "POST",
      headers: { "content-type": "application/json", origin: url.origin },
      body: JSON.stringify({
        provider,
        callbackURL,
        errorCallbackURL: callbackURL,
        additionalData: { timezone: url.searchParams.get("timezone") ?? undefined },
      }),
    }),
  );
  const body = (await res.json().catch(() => null)) as { url?: string } | null;
  if (!res.ok || !body?.url) {
    logEvent("warn", "auth.desktop_start_failed", { httpStatus: res.status });
    return apiError("bad_request", "Could not start sign-in");
  }
  // Keep Better Auth's state cookie: the provider callback needs it in this browser.
  return redirect(body.url, res.headers.getSetCookie());
}

export async function desktopFinish(request: Request): Promise<Response> {
  if (env.OWNER_SETUP) return apiError("forbidden", "Sign in with email and password.");
  const state = new URL(request.url).searchParams.get("state") ?? "";
  if (!STATE.test(state)) return apiError("bad_request", "Invalid state");
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || new URL(request.url).searchParams.has("error")) {
    const target = new URL(DESKTOP_CALLBACK_URL);
    target.searchParams.set("error", "sign_in_failed");
    target.searchParams.set("state", state);
    return redirect(target.toString());
  }
  const code = randomCode();
  await env.KV.put(codeKey(code), JSON.stringify({ token: session.session.token }), {
    expirationTtl: CODE_TTL_SECONDS,
  });
  const target = new URL(DESKTOP_CALLBACK_URL);
  target.searchParams.set("code", code);
  target.searchParams.set("state", state);
  logEvent("info", "auth.desktop_code_issued", { userId: session.user.id });
  // The browser keeps the fragment out of HTTP requests. Mobile uses the direct callback.
  if (new URL(request.url).searchParams.get("surface") === "desktop") {
    return redirect("/desktop/signed-in#" + target.searchParams.toString());
  }
  target.searchParams.set("server", new URL(request.url).origin);
  return redirect(target.toString());
}

export async function desktopExchange(code: string, headers = new Headers()): Promise<Response> {
  if (env.OWNER_SETUP) return apiError("forbidden", "Sign in with email and password.");
  const key = codeKey(code);
  const stored = await env.KV.get<{ token: string }>(key, "json");
  if (!stored) return apiError("unauthorized", "This sign-in code is not valid. Sign in again.");
  await env.KV.delete(key);
  const session = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${stored.token}` }) });
  if (!session) return apiError("unauthorized", "This sign-in code is not valid. Sign in again.");
  // The time of the sign-in stays: an old sign-in of the browser is also old in the app.
  const { internalAdapter } = await auth.$context;
  const app = await internalAdapter.createSession(session.user.id, false, {
    createdAt: session.session.createdAt,
    app: appOfRequest(headers),
    userAgent: headers.get("user-agent") ?? "",
  });
  // A password reset between the two steps ended the session of the browser, but not this new one.
  const source = db
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.id, session.session.id));
  const [ended] = await db.batch([
    db
      .delete(schema.session)
      .where(and(eq(schema.session.id, app.id), notExists(source)))
      .returning({ id: schema.session.id }),
    // Without another use, this session of the browser is not a second device in the list.
    db
      .update(schema.session)
      .set({ appSessionId: app.id })
      .where(and(eq(schema.session.id, session.session.id), isNotNull(schema.session.appSessionId))),
  ]);
  if (ended.length > 0) return apiError("unauthorized", "This sign-in code is not valid. Sign in again.");
  const res = json({ ok: true, userId: session.user.id });
  res.headers.set("set-auth-token", app.token);
  res.headers.set("Access-Control-Expose-Headers", CORS_HEADERS["Access-Control-Expose-Headers"]);
  logEvent("info", "auth.desktop_exchanged", { userId: session.user.id });
  return res;
}
