import { createFileRoute } from "@tanstack/react-router";
import { DesktopView } from "@duckbot/domain";
import { ownDesktop, relayStub, revokeDesktop } from "#/server/desktops";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/desktops/$desktopId")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId", async (s) => {
          if (!(await ownDesktop(s.userId, params.desktopId))) return apiError("not_found", "Not found");
          const desktop = await relayStub(s.userId).getDesktop(params.desktopId);
          return desktop ? json(DesktopView.parse(desktop)) : apiError("not_found", "Not found");
        }),
      // Unpair: D1 `revoked_at` first (the relay entry refuses reconnects), then the live socket.
      DELETE: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId", async (s) =>
          (await revokeDesktop(s.userId, params.desktopId)) ? json({ ok: true }) : apiError("not_found", "Not found"),
        ),
    },
  },
});
