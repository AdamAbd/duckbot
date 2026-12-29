import { createFileRoute } from "@tanstack/react-router";
import { deleteAccount, readAccountDeletion } from "#/server/account-deletion";
import { preflight } from "#/server/http";

/** `Delete account` (#231). The account of the session, so no address has a User ID. */
export const Route = createFileRoute("/api/me/deletion")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => readAccountDeletion(request),
      POST: ({ request }) => deleteAccount(request),
    },
  },
});
