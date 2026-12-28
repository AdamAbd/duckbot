import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { logOutDevices } from "#/server/devices";
import { apiError, json, preflight, withRecentUser } from "#/server/http";

export const Route = createFileRoute("/api/devices/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      DELETE: ({ request, params }) =>
        withRecentUser(request, API.logOutDevice.path, async (s) => {
          if (params.id === s.sessionId) return apiError("bad_request", "Use Log out for this device.");
          await logOutDevices(s, params.id);
          return json({ ok: true });
        }),
    },
  },
});
