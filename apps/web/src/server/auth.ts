import { CHIEF_OF_STAFF_NAME, CHIEF_OF_STAFF_SLUG, DEFAULT_TIMEZONE } from "@duckbot/domain";
import { logEvent } from "@duckbot/harness";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { mcp } from "@better-auth/mcp";
import { CONTROL_PLANE_OAUTH_SCOPES, CONTROL_PLANE_SCOPES, OFFLINE_ACCESS_SCOPE } from "@duckbot/domain";
import { bearer, jwt } from "better-auth/plugins";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { AccountStoppedError, OPEN_AUTH_PATHS } from "./account-state";
import { newTokenProblem } from "./agent-access";
import { finishConfirmation, isConfirmation, markConfirmation } from "./confirm-provider";
import { botStub, hubStub, leastUsedTint } from "./bots";
import { db, schema } from "./db";
import { controlPlaneIssuer, controlPlaneResource } from "./control-plane-config";
import { env, isDevelopment } from "./env";
import { appOfRequest } from "./device-names";
import { CLOSED_AUTH_PATHS, isRecentSignIn, RECENT_SIGN_IN_SECONDS, SENSITIVE_AUTH_PATHS } from "./recent-sign-in";
import { removeSignInMethod } from "./sign-in-methods";
import { closeSockets } from "./session-sockets";
import { finishSignIn, passwordHashOf, startSignInTry } from "./sign-in-tries";
import { signUpTimezone } from "./sign-up-timezone";
import { tooManyTriesText } from "./tries";

/** The provider returns here after a sign-in for an app (`desktop-auth.ts`). */
export const DESKTOP_FINISH_PATH = "/api/auth/desktop/finish";
/** `session.appSessionId` of the browser until the app has its own session. */
const FOR_AN_APP = "pending";
/** `session.updatedAt` is the last use, correct to this time: one write for many requests. */
const LAST_USE_MS = 5 * 60_000;

/** DEV ONLY. Production must set BETTER_AUTH_SECRET (Secrets Store). */
const DEV_AUTH_SECRET = "dev-only-duckbot-better-auth-secret-0000";

function authSecret(): string {
  if (env.BETTER_AUTH_SECRET) return env.BETTER_AUTH_SECRET;
  if (isDevelopment()) return DEV_AUTH_SECRET;
  throw new Error("BETTER_AUTH_SECRET is not set");
}

// Social sign-in appears only when both values of a provider are configured.
const socialProviders = env.OWNER_SETUP
  ? {}
  : {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
        : {}),
      ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
        : {}),
    };

/** Dev/E2E only: a fake OAuth provider (`fake`) so the Desktop sign-in flow runs without Google. */
const fakeOAuthUrl = !env.OWNER_SETUP && isDevelopment() ? (env.DESKTOP_FAKE_OAUTH_URL ?? "").replace(/\/$/, "") : "";

/** Providers that `GET /api/auth/desktop/start?provider=` accepts. */
export const desktopProviders = new Set<string>([...Object.keys(socialProviders), ...(fakeOAuthUrl ? ["fake"] : [])]);

// Desktop (Tauri) origin and the Desktop/mobile callback scheme are always trusted
// (cloudflare.config.ts also lists them; this keeps them when TRUSTED_ORIGINS is overridden).
export const NATIVE_ORIGINS = ["tauri://localhost", "duckbot://"];
const trustedOrigins = [
  ...new Set(
    [
      ...(env.TRUSTED_ORIGINS ?? "").split(","),
      ...NATIVE_ORIGINS,
      ...(isDevelopment() ? ["http://localhost:1420"] : []),
    ]
      .map((o) => o.trim())
      .filter(Boolean),
  ),
];

/**
 * Mobile (React Native fetch) sends no `Origin`; the app sends `expo-origin: duckbot://` instead
 * (the Better Auth Expo convention). Use it as the origin only when it is a trusted native
 * scheme and the request has no browser origin of its own.
 */
