import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { nameDevice } from "#/server/devices";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/devices/current")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      /** The Desktop and mobile apps send the name of the device. */
      PUT: ({ request }) =>
        withUser(request, API.nameDevice.path, async (s) => {
          const body = await parseBody(request, API.nameDevice.body);
          if (body instanceof Response) return body;
          await nameDevice(s, body);
          return json({ ok: true });
        }),
    },
  },
});
