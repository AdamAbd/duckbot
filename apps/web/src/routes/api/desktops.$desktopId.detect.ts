import { createFileRoute } from "@tanstack/react-router";
import { DesktopView } from "@duckbot/domain";
import { ownDesktop, relayStub } from "#/server/desktops";
import { apiError, json, preflight, withUser } from "#/server/http";

/** `agents.detect` now: install and sign-in state only. Login tokens are never read. */
export const Route = createFileRoute("/api/desktops/$desktopId/detect")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/desktops/:desktopId/detect", async (s) => {
          if (!(await ownDesktop(s.userId, params.desktopId))) return apiError("not_found", "Not found");
          const relay = relayStub(s.userId);
          const result = await relay.detect(params.desktopId);
          if (!result.ok)
            return apiError(
              "conflict",
              result.error.code === "offline" ? "This Desktop is offline" : "Could not check this Desktop",
            );
          const desktop = await relay.getDesktop(params.desktopId);
          return desktop ? json(DesktopView.parse(desktop)) : apiError("not_found", "Not found");
        }),
    },
  },
});
