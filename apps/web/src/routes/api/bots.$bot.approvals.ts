import { ApprovalsQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { botStub, findBot } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/approvals")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/approvals", async (s) => {
          const query = ApprovalsQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!query.success) return apiError("bad_request", "Invalid status");
          const bot = await findBot(s.userId, params.bot);
          const stub = await botStub(s.userId, bot.id);
          // Promise.resolve: the RPC stub type of this method is not inferred as a Promise.
          return json(await Promise.resolve(stub.listApprovals(query.data.status)));
        }),
    },
  },
});
