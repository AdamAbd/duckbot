import { ReadyChange } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { isOwner } from "#/server/admin";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";
import { adminBots, changeReadyBot } from "#/server/ready-bots";

function handle({ request }: { request: Request }) {
  return withUser(request, "/api/admin/bots", async ({ userId }) => {
    if (!isOwner(userId)) return apiError("not_found", "Not found");
    const input = request.method === "POST" ? await parseBody(request, ReadyChange) : null;
    if (input instanceof Response) return input;
    const result = input ? await changeReadyBot(userId, input) : await adminBots();
    if (!result)
      return apiError("conflict", "Check for private text, changed drafts or missing checks. Open the Bot again.");
    const response = json(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });
}
export const Route = createFileRoute("/api/admin/bots")({
  server: { handlers: { OPTIONS: () => preflight(), GET: handle, POST: handle } },
});
