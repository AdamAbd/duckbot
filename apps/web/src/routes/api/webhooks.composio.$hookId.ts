import { createFileRoute } from "@tanstack/react-router";
import type { TriggerEventInput } from "@duckbot/domain";
import { errorFields, logEvent } from "@duckbot/harness";
import { isAccountStopped } from "#/server/account-deletion";
import { botStub, chiefOfStaff, hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { json } from "#/server/http";

/** `Record<string, unknown>` payloads do not survive the DO RPC type mapping. */
interface TriggerPort {
  verifyTriggerWebhook(headers: Record<string, string>, rawBody: string): Promise<TriggerEventInput>;
  receiveTriggerEvent(event: TriggerEventInput): Promise<void>;
}

const MAX_BODY_BYTES = 256 * 1024;

/**
 * Composio Trigger webhook (server to server). The opaque hook id maps to one User in KV; the
 * UserHub verifies the Standard Webhooks signature with that User's signing secret. The event
 * goes to the Chief of Staff (`receiveTriggerEvent`, the Proactivity seam). Payloads are never logged.
 */
export const Route = createFileRoute("/api/webhooks/composio/$hookId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const started = Date.now();
        const userId = /^[a-f0-9]{64}$/.test(params.hookId) ? await env.KV.get(`composio-hook:${params.hookId}`) : null;
        if (!userId) return json({ error: { code: "not_found", message: "Not found" } }, 404);
        // A stopped account (`Delete account`). With an error, Composio would send the event again.
        if (await isAccountStopped(userId)) return json({ ok: true });
        const body = await request.text();
        if (body.length > MAX_BODY_BYTES) return json({ error: { code: "bad_request", message: "Too large" } }, 413);
        try {
          const hub = (await hubStub(userId)) as unknown as TriggerPort;
          const event = await hub.verifyTriggerWebhook(Object.fromEntries(request.headers), body);
          const bot = await chiefOfStaff(userId);
          await ((await botStub(userId, bot.id)) as unknown as TriggerPort).receiveTriggerEvent(event);
          logEvent("info", "webhook.composio", { userId, eventId: event.eventId, durationMs: Date.now() - started });
          return json({ ok: true });
        } catch (error) {
          logEvent("warn", "webhook.composio_rejected", { userId, ...errorFields(error) });
          return json({ error: { code: "unauthorized", message: "Invalid signature" } }, 401);
        }
      },
    },
  },
});
