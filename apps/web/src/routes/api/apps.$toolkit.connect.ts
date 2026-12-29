import { ConnectAppInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

const TOOLKIT = /^[a-z0-9_-]{1,64}$/;

export const Route = createFileRoute("/api/apps/$toolkit/connect")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit/connect", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          // An app from before #230 sends no body.
          const input = await parseBody(request, ConnectAppInput.optional());
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).connectApp(params.toolkit, input));
        }),
    },
  },
});
