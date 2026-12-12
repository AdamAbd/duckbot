import { UpdateGroupInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { deleteGroup, findGroup, updateGroup } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/groups/:group", async (s) => json(await findGroup(s.userId, params.group))),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/groups/:group", async (s) => {
          const input = await parseBody(request, UpdateGroupInput);
          if (input instanceof Response) return input;
          return json(await updateGroup(s.userId, s.user.name, params.group, input));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/groups/:group", async (s) => {
          await deleteGroup(s.userId, params.group);
          return json({ ok: true });
        }),
    },
  },
});
