import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { hubStub } from "#/server/bots";
import { json, parseQuery, preflight, withRecentUser, withUser } from "#/server/http";

const PATH = "/api/me/data-download";

/** `Download your data` (#227). The `UserHub` of the session makes the file, so no address has a User ID. */
export const Route = createFileRoute("/api/me/data-download")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, PATH, async (s) => json(await (await hubStub(s.userId)).getDataDownload())),
      POST: ({ request }) =>
        withRecentUser(request, PATH, async (s) => json(await (await hubStub(s.userId)).startDataDownload())),
      DELETE: ({ request }) =>
        withUser(request, PATH, async (s) => {
          const query = parseQuery(request, z.object({ id: z.string().min(1) }));
          if (query instanceof Response) return query;
          return json(await (await hubStub(s.userId)).stopDataDownload(query.id));
        }),
    },
  },
});
