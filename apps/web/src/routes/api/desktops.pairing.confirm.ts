import { createFileRoute } from "@tanstack/react-router";
import { ConfirmPairingInput } from "@duckbot/domain";
import { confirmPairing } from "#/server/desktops";
import { parseBody, preflight, withUser } from "#/server/http";

/** Web confirms the code the Desktop shows (F-lane `Pair a Desktop`). */
export const Route = createFileRoute("/api/desktops/pairing/confirm")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/desktops/pairing/confirm", async (s) => {
          const input = await parseBody(request, ConfirmPairingInput);
          if (input instanceof Response) return input;
          return confirmPairing(s.userId, input.code);
        }),
    },
  },
});