export function withNativeOrigin(request: Request): Request {
  const expoOrigin = request.headers.get("expo-origin");
  if (!expoOrigin || request.headers.get("origin") || !NATIVE_ORIGINS.includes(expoOrigin)) return request;
  const headers = new Headers(request.headers);
  headers.set("origin", expoOrigin);
  return new Request(request, { headers });
}

/** The hooks run before Better Auth examines the body. */
function signInEmailOf(body: unknown): string {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email : "";
}

/** Every new User gets one Chief of Staff Bot (Phase 1 has exactly one Bot). */
async function createChiefOfStaff(userId: string, id = `bot_${crypto.randomUUID()}`): Promise<void> {
  await db
    .insert(schema.bots)
    .values({
      id,
      userId,
      slug: CHIEF_OF_STAFF_SLUG,
      name: CHIEF_OF_STAFF_NAME,
      role: "chief-of-staff",
      tint: leastUsedTint(userId),
    })
    .onConflictDoNothing()
    .run();
  const bot = await botStub(userId, id);
  await bot.configure({ name: CHIEF_OF_STAFF_NAME, role: "chief-of-staff" });
  logEvent("info", "bot.created", { userId, botId: id });
}

/** A retry after a Worker restart must configure the same Bot. */
export async function initializeOwner(id: string, timezone: string) {
  await (await hubStub(id)).setTimezone(timezone, true);
  await createChiefOfStaff(id, `bot_${id}`);
  await env.DB.prepare("UPDATE owner_setup SET used_at=unixepoch() WHERE id=1 AND used_at=0").run();
}

