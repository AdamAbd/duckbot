import { failEvent, logEvent } from "@duckbot/harness";
import { registerAccountDeletion, wakeDueAccounts } from "./server/account-deletion";
import { canOpenAdmin } from "./server/admin";
import { env } from "./server/env";
import { ownerSetup, pendingSetup, registered } from "./server/owner-setup";
import { errorDocument, servePage } from "./server/status-page";
import handler from "@tanstack/react-start/server-entry";
import { CONTROL_PLANE_PATTERN, handleControlPlane } from "./server/control-plane";
import { handleRelaySocket, RELAY_SOCKET_PATTERN } from "./server/desktops";
import { apiNotFound, withSecurityHeaders } from "./server/edge";
import { handleInboundEmail } from "./server/email";
import { CHANNEL_SOCKET_PATTERN, GROUP_SOCKET_PATTERN, handleSurfaceSocket } from "./server/surfaces";
import { CHAT_SOCKET_PATTERN, handleChatSocket } from "./server/ws";

// Custom entry so the Worker exports its Durable Object classes (cloudflare.config.ts).
export { BotAgent, ChannelDO, DesktopRelay, GroupDO, UserHub } from "@duckbot/harness";

registerAccountDeletion();

async function workerEvent<T>(event: string, handle: () => T | Promise<T>): Promise<T> {
  try {
    return await handle();
  } catch {
    failEvent(event);
  }
}

export default {
  async scheduled() {
    if (env.OWNER_SETUP && !(await registered())) return;
    await workerEvent("worker.scheduled", wakeDueAccounts);
  },
  fetch(request: Request): Response | Promise<Response> {
    return workerEvent("worker.fetch", async () => {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/api/setup" && env.OWNER_SETUP) return withSecurityHeaders(request, await ownerSetup(request));
      if (pathname === "/setup" && !env.OWNER_SETUP) return withSecurityHeaders(request, errorDocument(404, request));
      if (env.OWNER_SETUP) {
        if (pathname === "/api/health") return pendingSetup(request);
        if (pathname === "/sign-up" || pathname === "/reset-password")
          return Response.redirect(new URL("/sign-in", request.url), 302);
        if (pathname !== "/setup" && pathname !== "/api/me" && !(await registered())) return pendingSetup(request);
      }
      const match = CHAT_SOCKET_PATTERN.exec(pathname);
      if (match?.[1]) return handleChatSocket(request, match[1]);
      // M6 Group and Channel sockets (server-to-client sync events).
      const group = GROUP_SOCKET_PATTERN.exec(pathname);
      if (group?.[1]) return handleSurfaceSocket(request, "group", group[1]);
      const channel = CHANNEL_SOCKET_PATTERN.exec(pathname);
      if (channel?.[1]) return handleSurfaceSocket(request, "channel", channel[1]);
      // Desktop daemon relay socket (docs/architecture/bridge-protocol.md section 4).
      const relay = RELAY_SOCKET_PATTERN.exec(pathname);
      if (relay?.[1]) return handleRelaySocket(request, relay[1]);
      // M7 MCP Control Plane (`/mcp`) and its OAuth discovery documents (`/.well-known/oauth-*`).
      if (CONTROL_PLANE_PATTERN.test(pathname)) return handleControlPlane(request);
      return servePage(
        request,
        () => handler.fetch(request),
        canOpenAdmin,
        () => logEvent("error", "page.failed"),
      ).then((response) => withSecurityHeaders(request, apiNotFound(request, response)));
    });
  },
  // M8 Email Surface: one Email Routing catch-all rule sends every Bot address here.
  email(message: ForwardableEmailMessage): Promise<void> {
    return workerEvent("worker.email", async () => {
      if (env.OWNER_SETUP && !(await registered())) return message.setReject("Owner setup required");
      return handleInboundEmail(message);
    });
  },
};
