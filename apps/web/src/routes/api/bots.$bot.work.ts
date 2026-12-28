import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

/** What the Bot does now, in all threads (Work Panel). */
export const Route = createFileRoute("/api/bots/$bot/work")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/work", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.activeWork());
        }),
    },
  },
});
