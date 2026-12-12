import { ContinueRoundsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { findGroup, groupStub } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/continue")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/groups/:group/continue", async (s) => {
          const input = await parseBody(request, ContinueRoundsInput);
          if (input instanceof Response) return input;
          const group = await findGroup(s.userId, params.group);
          return json(await (await groupStub(s.userId, group.id)).continueRounds(input.rounds));
        }),
    },
  },
});
