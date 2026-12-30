import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { parseBody, preflight, withUser } from "#/server/http";
import { addCopy, readShare } from "#/server/sharing";

export const Route = createFileRoute("/api/share/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, API.addCopy.path, async (s) => {
          const input = await parseBody(request, API.addCopy.body);
          if (input instanceof Response) return input;
          return addCopy(s.userId, params.id, input);
        }),
      GET: ({ request, params }) => withUser(request, "/api/share/:id", () => readShare(params.id)),
    },
  },
});