function createAuth() {
  return betterAuth({
    secret: authSecret(),
    ...(env.BETTER_AUTH_URL ? { baseURL: env.BETTER_AUTH_URL } : {}),
    advanced: {
      // For the rate limiter and `session.ipAddress`. The default is `X-Forwarded-For`, and a client can write that one.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // Dev is plain http on localhost.
      ...(isDevelopment() ? { useSecureCookies: false } : {}),
    },
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 8, disableSignUp: !!env.OWNER_SETUP },
    socialProviders,
    session: {
      freshAge: RECENT_SIGN_IN_SECONDS,
      // `Where you're logged in`. See `packages/db/src/d1/auth-schema.ts`.
      additionalFields: {
        app: { type: "string", required: false, input: false },
        deviceName: { type: "string", required: false, input: false },
        appSessionId: { type: "string", required: false, input: false },
      },
    },
    disabledPaths: CLOSED_AUTH_PATHS,
    user: {
      additionalFields: {
        timezone: { type: "string", required: false, defaultValue: DEFAULT_TIMEZONE, input: true },
        // M8 Theme (`light`, `dark`, `system`). Changed only through `PATCH /api/me` (Zod-checked).
        theme: { type: "string", required: false, defaultValue: "system", input: false },
        // M42 `Delete account`. `getSession` reads them.
        deletionStartedAt: { type: "date", required: false, input: false },
        deletionAt: { type: "date", required: false, input: false },
      },
    },
    hooks: {
      // By the path of the endpoint, so another form of the URL cannot skip it.
      before: createAuthMiddleware(async (ctx) => {
        if (
          env.OWNER_SETUP &&
          /^\/(sign-up|sign-in\/(?!email$)|callback|link-social|unlink-account|change-email|set-password|change-password|reset-password|oauth2\/(link|callback))/.test(
            ctx.path,
          )
        )
          throw APIError.from("FORBIDDEN", { code: "OWNER_ONLY", message: "Only the owner can sign in." });
        if (ctx.path === "/sign-in/email") {
          const email = signInEmailOf(ctx.body);
          const [waitMs, signInHash] = await Promise.all([startSignInTry(email, ctx.headers), passwordHashOf(email)]);
          if (waitMs !== null)
            throw APIError.from("TOO_MANY_REQUESTS", { code: "TOO_MANY_TRIES", message: tooManyTriesText(waitMs) });
          return { context: { signInHash } };
        }
        // A request from outside. The calls of the server through `auth.api` already have a session from `getSession`.
        if (
          ctx.request &&
          !OPEN_AUTH_PATHS.test(ctx.path) &&
          (await findSession(ctx.request.headers, false))?.finalDate
        )
          throw APIError.from("FORBIDDEN", { code: "ACCOUNT_STOPPED", message: "This account is stopped" });
        if (!SENSITIVE_AUTH_PATHS.has(ctx.path)) return;
        if (ctx.path === "/link-social" && (await markConfirmation())) return;
        // Without a session, the endpoint answers 401.
        const session = ctx.headers ? await getSession(ctx.headers) : null;
        if (session && !isRecentSignIn(session.signedInAt))
          throw APIError.from("FORBIDDEN", { code: "SESSION_NOT_FRESH", message: "Confirm it's you first" });
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email" && ctx.context.newSession) {
          // From the hook above.
          const hash = (ctx as { signInHash?: string }).signInHash ?? "";
          const tried = { email: signInEmailOf(ctx.body), headers: ctx.headers, hash };
          if (await finishSignIn(tried, ctx.context.newSession.session)) return;
          throw APIError.from("UNAUTHORIZED", {
            code: "INVALID_EMAIL_OR_PASSWORD",
            message: "Invalid email or password",
          });
        }
        if (ctx.path !== "/oauth2/token") return;
        const token = (ctx.context.returned as { access_token?: unknown } | undefined)?.access_token;
        const error = typeof token === "string" ? await newTokenProblem(token) : null;
        if (!error) return;
        const description =
          error === "invalid_grant" ? "Access was removed" : `Send the parameter resource=${controlPlaneResource()}`;
        throw new APIError("BAD_REQUEST", { error, error_description: description });
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            if (env.OWNER_SETUP) {
              const setup = await env.DB.prepare("SELECT used_at FROM owner_setup WHERE id=1").first<{
                used_at: number | null;
              }>();
              if (setup?.used_at == null) return false;
              if (setup.used_at === 0) {
                const user = await db.select().from(schema.user).where(eq(schema.user.id, session.userId)).get();
                if (!user) return false;
                await initializeOwner(user.id, user.timezone);
              }
            }
            // The code exchange of an app sets its own values.
            if ((session as { app?: string | null }).app !== undefined) return;
            const callbackURL = ctx ? (await getOAuthState())?.callbackURL : undefined;
            return {
              data: {
                ...session,
                app: appOfRequest(ctx?.headers) ?? "web",
                ...(callbackURL?.startsWith(DESKTOP_FINISH_PATH) ? { appSessionId: FOR_AN_APP } : {}),
              },
            };
          },
        },
        delete: { after: (session) => closeSockets(session.userId, [session.id]) },
      },
      account: {
        create: { before: async () => (env.OWNER_SETUP || (await isConfirmation()) ? false : undefined) },
        update: { after: finishConfirmation },
        delete: {
          // `/unlink-account` examined the session. The deletion of Better Auth after this hook finds no row.
          before: async (account, ctx) => {
            if (ctx?.path !== "/unlink-account" || (await removeSignInMethod(account, desktopProviders))) return;
            throw APIError.from("BAD_REQUEST", {
              code: "FAILED_TO_UNLINK_LAST_ACCOUNT",
              message: "You can't unlink your last sign-in method",
            });
          },
        },
      },
      user: {
        create: {
          before: async (user) => {
            if (env.OWNER_SETUP) return false;
            const oauth = await getOAuthState();
            return {
              data: {
                ...user,
                timezone: signUpTimezone(oauth?.["timezone"], (user as { timezone?: unknown }).timezone),
              },
            };
          },
          after: async (user) => {
            // The UserHub keeps its own copy. Set it first: the Bot plans Heartbeat and Dreaming with it.
            await (await hubStub(user.id)).setTimezone(signUpTimezone((user as { timezone?: unknown }).timezone), true);
            await createChiefOfStaff(user.id);
          },
        },
      },
    },
    trustedOrigins,
    // Desktop and mobile are cross-origin: they authenticate with `Authorization: Bearer`.
    plugins: [
      bearer(),
      // M7 MCP Control Plane: OAuth 2.1 authorization server (PKCE, Dynamic Client Registration for
      // public Coding Agent clients, consent page) whose access tokens are JWTs bound to `/mcp`.
      jwt({ jwt: { issuer: controlPlaneIssuer() } }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/oauth/consent",
        resource: controlPlaneResource(),
        scopes: CONTROL_PLANE_OAUTH_SCOPES,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: [...CONTROL_PLANE_SCOPES, OFFLINE_ACCESS_SCOPE],
        clientRegistrationAllowedScopes: CONTROL_PLANE_OAUTH_SCOPES,
        accessTokenExpiresIn: 3600,
      }),
      ...(fakeOAuthUrl
        ? [
            genericOAuth({
              config: [
                {
                  providerId: "fake",
                  clientId: "duckbot-dev",
                  clientSecret: "duckbot-dev",
                  authorizationUrl: `${fakeOAuthUrl}/oauth/authorize`,
                  tokenUrl: `${fakeOAuthUrl}/oauth/token`,
                  userInfoUrl: `${fakeOAuthUrl}/oauth/userinfo`,
                  pkce: false,
                  // Plain fetch keeps the fake simple (no ID token, no discovery).
                  getUserInfo: async (tokens) => {
                    const res = await fetch(`${fakeOAuthUrl}/oauth/userinfo`, {
                      headers: { authorization: `Bearer ${tokens.accessToken ?? ""}` },
                    });
                    if (!res.ok) return null;
                    const p = (await res.json()) as { sub: string; email: string; name: string };
                    return { id: p.sub, sub: p.sub, email: p.email, name: p.name, emailVerified: true };
                  },
                },
              ],
            }),
          ]
        : []),
    ],
  });
}

