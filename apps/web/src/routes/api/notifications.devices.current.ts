import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/notifications/devices/current")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request }) =>
        withUser(request, API.reportNotificationDevice.path, async (s) => {
          const input = await parseBody(request, API.reportNotificationDevice.body);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).reportDevice(input, s.sessionId));
        }),
    },
  },
});
