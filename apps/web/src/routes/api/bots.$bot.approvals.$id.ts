import { waitUntil } from "cloudflare:workers";
import { ResolveApprovalInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { recordUserActivity, botStub, findBot } from "#/server/bots";
import { approvalUsesBotId, isNotificationAnswer, json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/approvals/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/approvals/:id", async (s) => {
          const input = await parseBody(request, ResolveApprovalInput);
          if (input instanceof Response) return input;
          waitUntil(recordUserActivity(s.userId));
          const byId = approvalUsesBotId(request, params.bot);
          const bot = await findBot(s.userId, params.bot, byId ? "id" : "slug");
          const stub = await botStub(s.userId, bot.id);
          // Promise.resolve: the RPC stub type of this method is not inferred as a Promise.
          return json(
            await Promise.resolve(
              stub.resolveApproval(params.id, input.approved, {
                ...input,
                fromNotification: byId || isNotificationAnswer(request),
              }),
            ),
          );
        }),
    },
  },
});
