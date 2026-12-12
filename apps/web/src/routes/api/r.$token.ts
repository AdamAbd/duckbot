import { createFileRoute } from "@tanstack/react-router";
import { serveReport } from "#/server/surfaces";

/** Public read-only report page (M6). No session: the unguessable, revocable token is the key. */
export const Route = createFileRoute("/api/r/$token")({
  server: {
    handlers: {
      GET: ({ params }) => serveReport(params.token),
    },
  },
});
