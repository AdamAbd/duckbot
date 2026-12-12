import { env as workerEnv } from "cloudflare:workers";
import type { HarnessEnv } from "@duckbot/harness";

/** Bindings of the web Worker (cloudflare.config.ts). Secrets are optional in development. */
export interface WebEnv extends HarnessEnv {
  TRUSTED_ORIGINS?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Dev/E2E only: base URL of a fake OAuth server (provider id `fake`). */
  DESKTOP_FAKE_OAUTH_URL?: string;
}

export const env = workerEnv as unknown as WebEnv;

export const isDevelopment = () => env.ENVIRONMENT === "development";
