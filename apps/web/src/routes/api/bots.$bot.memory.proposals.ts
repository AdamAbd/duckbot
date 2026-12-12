import { createFileRoute } from "@tanstack/react-router";
import { ProfileProposalStatus } from "@duckbot/domain";
import { z } from "zod";
import { botBySlug } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/proposals")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/proposals", async (s) => {
          const query = parseQuery(request, z.object({ status: ProfileProposalStatus.optional() }));
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.listProposals(query.status));
        }),
    },
  },
});
