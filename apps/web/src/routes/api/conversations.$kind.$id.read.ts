import { MarkReadInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { readConversation } from "#/server/conversations";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/conversations/$kind/$id/read")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/conversations/:kind/:id/read", async (s) => {
          const input = await parseBody(request, MarkReadInput);
          if (input instanceof Response) return input;
          return json(await readConversation(s.userId, params.kind, params.id, input.upTo));
        }),
    },
  },
});
