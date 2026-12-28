import { ModelRef } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

/** The quality and the shapes that one Image Model has (`?vendor=&model=`). */
export const Route = createFileRoute("/api/settings/picture-options")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/picture-options", async (s) => {
          const ref = parseQuery(request, ModelRef);
          if (ref instanceof Response) return ref;
          return json(await (await hubStub(s.userId)).pictureOptions(ref));
        }),
    },
  },
});
