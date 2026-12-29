import { logEvent } from "@duckbot/harness";
import { AccountStoppedError } from "./account-state";
import { getSession, type SessionInfo } from "./auth";
import { botStub, findBot, NotFoundError } from "./bots";
import { env } from "./env";
import { openSocket, sessionAlive } from "./session-sockets";

/** `GET /api/bots/:bot/ws` upgrade. Matched before TanStack: the DO must accept the socket. */
export const CHAT_SOCKET_PATTERN = /^\/api\/bots\/([a-z0-9-]{1,64})\/ws$/;

const TICKET_TTL_SECONDS = 60;
const ticketKey = (ticket: string) => `ws-ticket:${ticket}`;

/**
 * Single-use ticket for bearer clients (browsers cannot set headers on a WebSocket). `target` is the ID of the Bot, or
 * `group:<id>` or `channel:<id>`. The ticket ends with the session that asked for it.
 */
export async function issueWsTicket(
  { userId, sessionId }: Pick<SessionInfo, "userId" | "sessionId">,
  target: string,
): Promise<{ ticket: string; expiresAt: string }> {
  const ticket = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  await env.KV.put(ticketKey(ticket), JSON.stringify({ userId, sessionId, target }), {
    expirationTtl: TICKET_TTL_SECONDS,
  });
  return { ticket, expiresAt: new Date(Date.now() + TICKET_TTL_SECONDS * 1000).toISOString() };
}

export async function redeemTicket(
  ticket: string,
): Promise<{ userId: string; sessionId: string; target: string } | null> {
  if (!/^[a-f0-9]{64}$/.test(ticket)) return null;
  const value = await env.KV.get<{ userId: string; sessionId?: string; target: string }>(ticketKey(ticket), "json");
  if (!value) return null;
  await env.KV.delete(ticketKey(ticket));
  const { userId, sessionId = "", target } = value;
  return (await sessionAlive(userId, sessionId)) ? { userId, sessionId, target } : null;
}

export async function handleChatSocket(request: Request, slug: string): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const url = new URL(request.url);
  const ticket = url.searchParams.get("ticket");
  let session: Pick<SessionInfo, "userId" | "sessionId"> | null;
  let botId: string;
  try {
    const redeemed = ticket ? await redeemTicket(ticket) : null;
    session = ticket ? redeemed : await getSession(request.headers);
    if (!session) return new Response("Unauthorized", { status: 401 });
    botId = (await findBot(session.userId, slug)).id;
    if (redeemed && redeemed.target !== botId) return new Response("Unauthorized", { status: 401 });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    if (error instanceof AccountStoppedError) return new Response("Unauthorized", { status: 401 });
    throw error;
  }
  logEvent("info", "ws.connect", { userId: session.userId, botId });
  return openSocket(request, session, await botStub(session.userId, botId));
}
