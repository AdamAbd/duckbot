import { createFileRoute } from "@tanstack/react-router";
import { findBot } from "#/server/bots";
import { chatFileHandlers } from "#/server/chat-files";

export const Route = createFileRoute("/api/bots/$bot/attachments")({
  server: {
    handlers: chatFileHandlers("/api/bots/:bot/attachments", (userId, params: { bot: string }) =>
      findBot(userId, params.bot),
    ),
  },
});
