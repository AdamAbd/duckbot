import { createFileRoute } from "@tanstack/react-router";
import { ResolveProposalInput } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/proposals/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/proposals/:id", async (s) => {
          const input = await parseBody(request, ResolveProposalInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.resolveProposal(params.id, input.approved));
        }),
    },
  },
});
