import { createFileRoute } from "@tanstack/react-router";
import type { TriggerEventInput } from "@duckbot/domain";
import { errorFields, logEvent, RPC_ERROR } from "@duckbot/harness";
import { isAccountStopped } from "#/server/account-deletion";
import { botStub, hubStub, listBots } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, json } from "#/server/http";

/** `Record<string, unknown>` payloads do not survive the DO RPC type mapping. */
interface TriggerPort {
  verifyTriggerWebhook(headers: Record<string, string>, rawBody: string): Promise<TriggerEventInput>;
  receiveTriggerEvent(event: TriggerEventInput): Promise<void>;
}

const MAX_BODY_BYTES = 256 * 1024;

/**
 * Asks each Bot, because only a Bot knows its Triggers, and all at the same time: Composio waits 3 seconds. Returns how
 * many Bots failed. A Bot starts an event one time, so the next delivery is safe for the others.
 */
async function askBots(userId: string, event: TriggerEventInput): Promise<number> {
  // Duck Bot does not know the account of the event, so it wakes no Bot.
  if (!event.account) return 0;
  const results = await Promise.all(
    (await listBots(userId)).map(async ({ id: botId }) => {
      try {
        await ((await botStub(userId, botId)) as unknown as TriggerPort).receiveTriggerEvent(event);
        return true;
      } catch (error) {
        logEvent("error", "webhook.composio_bot_failed", { userId, botId, ...errorFields(error) });
        return false;
      }
    }),
  );
  return results.filter((ok) => !ok).length;
}

/**
 * Composio Trigger webhook (server to server). The opaque hook id maps to one User in KV; the
 * UserHub verifies the Standard Webhooks signature with that User's signing secret. The event goes to each Bot of the
 * User (`receiveTriggerEvent`, the Proactivity seam). Composio sends an event again, 3 times at most, after each answer
 * that is not 2xx. Payloads are never logged.
 */
export const Route = createFileRoute("/api/webhooks/composio/$hookId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const started = Date.now();
        const userId = /^[a-f0-9]{64}$/.test(params.hookId) ? await env.KV.get(`composio-hook:${params.hookId}`) : null;
        if (!userId) return json({ error: { code: "not_found", message: "Not found" } }, 404);
        try {
          // A stopped account (`Delete account`). With an error, Composio would send the event again.
          if (await isAccountStopped(userId)) return json({ ok: true });
          const body = await request.text();
          if (body.length > MAX_BODY_BYTES) return json({ error: { code: "bad_request", message: "Too large" } }, 413);
          const hub = (await hubStub(userId)) as unknown as TriggerPort;
          const event = await hub.verifyTriggerWebhook(Object.fromEntries(request.headers), body);
          const failed = await askBots(userId, event);
          const fields = { userId, eventId: event.eventId, durationMs: Date.now() - started };
          if (failed > 0) {
            logEvent("error", "webhook.composio_failed", { ...fields, reason: "bot_failed", count: failed });
            return apiError("internal", "Something went wrong");
          }
          logEvent("info", "webhook.composio", fields);
          return json({ ok: true });
        } catch (error) {
          const code = error instanceof Error ? RPC_ERROR.exec(error.message)?.[1] : undefined;
          logEvent("warn", "webhook.composio_rejected", { userId, reason: code ?? "internal", ...errorFields(error) });
          if (code === "unauthorized") return apiError("unauthorized", "Invalid signature");
          if (code === "bad_request" || code === "conflict") return apiError(code, "Event not accepted");
          return apiError("internal", "Something went wrong");
        }
      },
    },
  },
});
