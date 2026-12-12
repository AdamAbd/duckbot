import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.memorySummary());
        }),
    },
  },
});