// The public health check must load even when the production auth Secret is missing.
let instance: ReturnType<typeof createAuth> | undefined;
function getAuth() {
  return (instance ??= createAuth());
}

export const auth = {
  get api() {
    return getAuth().api;
  },
  get options() {
    return getAuth().options;
  },
  get handler() {
    return getAuth().handler;
  },
  get $context() {
    return getAuth().$context;
  },
};

export interface SessionInfo {
  app?: string | null;
  userId: string;
  /** One sign-in of the User: one browser, or one app. It is not the token. */
  sessionId: string;
  /** The last sign-in or `Confirm it's you` of this session. */
  signedInAt: Date;
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    timezone?: string | null;
    theme?: string | null;
    createdAt: Date;
  };
}

/**
 * The session of a request. In a stopped account (`Delete account`) it throws `AccountStoppedError`, so a new route is
 * closed there without its own check.
 */
export async function getSession(headers: Headers, isUse = true): Promise<SessionInfo | null> {
  const found = await findSession(headers, isUse);
  if (found?.finalDate) throw new AccountStoppedError(found.finalDate);
  return found?.session ?? null;
}

/**
 * Also in a stopped account: `finalDate` is then the date of its deletion. Use `getSession` for each route that is not
 * about that state. `isUse`: this request shows that the User uses the device.
 */
export async function findSession(
  headers: Headers,
  isUse = true,
): Promise<{ session: SessionInfo; finalDate: Date | null } | null> {
  const found = await auth.api.getSession({ headers });
  if (!found) return null;
  const { session, user } = found;
  if (isUse && (session.appSessionId || Date.now() - new Date(session.updatedAt).getTime() > LAST_USE_MS))
    await db
      .update(schema.session)
      .set({ updatedAt: new Date(), appSessionId: null })
      .where(eq(schema.session.id, session.id));
  return {
    session: {
      userId: user.id,
      sessionId: session.id,
      app: session.app ?? null,
      signedInAt: new Date(session.createdAt),
      user: user as SessionInfo["user"],
    },
    finalDate: user.deletionStartedAt ? new Date(user.deletionAt ?? user.deletionStartedAt) : null,
  };
}

/** Use the same origin check as the Better Auth sign-in middleware. */
export async function trustedCallback(url: string) {
  return (await getAuth().$context).isTrustedOrigin(url, { allowRelativePaths: false });
}
