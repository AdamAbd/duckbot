import { ChatFile, chatFileKey, pictureInfo, UploadChatFile, type SentChatFile } from "@duckbot/domain";
import { codedError } from "@duckbot/harness";
import { env } from "./env";
import { apiError, CORS_HEADERS, json, parseBody, parseQuery, preflight, withUser } from "./http";

interface Call<Params> {
  request: Request;
  params: Params;
}

/**
 * The header that saves a file under its own name. `stored`: the name from `encodeName()`, or nothing for a file
 * from before the server kept names. A name is content from a User, so it goes in only in its encoded form.
 */
function contentDisposition(stored: string | undefined): string {
  if (!stored || !/^[\w.!~*'()%-]+$/.test(stored)) return "attachment";
  const plain = stored.replace(/(%[0-9A-F]{2})+/gi, "_").replace(/[^\w.-]/g, "_");
  const encoded = stored.replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
/** Half of an emoji has no URL form. */
const encodeName = (name: string) => encodeURIComponent(name.replace(/\p{Surrogate}/gu, "\ufffd"));

/**
 * The files of one conversation: a Bot, a Group, or a Channel. `find` gets the conversation from the rows of
 * the signed-in User, and throws `NotFoundError` for all others.
 */
export function chatFileHandlers<Params>(
  path: string,
  find: (userId: string, params: Params) => Promise<{ id: string }>,
) {
  return {
    OPTIONS: () => preflight(),
    // The file is content from a User. Only the preview of the app reads it: a browser that opens this URL
    // saves the file and never runs it.
    GET: ({ request, params }: Call<Params>) =>
      withUser(request, path, async (s) => {
        const owner = await find(s.userId, params);
        const query = parseQuery(request, ChatFile.pick({ id: true }));
        if (query instanceof Response) return query;
        const object = await env.R2.get(chatFileKey(s.userId, owner.id, query.id));
        const mime = ChatFile.shape.mime.safeParse(object?.httpMetadata?.contentType);
        if (!object || !mime.success) return apiError("not_found", "Not found");
        return new Response(object.body, {
          headers: {
            ...CORS_HEADERS,
            "Content-Type": mime.data,
            "Content-Length": String(object.size),
            "Content-Disposition": contentDisposition(object.customMetadata?.["name"]),
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
          },
        });
      }),
    POST: ({ request, params }: Call<Params>) =>
      withUser(request, path, async (s) => {
        const owner = await find(s.userId, params);
        const input = await parseBody(request, UploadChatFile);
        if (input instanceof Response) return input;
        const { data, id = crypto.randomUUID(), ...meta } = input;
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        if (bytes.length !== meta.size) return apiError("bad_request", "Incorrect file size.");
        // The bytes say what a picture is, not the Surface.
        const picture = meta.mime.startsWith("image/") ? pictureInfo(bytes) : undefined;
        if (picture === null) return apiError("bad_request", "This picture can't be read.");
        const file: ChatFile = { ...meta, ...picture, id };
        const key = chatFileKey(s.userId, owner.id, id);
        // The Surface did not get the answer to its first upload and sends the file again.
        const stored = await env.R2.head(key);
        if (stored) {
          const same = stored.size === file.size && stored.httpMetadata?.contentType === file.mime;
          return same ? json(file) : apiError("conflict", "This id has another file.");
        }
        await env.R2.put(key, bytes, {
          httpMetadata: { contentType: file.mime },
          customMetadata: { name: encodeName(file.name) },
        });
        // A deletion that started during the upload can already be past the files step.
        const now = await find(s.userId, params).catch(() => null);
        if (now?.id !== owner.id) {
          await env.R2.delete(key);
          return apiError("not_found", "Not found");
        }
        return json(file);
      }),
    DELETE: ({ request, params }: Call<Params>) =>
      withUser(request, path, async (s) => {
        const owner = await find(s.userId, params);
        const input = await parseBody(request, ChatFile.pick({ id: true }));
        if (input instanceof Response) return input;
        await env.R2.delete(chatFileKey(s.userId, owner.id, input.id));
        return json({ ok: true });
      }),
  };
}

/**
 * Refuse a message with a file that is not in this conversation of this User. The key has both ids, so a
 * file of another User or of another conversation is not found.
 */
export async function requireChatFiles(
  userId: string,
  ownerId: string,
  files: readonly SentChatFile[] = [],
): Promise<void> {
  const stored = await Promise.all(files.map((file) => env.R2.head(chatFileKey(userId, ownerId, file.id))));
  const found = files.every(
    (file, i) => stored[i]?.size === file.size && stored[i]?.httpMetadata?.contentType === file.mime,
  );
  if (!found) throw codedError("bad_request", "A file is not in this conversation. Attach it again.");
}
