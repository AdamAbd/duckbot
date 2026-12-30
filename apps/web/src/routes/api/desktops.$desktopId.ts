import { createFileRoute } from "@tanstack/react-router";
import { forEachBot } from "#/server/bots";
import { desktopView, ownDesktop, revokeDesktop } from "#/server/desktops";
import { apiError, json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/desktops/$desktopId")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId", async (s) => {
          if (!(await ownDesktop(s.userId, params.desktopId))) return apiError("not_found", "Not found");
          const desktop = await desktopView(s.userId, params.desktopId);
          return desktop ? json(desktop) : apiError("not_found", "Not found");
        }),
      // Unpair: D1 `revoked_at` first (the relay entry refuses reconnects), then the live socket.
      DELETE: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId", async (s) => {
          if (!(await revokeDesktop(s.userId, params.desktopId))) return apiError("not_found", "Not found");
          // Include starting Runs and any that the relay could not deliver to their Bot.
          await forEachBot(s.userId, (stub) => stub.removeComputer(params.desktopId));
          return json({ ok: true });
        }),
    },
  },
});
