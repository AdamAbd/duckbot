import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { apiError, CORS_HEADERS, parseQuery, preflight, withRecentUser } from "#/server/http";

const PATH = "/api/me/data-download/file";

/** The ZIP file. The `UserHub` of the session knows only its own files, so the ID of another User gives 404. */
export const Route = createFileRoute("/api/me/data-download/file")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withRecentUser(request, PATH, async (s) => {
          const query = parseQuery(request, z.object({ id: z.string().min(1) }));
          if (query instanceof Response) return query;
          const file = await (await hubStub(s.userId)).dataDownloadFile(query.id);
          const object = file && (await env.R2.get(file.key));
          if (!object) return apiError("not_found", "This file is no longer available.");
          return new Response(object.body, {
            headers: {
              ...CORS_HEADERS,
              "Content-Type": "application/zip",
              "Content-Length": String(object.size),
              "Content-Disposition": `attachment; filename="${file.name}"`,
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "private, no-store",
            },
          });
        }),
    },
  },
});
