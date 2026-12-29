import { ChangeCustomProviderInput, CustomProviderId } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, readableProviders, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/custom-providers/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/settings/custom-providers/:id", async (s) => {
          const id = CustomProviderId.safeParse(params.id);
          if (!id.success) return apiError("not_found", "Not found");
          const input = await parseBody(request, ChangeCustomProviderInput);
          if (input instanceof Response) return input;
          const { vendors, ...result } = {
            vendors: undefined,
            ...(await (await hubStub(s.userId)).changeCustomProvider(id.data, input)),
          };
          return json(vendors ? { ...result, vendors: readableProviders(request, vendors) } : result);
        }),
    },
  },
});
