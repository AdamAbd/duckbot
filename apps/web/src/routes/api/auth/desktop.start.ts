import { createFileRoute } from "@tanstack/react-router";
import { desktopStart } from "#/server/desktop-auth";

/** Opened in the system browser by Desktop/mobile. Starts social sign-in. */
export const Route = createFileRoute("/api/auth/desktop/start")({
  server: { handlers: { GET: ({ request }) => desktopStart(request) } },
});
