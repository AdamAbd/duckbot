/**
 * `Delete account` (M42): the account of this session is stopped until the final date. `getSession` throws it, so no
 * route can forget the check. `withGuest` answers it.
 */
export class AccountStoppedError extends Error {
  constructor(readonly finalDate: Date) {
    super("This account is stopped");
    this.name = "AccountStoppedError";
  }
}

/**
 * The routes of Better Auth that also answer in a stopped account: sign in, log out, and the state of the session. All
 * others refuse, also a route that a new version adds. The sign-in stays, because the User can keep the account.
 */
export const OPEN_AUTH_PATHS =
  /^\/(sign-in\/.+|sign-up\/.+|callback\/.+|oauth2\/callback\/.+|sign-out|get-session|ok|error)$/;
