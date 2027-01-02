import { health } from "./health";
import { trustedCallback } from "./auth";

// M10-3 owns the transition out of pending mode. No public route can change it.
export async function pendingSetup(request: Request): Promise<Response> {
  const refused = () => new Response(null, { status: 403 });
  if (request.method !== "GET" || new URL(request.url).pathname !== "/api/health") return refused();
  if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
    const pair = new WebSocketPair();
    pair[1].accept();
    pair[1].close(1000);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  const callback = request.headers.get("Duckbot-Callback");
  if (callback !== null) return (await trustedCallback(callback)) ? new Response(null, { status: 204 }) : refused();
  return Response.json(await health(), { headers: { "cache-control": "no-store" } });
}
