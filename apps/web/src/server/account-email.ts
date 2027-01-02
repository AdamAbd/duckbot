import { env, type WebEnv } from "./env";

/** One email from Duck Bot to a User about the account, for example a reset link. */
export interface AccountEmail {
  to: string;
  subject: string;
  text: string;
}
export type SendAccountEmail = (email: AccountEmail) => Promise<void>;

/** Its code can go to the log. Its text has nothing from the email. */
export class AccountEmailError extends Error {
  constructor(readonly code: string) {
    super("The email service refused the email");
    this.name = "AccountEmailError";
  }
}

const SENDER_NAME = "Duck Bot";

/**
 * The sender of the operator (ADR 0016), or null when this server has none. Bots have their own email, and nothing in
 * `@duckbot/harness` knows `ACCOUNT_EMAIL`. The first service is Cloudflare Email Service. Add another one here.
 */
export function accountEmailSender(config: WebEnv = env): SendAccountEmail | null {
  if (config.OWNER_SETUP) return null;
  const address = config.ACCOUNT_EMAIL_FROM?.trim();
  if (!address) return null;
  const from = { email: address, name: SENDER_NAME };
  const service = config.ACCOUNT_EMAIL;
  if (service)
    return async (email) => {
      try {
        await service.send({ from, ...email });
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        throw new AccountEmailError(typeof code === "string" ? code : "E_UNKNOWN");
      }
    };
  // Development and tests: a local server gets the email. No real email leaves this machine.
  const local = config.ENVIRONMENT === "development" ? config.ACCOUNT_EMAIL_FAKE_URL : undefined;
  if (!local) return null;
  return async (email) => {
    const answer = await fetch(local, { method: "POST", body: JSON.stringify({ from, ...email }) });
    if (!answer.ok) throw new AccountEmailError(`HTTP_${answer.status}`);
  };
}
