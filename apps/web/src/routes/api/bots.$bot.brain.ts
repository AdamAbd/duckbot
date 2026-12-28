import { SetBotBrainInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { withModeForOldApps } from "#/server/advanced-mode";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/brain")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/brain", async (s) => {
          const input = await parseBody(request, SetBotBrainInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await withModeForOldApps(s.userId, await stub.setBrain(input)));
        }),
    },
  },
});
