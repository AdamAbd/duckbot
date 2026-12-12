import { createFileRoute } from "@tanstack/react-router";
import { pollPairing } from "#/server/desktops";
import { apiError, json, preflight } from "#/server/http";

/** Daemon polls code Pairing (no auth). The pairing id is a 20-character random secret. */
export const Route = createFileRoute("/api/desktops/pairing/$pairingId")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: async ({ params }) => {
        if (!/^pair_[0-9a-z]{20}$/.test(params.pairingId)) return apiError("not_found", "Not found");
        const status = await pollPairing(params.pairingId);
        return status ? json(status) : apiError("not_found", "Not found");
      },
    },
  },
});
