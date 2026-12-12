import { createFileRoute } from "@tanstack/react-router";
import { DesktopView, PairingStartRequest } from "@duckbot/domain";
import { registerDesktop, relayStub } from "#/server/desktops";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** Desktops (docs/architecture/bridge-protocol.md section 3.2 and 9). */
export const Route = createFileRoute("/api/desktops")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/desktops", async (s) => {
          const desktops = await relayStub(s.userId).listDesktops();
          return json({ desktops: desktops.map((d) => DesktopView.parse(d)) });
        }),
      // Automatic Pairing from a signed-in Desktop (bearer token).
      POST: ({ request }) =>
        withUser(request, "/api/desktops", async (s) => {
          const input = await parseBody(request, PairingStartRequest);
          if (input instanceof Response) return input;
          const { desktopId, created } = await registerDesktop(s.userId, input);
          return json({ desktopId, status: "paired" }, created ? 201 : 200);
        }),
    },
  },
});
