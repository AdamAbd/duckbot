import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/routines/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/routines/:id", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          const detail = await stub.routineDetail(params.id);
          return detail ? json(detail) : apiError("not_found", "Not found");
        }),
    },
  },
});
