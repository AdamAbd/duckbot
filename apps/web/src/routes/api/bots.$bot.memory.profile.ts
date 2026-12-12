import { createFileRoute } from "@tanstack/react-router";
import { SetProfileEntryInput } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/profile")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/profile", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.getProfile());
        }),
      PUT: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/profile", async (s) => {
          const input = await parseBody(request, SetProfileEntryInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          await stub.setProfileEntry(input.key, input.value);
          return json(await stub.getProfile());
        }),
    },
  },
});
