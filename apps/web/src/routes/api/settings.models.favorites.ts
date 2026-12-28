import { SetModelFavoriteInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/models/favorites")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/models/favorites", async (s) =>
          json(await (await hubStub(s.userId)).getModelFavorites()),
        ),
      PUT: ({ request }) =>
        withUser(request, "/api/settings/models/favorites", async (s) => {
          const input = await parseBody(request, SetModelFavoriteInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).setModelFavorite(input));
        }),
    },
  },
});
