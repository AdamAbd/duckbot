import { UpdateBotSettingsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { withModeForOldApps } from "#/server/advanced-mode";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/settings")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/settings", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await withModeForOldApps(s.userId, await stub.getSettings()));
        }),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/settings", async (s) => {
          const input = await parseBody(request, UpdateBotSettingsInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await withModeForOldApps(s.userId, await stub.updateSettings(input)));
        }),
    },
  },
});
