import { waitUntil } from "cloudflare:workers";
import { PostGroupMessageInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { recordUserActivity } from "#/server/bots";
import { requireChatFiles } from "#/server/chat-files";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { findGroup, groupStub } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/messages")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/groups/:group/messages", async (s) => {
          const input = await parseBody(request, PostGroupMessageInput);
          if (input instanceof Response) return input;
          waitUntil(recordUserActivity(s.userId));
          const group = await findGroup(s.userId, params.group);
          await requireChatFiles(s.userId, group.id, input.attachments);
          const stub = await groupStub(s.userId, group.id);
          return json(await stub.postMessage(input.text, input.idempotencyKey, input.attachments, input.quote));
        }),
    },
  },
});
