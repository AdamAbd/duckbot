import { AddVendorInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, readableBy, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/vendors")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/vendors", async (s) =>
          json(readableBy(request, await (await hubStub(s.userId)).listVendors())),
        ),
      POST: ({ request }) =>
        withUser(request, "/api/settings/vendors", async (s) => {
          const input = await parseBody(request, AddVendorInput);
          if (input instanceof Response) return input;
          return json(readableBy(request, await (await hubStub(s.userId)).addVendor(input)), 201);
        }),
    },
  },
});
