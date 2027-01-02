import { env as workerEnv } from "cloudflare:workers";
import type { HarnessEnv } from "@duckbot/harness";

/** Bindings of the web Worker (cloudflare.config.ts). Secrets are optional in development. */
export interface WebEnv extends HarnessEnv {
  OWNER_SETUP?: "pending";
  RELEASE_VERSION: string;
  TRUSTED_ORIGINS?: string;
  DUCKBOT_CLI_RELEASED?: string;
  DISABLED_COMPUTER_CAPABILITIES?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /**
   * The sender of the operator for email about the account (`account-email.ts`). Not in `HarnessEnv`: Bots and tools
   * must not use it. Without the address and the binding, this server sends no such email.
   */
  ACCOUNT_EMAIL?: SendEmail;
  ACCOUNT_EMAIL_FROM?: string;
  /** Dev/E2E only: a local server that gets the email in place of the email service. */
  ACCOUNT_EMAIL_FAKE_URL?: string;
  /** `on`: the User can delete the account (`account-deletion.ts`). */
  ACCOUNT_DELETION?: string;
  ADMIN_OWNER_ID?: string;
  /** Dev/E2E only: base URL of a fake OAuth server (provider id `fake`). */
  DESKTOP_FAKE_OAUTH_URL?: string;
}

export const env = workerEnv as unknown as WebEnv;

export const isDevelopment = () => env.ENVIRONMENT === "development";
