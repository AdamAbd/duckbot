import type { HarnessEnv } from "../../env";
import { cloudflareSender, fakeOutboxSender, resendSender, type EmailSender, type SendEmailBinding } from "./sender";

/** Vault Secret name of the optional BYOK Resend key (bound to `api.resend.com`). */
export const RESEND_KEY_NAME = "RESEND_API_KEY";

/**
 * Email settings from bindings. `EMAIL_DOMAIN` empty = the Email Surface is off.
 * `EMAIL_PROVIDER`: `cloudflare` (default in production), `resend` (BYOK), `fake` (dev/E2E).
 */
export function emailConfig(env: HarnessEnv): {
  domain: string;
  provider: "cloudflare" | "resend" | "fake";
  requireAuth: boolean;
} {
  const domain = (env.EMAIL_DOMAIN ?? "").trim().toLowerCase();
  const raw = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  const production = env.ENVIRONMENT === "production";
  const provider =
    raw === "resend"
      ? "resend"
      : raw === "fake" && !production
        ? "fake"
        : production || env.EMAIL
          ? "cloudflare"
          : "fake";
  return { domain, provider, requireAuth: production || env.EMAIL_REQUIRE_AUTH === "on" };
}

/** The sender for one send. Resend reads its BYOK key through Vault (host-bound) at send time. */
export function emailSenderFor(
  env: HarnessEnv,
  resolveSecret: (name: string, url: string) => Promise<string>,
): () => Promise<EmailSender> {
  const config = emailConfig(env);
  return async () => {
    if (config.provider === "resend") {
      const base = env.RESEND_API_URL || "https://api.resend.com";
      const apiKey = await resolveSecret(RESEND_KEY_NAME, `${base.replace(/\/$/, "")}/emails`);
      return resendSender({ apiKey, baseUrl: base });
    }
    if (config.provider === "cloudflare") {
      if (!env.EMAIL) throw new Error("EMAIL binding missing");
      return cloudflareSender(env.EMAIL as unknown as SendEmailBinding);
    }
    return fakeOutboxSender(env.KV, config.domain);
  };
}
