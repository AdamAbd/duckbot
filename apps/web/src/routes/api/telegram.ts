import { ConnectTelegramInput, UpdateTelegramSettingsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

/** M27-2 Settings > Notifications > Telegram: connect, new link code, update settings, disconnect. */
export const Route = createFileRoute("/api/telegram")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/telegram", async (s) => json(await (await hubStub(s.userId)).telegramSettings())),
      POST: ({ request }) =>
        withUser(request, "/api/telegram", async (s) => {
          const input = await parseBody(request, ConnectTelegramInput);
          if (input instanceof Response) return input;
          const outcome = await (await hubStub(s.userId)).changeTelegramConnection(input);
          if (!outcome.ok) {
            const code =
              outcome.status === 409
                ? "conflict"
                : outcome.status === 429
                  ? "rate_limited"
                  : outcome.status >= 500
                    ? "internal"
                    : "bad_request";
            return apiError(code, outcome.message);
          }
          return json(outcome.result);
        }),
      PATCH: ({ request }) =>
        withUser(request, "/api/telegram", async (s) => {
          const input = await parseBody(request, UpdateTelegramSettingsInput);
          if (input instanceof Response) return input;
          const outcome = await (await hubStub(s.userId)).updateTelegramSettings(input);
          if (!outcome.ok) {
            const code = outcome.status === 404 ? "not_found" : "bad_request";
            return apiError(code, outcome.message);
          }
          return json(outcome.settings);
        }),
    },
  },
});
