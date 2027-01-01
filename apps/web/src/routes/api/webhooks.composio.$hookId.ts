import { createFileRoute } from "@tanstack/react-router";
import type { TriggerEventInput } from "@duckbot/domain";
import { errorFields, logEvent, RPC_ERROR } from "@duckbot/harness";
import { isAccountStopped } from "#/server/account-deletion";
import { botStub, hubStub, listBots } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, json, readLimited } from "#/server/http";

/** `Record<string, unknown>` payloads do not survive the DO RPC type mapping. */
interface TriggerPort {
  verifyTriggerWebhook(headers: Record<string, string>, rawBody: string): Promise<TriggerEventInput>;
  triggerTargets(
    ids: string[],
    app: string,
    event: string,
    account: string,
  ): Promise<Array<{ botId: string; rebuild?: string }>>;
  acceptsTrigger(app: string, event: string, account: string, rebuild?: string): Promise<boolean>;
  receiveTriggerEvent(event: TriggerEventInput): Promise<void>;
}

const MAX_BODY_BYTES = 256 * 1024;

/** Check candidates in parallel. A failed Bot can receive the same event again. */
async function askBots(userId: string, hub: TriggerPort, event: TriggerEventInput): Promise<number> {
  // Duck Bot does not know the account of the event, so it wakes no Bot.
  const { account } = event;
  if (!account) return 0;
  const ids = (await listBots(userId)).map(({ id }) => id);
  const targets = await hub.triggerTargets(ids, event.app, event.event, account);
  const results = await Promise.all(
    targets.map(async ({ botId, rebuild }) => {
      try {
        const bot = (await botStub(userId, botId)) as unknown as TriggerPort;
        if (await bot.acceptsTrigger(event.app, event.event, account, rebuild)) await bot.receiveTriggerEvent(event);
        return true;
      } catch (error) {
        logEvent("error", "webhook.composio_bot_failed", { userId, botId, ...errorFields(error) });
        return false;
      }
    }),
  );
  return results.filter((ok) => !ok).length;
}

async function deliver(request: Request, hookId: string): Promise<Response> {
  const started = Date.now();
  let step = "hook_lookup";
  let userId: string | null = null;
  try {
    userId = /^[a-f0-9]{64}$/.test(hookId) ? await env.KV.get(`composio-hook:${hookId}`) : null;
    if (!userId) {
      logEvent("warn", "webhook.composio_rejected", { step, reason: "not_found" });
      return apiError("not_found", "Not found");
    }
    step = "account";
    // A stopped account (`Delete account`). With an error, Composio would send the event again.
    if (await isAccountStopped(userId)) return json({ ok: true });
    step = "body";
    const bytes = await readLimited(request, MAX_BODY_BYTES);
    if (!bytes) {
      logEvent("warn", "webhook.composio_rejected", { step, reason: "too_large" });
      return apiError("bad_request", "Too large", {}, 413);
    }
    step = "verify";
    const body = new TextDecoder().decode(bytes);
    const hub = (await hubStub(userId)) as unknown as TriggerPort;
    const event = await hub.verifyTriggerWebhook(Object.fromEntries(request.headers), body);
    step = "dispatch";
    const failed = await askBots(userId, hub, event);
    const fields = { userId, durationMs: Date.now() - started };
    if (failed > 0) {
      logEvent("error", "webhook.composio_failed", { ...fields, reason: "bot_failed", count: failed });
      return apiError("internal", "Something went wrong");
    }
    logEvent("info", "webhook.composio", fields);
    return json({ ok: true });
  } catch (error) {
    const code = error instanceof Error ? RPC_ERROR.exec(error.message)?.[1] : undefined;
    logEvent("warn", "webhook.composio_rejected", {
      userId: userId ?? undefined,
      step,
      reason: code ?? "internal",
      ...errorFields(error),
    });
    if (code === "unauthorized") return apiError("unauthorized", "Invalid signature");
    if (code === "bad_request" || code === "conflict") return apiError(code, "Event not accepted");
    return apiError("internal", "Something went wrong");
  }
}

/**
 * Composio Trigger webhook (server to server). The opaque hook id maps to one User in KV; the
 * UserHub verifies the Standard Webhooks signature with that User's signing secret. Only matching Bots get the event (`receiveTriggerEvent`, the Proactivity seam). Composio sends an event again, 3 times at most, after each answer
 * that is not 2xx. Payloads are never logged.
 */
export const Route = createFileRoute("/api/webhooks/composio/$hookId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        // Leave time for the response. A repeated event uses the same Run IDs.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<Response>((resolve) => {
          timer = setTimeout(() => resolve(apiError("internal", "Something went wrong")), 2900);
        });
        try {
          return await Promise.race([deliver(request, params.hookId), timeout]);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  },
});
