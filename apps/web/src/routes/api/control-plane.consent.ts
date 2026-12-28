import { createFileRoute } from "@tanstack/react-router";
import { ConsentInfoQuery } from "@duckbot/data";
import { ConsentDecision } from "@duckbot/domain";
import { consentInfo, decideConsent } from "#/server/control-plane";
import { apiError, json, parseBody, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/control-plane/consent")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Consent screen data: the agent's name and one plain line per requested scope.
      GET: ({ request }) =>
        withUser(request, "/api/control-plane/consent", async () => {
          const query = parseQuery(request, ConsentInfoQuery);
          if (query instanceof Response) return query;
          const info = await consentInfo(query.client_id, query.scope);
          return info ? json(info) : apiError("not_found", "Unknown agent");
        }),
      // Allow or deny. The signed query proves the request came from the authorization server.
      POST: ({ request }) =>
        withUser(request, "/api/control-plane/consent", async (s) => {
          const input = await parseBody(request, ConsentDecision);
          if (input instanceof Response) return input;
          return json(await decideConsent(s.userId, request.headers, input));
        }),
    },
  },
});
