import { TELEGRAM_WEBHOOK_SECRET_RE } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { readLimited } from "#/server/http";

const MAX_TELEGRAM_BODY_BYTES = 64 * 1024;
const HOOK_ID_RE = /^[0-9a-f-]{36}$/;

/** M27-2 Telegram Bot API webhook. Verifies secret header before reading the body. */
export const Route = createFileRoute("/api/webhooks/telegram/$hookId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const hookId = params.hookId;
          if (!HOOK_ID_RE.test(hookId)) return new Response(null, { status: 404 });

          const secretHeader = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
          if (!TELEGRAM_WEBHOOK_SECRET_RE.test(secretHeader)) {
            return new Response(null, { status: 401 });
          }

          const contentLength = Number(request.headers.get("content-length") ?? "0");
          if (Number.isFinite(contentLength) && contentLength > MAX_TELEGRAM_BODY_BYTES) {
            return new Response(null, { status: 413 });
          }

          const row = await env.DB.prepare(
            "SELECT c.user_id FROM telegram_connections c JOIN user u ON c.user_id = u.id WHERE c.hook_id = ?1 AND u.deletion_started_at IS NULL",
          )
            .bind(hookId)
            .first<{ user_id: string }>();
          if (!row) return new Response(null, { status: 404 });

          const raw = await readLimited(request, MAX_TELEGRAM_BODY_BYTES);
          if (!raw) return new Response(null, { status: 413 });

          const ok = await (await hubStub(row.user_id)).receiveTelegramWebhook(hookId, secretHeader, raw);
          return new Response(null, { status: ok ? 200 : 401 });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});
