import { FAKE_LIMIT_KEY, FAKE_OUTBOX_KEY, DAILY_LIMIT_KEY, type FakeOutboxEntry } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { env } from "#/server/env";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

const DevEmailInput = z.object({
  /** Simulate Cloudflare Email Service `E_DAILY_LIMIT_EXCEEDED` on the next sends. */
  dailyLimit: z.boolean().optional(),
  /** Empty the fake outbox and clear the daily-limit flag. */
  reset: z.boolean().optional(),
});

/** Development and E2E only (403 in production): the fake outbox of the Email Surface. */
export const Route = createFileRoute("/api/dev/email")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/dev/email", async (session) => {
          if (env.ENVIRONMENT === "production") return apiError("forbidden", "Not available");
          const outbox = ((await env.KV.get(FAKE_OUTBOX_KEY, "json")) as FakeOutboxEntry[] | null) ?? [];
          const hook =
            env.EMAIL_PROVIDER === "fake"
              ? await env.DB.prepare("SELECT resend_hook FROM email_settings WHERE user_id=?1")
                  .bind(session.userId)
                  .first<string>("resend_hook")
              : null;
          return json({ hook, outbox, dailyLimit: (await env.KV.get(FAKE_LIMIT_KEY)) === "on" });
        }),
      POST: ({ request }) =>
        withUser(request, "/api/dev/email", async () => {
          if (env.ENVIRONMENT === "production") return apiError("forbidden", "Not available");
          const input = await parseBody(request, DevEmailInput);
          if (input instanceof Response) return input;
          if (input.reset) {
            await Promise.all([
              env.KV.delete(FAKE_OUTBOX_KEY),
              env.KV.delete(FAKE_LIMIT_KEY),
              env.KV.delete(DAILY_LIMIT_KEY),
            ]);
          }
          if (input.dailyLimit !== undefined) {
            if (input.dailyLimit) await env.KV.put(FAKE_LIMIT_KEY, "on");
            else await Promise.all([env.KV.delete(FAKE_LIMIT_KEY), env.KV.delete(DAILY_LIMIT_KEY)]);
          }
          return json({ ok: true });
        }),
    },
  },
});
