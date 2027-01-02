import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { readLimited } from "#/server/http";

export const Route = createFileRoute("/api/webhooks/resend/$hookId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const raw = await readLimited(request, 256 * 1024);
          if (!raw) return new Response(null, { status: 413 });
          const token = params.hookId;
          const row = /^[0-9a-f-]{36}$/.test(token)
            ? await env.DB.prepare(
                "SELECT s.user_id FROM email_settings s JOIN user u ON s.user_id=u.id WHERE s.resend_hook=?1 AND u.deletion_started_at IS NULL",
              )
                .bind(token)
                .first<{ user_id: string }>()
            : null;
          const header = (name: string) => request.headers.get("svix-" + name) ?? "";
          const ok =
            row &&
            (await (
              await hubStub(row.user_id)
            ).receiveResendEmail(token, {
              raw,
              id: header("id"),
              timestamp: header("timestamp"),
              signature: header("signature"),
            }));
          return new Response(null, { status: ok ? 200 : 404 });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});
