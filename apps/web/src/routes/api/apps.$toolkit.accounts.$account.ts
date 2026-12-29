import { RenameAppAccountInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { appsResponse } from "#/server/apps";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

const TOOLKIT = /^[a-z0-9_-]{1,64}$/;

export const Route = createFileRoute("/api/apps/$toolkit/accounts/$account")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit/accounts/:account", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          const input = await parseBody(request, RenameAppAccountInput);
          if (input instanceof Response) return input;
          await (await hubStub(s.userId)).renameAppAccount(params.toolkit, params.account, input);
          return json(await appsResponse(s.userId));
        }),
    },
  },
});
