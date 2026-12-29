import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { listDevices, logOutDevices } from "#/server/devices";
import { json, preflight, withRecentUser, withUser } from "#/server/http";

export const Route = createFileRoute("/api/devices")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withUser(request, API.listDevices.path, async (s) => json(await listDevices(s))),
      /** All other devices. */
      DELETE: ({ request }) =>
        withRecentUser(request, API.logOutOtherDevices.path, async (s) => {
          await logOutDevices(s);
          return json({ ok: true });
        }),
    },
  },
});
