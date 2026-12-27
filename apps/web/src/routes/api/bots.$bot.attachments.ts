import { ChatFile, UploadChatFile, chatFileKey } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { findBot } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, CORS_HEADERS, json, parseBody, parseQuery, preflight, withUser } from "#/server/http";

const path = "/api/bots/:bot/attachments";
export const Route = createFileRoute("/api/bots/$bot/attachments")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // The file is content from a User. Only the preview of the app reads it: a browser that opens this URL
      // saves the file and never runs it.
      GET: ({ request, params }) =>
        withUser(request, path, async (s) => {
          const bot = await findBot(s.userId, params.bot);
          const query = parseQuery(request, ChatFile.pick({ id: true }));
          if (query instanceof Response) return query;
          const object = await env.R2.get(chatFileKey(s.userId, bot.id, query.id));
          const mime = ChatFile.shape.mime.safeParse(object?.httpMetadata?.contentType);
          if (!object || !mime.success) return apiError("not_found", "Not found");
          return new Response(object.body, {
            headers: {
              ...CORS_HEADERS,
              "Content-Type": mime.data,
              "Content-Length": String(object.size),
              "Content-Disposition": "attachment",
              "Content-Security-Policy": "default-src 'none'; sandbox",
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "private, no-store",
            },
          });
        }),
      POST: ({ request, params }) =>
        withUser(request, path, async (s) => {
          const bot = await findBot(s.userId, params.bot);
          const input = await parseBody(request, UploadChatFile);
          if (input instanceof Response) return input;
          const { data, id = crypto.randomUUID(), ...meta } = input;
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
          if (bytes.length !== meta.size) return apiError("bad_request", "Incorrect file size.");
          const file = { ...meta, id };
          const key = chatFileKey(s.userId, bot.id, id);
          // The Surface did not get the answer to its first upload and sends the file again.
          const stored = await env.R2.head(key);
          if (stored) {
            const same = stored.size === file.size && stored.httpMetadata?.contentType === file.mime;
            return same ? json(file) : apiError("conflict", "This id has another file.");
          }
          await env.R2.put(key, bytes, { httpMetadata: { contentType: file.mime } });
          // A deletion that started during the upload can already be past the files step.
          const now = await findBot(s.userId, params.bot).catch(() => null);
          if (now?.id !== bot.id) {
            await env.R2.delete(key);
            return apiError("not_found", "Not found");
          }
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
