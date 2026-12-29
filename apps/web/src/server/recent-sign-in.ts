/**
 * `Confirm it's you` (docs/roadmap/phase-3-account.md). A sensitive action needs a sign-in from the last day. Better
 * Auth takes the time of the sign-in from `session.createdAt`, and so does this check. A confirmation writes the time
 * of now there, so the library and Duck Bot always agree. It changes one session, and no other.
 */
export const RECENT_SIGN_IN_SECONDS = 24 * 60 * 60;

export function isRecentSignIn(signedInAt: Date, now = Date.now()): boolean {
  return now - signedInAt.getTime() < RECENT_SIGN_IN_SECONDS * 1000;
}

/**
 * Routes of Better Auth that change who can enter the account. The hook in `auth.ts` runs the same check before them,
 * also for a direct request.
 */
export const SENSITIVE_AUTH_PATHS: ReadonlySet<string> = new Set(["/link-social", "/unlink-account"]);

/**
 * Routes of Better Auth that Duck Bot does not use, and that skip its rules: no check of the sign-in, no limit on
 * wrong passwords, or session and provider tokens in the answer. They answer 404. Functions on `auth.api` still work.
 * `password-reset.ts` replaces the two routes of the reset, and `decideConsent` replaces `/oauth2/consent`.
 */
export const CLOSED_AUTH_PATHS = [
  "/change-password",
  "/verify-password",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/get-access-token",
  "/refresh-token",
  "/request-password-reset",
  "/reset-password",
  "/oauth2/consent",
];
