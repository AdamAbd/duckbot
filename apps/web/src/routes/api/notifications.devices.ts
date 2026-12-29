import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { RegisterDeviceInput, RemoveDeviceInput } from "@duckbot/domain";
import { hubStub } from "#/server/bots";
import { listNotificationDevices } from "#/server/devices";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/notifications/devices")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, API.listNotificationDevices.path, async (s) => json(await listNotificationDevices(s))),
      POST: ({ request }) =>
        withUser(request, "/api/notifications/devices", async (s) => {
          const input = await parseBody(request, RegisterDeviceInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).registerDevice(input, s.sessionId));
        }),
      DELETE: ({ request }) =>
        withUser(request, "/api/notifications/devices", async (s) => {
          const input = await parseBody(request, RemoveDeviceInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).removeDevice(input.token));
        }),
    },
  },
});
