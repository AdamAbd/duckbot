import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/notifications/devices/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, API.switchNotificationDevice.path, async (s) => {
          const input = await parseBody(request, API.switchNotificationDevice.body);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).switchDevice(params.id, input.enabled));
        }),
    },
  },
});
