import { createFileRoute } from "@tanstack/react-router";
import { desktopFinish } from "#/server/desktop-auth";

/** Social sign-in returns here, then the browser goes to `duckbot://auth/callback?code=&state=`. */
export const Route = createFileRoute("/api/auth/desktop/finish")({
  server: { handlers: { GET: ({ request }) => desktopFinish(request) } },
});
