import { waitUntil } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";
import { preflight } from "#/server/http";
import { requestReset, resetAvailable, saveNewPassword } from "#/server/password-reset";

/** `Forgot password?`: is it available, ask for a link, and save the new password. No session is necessary. */
export const Route = createFileRoute("/api/password-reset")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: () => resetAvailable(),
      POST: ({ request }) => requestReset(request, waitUntil),
      PUT: ({ request }) => saveNewPassword(request),
    },
  },
});
