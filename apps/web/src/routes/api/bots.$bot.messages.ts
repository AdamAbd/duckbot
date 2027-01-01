import { MessagesQuery } from "@duckbot/data";
import { DEFAULT_THREAD_ID } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botStub, findBot } from "#/server/bots";
import { apiError, chatJson, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/messages")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/messages", async (s) => {
          const query = MessagesQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!query.success) return apiError("bad_request", "Invalid thread");
          const bot = await findBot(s.userId, params.bot);
          const stub = await botStub(s.userId, bot.id);
          return chatJson(await stub.chatSnapshot("messages", query.data.thread ?? DEFAULT_THREAD_ID, query.data.page));
        }),
    },
  },
});
