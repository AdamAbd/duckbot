import { createFileRoute } from "@tanstack/react-router";
import { chatFileHandlers } from "#/server/chat-files";
import { findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/attachments")({
  server: {
    handlers: chatFileHandlers("/api/channels/:channel/attachments", (userId, params: { channel: string }) =>
      findChannel(userId, params.channel),
    ),
  },
});
