import { createFileRoute } from "@tanstack/react-router";
import { preflight } from "#/server/http";
import { checkResetLink } from "#/server/password-reset";

/** Does a reset link still work? The page asks before it shows the form. */
export const Route = createFileRoute("/api/password-reset/check")({
  server: { handlers: { OPTIONS: () => preflight(), POST: ({ request }) => checkResetLink(request) } },
});
