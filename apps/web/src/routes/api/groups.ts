import { CreateGroupInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { createGroup, listGroups } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, "/api/groups", async (s) => json(await listGroups(s.userId))),
      POST: ({ request }) =>
        withUser(request, "/api/groups", async (s) => {
          const input = await parseBody(request, CreateGroupInput);
          if (input instanceof Response) return input;
          return json(await createGroup(s.userId, s.user.name, input), 201);
        }),
    },
  },
});
