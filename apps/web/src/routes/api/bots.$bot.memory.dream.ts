import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/dream")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/dream", async (s) => {
          // Development and E2E only: production Dreaming runs on its 03:00 alarm.
          if (env.ENVIRONMENT === "production") return apiError("forbidden", "Not available");
          const { stub } = await botBySlug(s.userId, params.bot);
          return json({ outcome: await stub.dreamNow() });
        }),
    },
  },
});
