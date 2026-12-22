import { ChatFile, UploadChatFile, chatFileKey } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { findBot } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

const path = "/api/bots/:bot/attachments";
export const Route = createFileRoute("/api/bots/$bot/attachments")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, path, async (s) => {
          const bot = await findBot(s.userId, params.bot);
          const input = await parseBody(request, UploadChatFile);
          if (input instanceof Response) return input;
          const { data, ...meta } = input;
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
          if (bytes.length !== meta.size) return apiError("bad_request", "Incorrect file size.");
          const file = { ...meta, id: crypto.randomUUID() };
          await env.R2.put(chatFileKey(s.userId, bot.id, file.id), bytes, { httpMetadata: { contentType: file.mime } });
          return json(file);
        }),
      DELETE: ({ request, params }) =>
        withUser(request, path, async (s) => {
          const bot = await findBot(s.userId, params.bot);
          const input = await parseBody(request, ChatFile.pick({ id: true }));
          if (input instanceof Response) return input;
          await env.R2.delete(chatFileKey(s.userId, bot.id, input.id));
          return json({ ok: true });
        }),
    },
  },
});
