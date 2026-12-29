import { createFileRoute } from "@tanstack/react-router";
import { keepAccount } from "#/server/account-deletion";
import { preflight } from "#/server/http";

/** `Keep account` (#236), within the 7 days after `Delete account`. */
export const Route = createFileRoute("/api/me/deletion/keep")({
  server: { handlers: { OPTIONS: () => preflight(), POST: ({ request }) => keepAccount(request) } },
});
