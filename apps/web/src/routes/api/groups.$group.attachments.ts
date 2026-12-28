import { createFileRoute } from "@tanstack/react-router";
import { chatFileHandlers } from "#/server/chat-files";
import { findGroup } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/attachments")({
  server: {
    handlers: chatFileHandlers("/api/groups/:group/attachments", (userId, params: { group: string }) =>
      findGroup(userId, params.group),
    ),
  },
});
