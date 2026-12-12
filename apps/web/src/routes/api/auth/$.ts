import { createFileRoute } from "@tanstack/react-router";
import { auth, withNativeOrigin } from "#/server/auth";
import { preflight, withCors } from "#/server/http";

const handle = async ({ request }: { request: Request }) => withCors(await auth.handler(withNativeOrigin(request)));

export const Route = createFileRoute("/api/auth/$")({
  server: { handlers: { OPTIONS: () => preflight(), GET: handle, POST: handle } },
});
