import { logEvent } from "@duckbot/harness";
import { getSession } from "./auth";
import { botStub, findBot, NotFoundError } from "./bots";
import { env } from "./env";

/** `GET /api/bots/:bot/ws` upgrade. Matched before TanStack: the DO must accept the socket. */
export const CHAT_SOCKET_PATTERN = /^\/api\/bots\/([a-z0-9-]{1,64})\/ws$/;

const TICKET_TTL_SECONDS = 60;
const ticketKey = (ticket: string) => `ws-ticket:${ticket}`;

/** Single-use ticket for bearer clients (browsers cannot set headers on a WebSocket). */
export async function issueWsTicket(userId: string, botId: string): Promise<{ ticket: string; expiresAt: string }> {
  const ticket = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  await env.KV.put(ticketKey(ticket), JSON.stringify({ userId, botId }), { expirationTtl: TICKET_TTL_SECONDS });
  return { ticket, expiresAt: new Date(Date.now() + TICKET_TTL_SECONDS * 1000).toISOString() };
}

async function redeemTicket(ticket: string): Promise<{ userId: string; botId: string } | null> {
  if (!/^[a-f0-9]{64}$/.test(ticket)) return null;
  const value = await env.KV.get<{ userId: string; botId: string }>(ticketKey(ticket), "json");
  if (value) await env.KV.delete(ticketKey(ticket));
  return value;
}

export async function handleChatSocket(request: Request, slug: string): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const url = new URL(request.url);
  const ticket = url.searchParams.get("ticket");
  let userId: string;
  let botId: string;
  try {
    if (ticket) {
      const redeemed = await redeemTicket(ticket);
      if (!redeemed) return new Response("Unauthorized", { status: 401 });
      const bot = await findBot(redeemed.userId, slug);
      if (bot.id !== redeemed.botId) return new Response("Unauthorized", { status: 401 });
      ({ userId, botId } = { userId: redeemed.userId, botId: bot.id });
    } else {
      const session = await getSession(request.headers);
      if (!session) return new Response("Unauthorized", { status: 401 });
      userId = session.userId;
      botId = (await findBot(userId, slug)).id;
    }
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
  logEvent("info", "ws.connect", { userId, botId });
  // Forward only the upgrade itself: no cookies or tickets reach the DO.
  const forwarded = new Request(`https://bot.internal/ws`, { headers: { upgrade: "websocket" } });
  for (const h of [
    "sec-websocket-key",
    "sec-websocket-version",
    "sec-websocket-protocol",
    "sec-websocket-extensions",
  ]) {
    const v = request.headers.get(h);
    if (v) forwarded.headers.set(h, v);
  }
  const stub = await botStub(userId, botId);
  return stub.fetch(forwarded);
}
