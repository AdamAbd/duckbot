import { ModelVendor, UpdateVendorInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { apiError, json, parseBody, preflight, readableBy, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/vendors/$vendor")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/settings/vendors/:vendor", async (s) => {
          const vendor = ModelVendor.safeParse(params.vendor);
          if (!vendor.success) return apiError("not_found", "Not found");
          const input = await parseBody(request, UpdateVendorInput);
          if (input instanceof Response) return input;
          return json(readableBy(request, await (await hubStub(s.userId)).updateVendor(vendor.data, input)));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/settings/vendors/:vendor", async (s) => {
          const vendor = ModelVendor.safeParse(params.vendor);
          if (!vendor.success) return apiError("not_found", "Not found");
          return json(readableBy(request, await (await hubStub(s.userId)).removeVendor(vendor.data)));
        }),
    },
  },
});
