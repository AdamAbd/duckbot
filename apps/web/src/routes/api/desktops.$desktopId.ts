import { DesktopFolderAction } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { forEachBot } from "#/server/bots";
import { desktopView, ownDesktop, relayStub, revokeDesktop } from "#/server/desktops";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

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
      PATCH: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId", async (s) => {
          const id = params.desktopId;
          if (!(await ownDesktop(s.userId, id))) return apiError("not_found", "Not found");
          const input = await parseBody(request, DesktopFolderAction);
          if (input instanceof Response) return input;
          const ok = await relayStub(s.userId).changeFolder(id, input);
          return ok
            ? json({ ok: true })
            : apiError(
                "conflict",
                input.action === "remove"
                  ? "Check the folders and stop any Run that uses this folder."
                  : "The request changed. Check the folders again.",
              );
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
