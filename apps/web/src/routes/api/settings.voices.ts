import { ModelRef } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

/** The voices of one Speech Model (`?vendor=&model=`). The server asks the vendor with the key of the User. */
export const Route = createFileRoute("/api/settings/voices")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/voices", async (s) => {
          const ref = parseQuery(request, ModelRef);
          if (ref instanceof Response) return ref;
          return json(await (await hubStub(s.userId)).speechVoices(ref));
        }),
    },
  },
});
