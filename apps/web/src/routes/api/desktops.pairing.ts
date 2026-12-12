import { createFileRoute } from "@tanstack/react-router";
import { PairingStartRequest } from "@duckbot/domain";
import { logEvent } from "@duckbot/harness";
import { startPairing } from "#/server/desktops";
import { apiError, json, parseBody, preflight } from "#/server/http";

/** Code Pairing start (no auth): the daemon shows the code; web confirms it (section 3.3). */
export const Route = createFileRoute("/api/desktops/pairing")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const input = await parseBody(request, PairingStartRequest);
        if (input instanceof Response) return input;
        try {
          return json(await startPairing(input), 201);
        } catch (error) {
          logEvent("error", "desktop.pairing_start_failed", { route: "/api/desktops/pairing" });
          void error;
          return apiError("internal", "Something went wrong");
        }
      },
    },
  },
});
