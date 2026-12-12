import {
  DesktopView,
  generatePairingCode,
  INSTABOX_DEFAULT_API,
  instaboxSecret,
  SandboxAccount,
  INSTABOX_KEY_SECRET,
  isPairingCode,
  normalizePairingCode,
  PAIRING_CODE_TTL_MS,
  type ComputersView,
  type PairingPollResponse,
  type PairingStartRequest,
  type PairingStartResponse,
} from "@duckbot/domain";
import { ComputerService, logEvent, newDesktopId, type DesktopRelay } from "@duckbot/harness";
import { and, eq, isNull } from "drizzle-orm";
import { hubStub } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";
import { apiError, json } from "./http";

/**
 * Desktop Pairing, the relay WebSocket entry, and the Computer service for the Worker.
 * Protocol: docs/architecture/bridge-protocol.md (sections 3, 4, 9).
 *
 * D1 keeps only hashes (`desktops.public_key_hash`, `desktop_pairings.code_hash`); the public key
 * itself lives in the User's `DesktopRelay` DO, which verifies every handshake signature.
 */

export const RELAY_SOCKET_PATTERN = /^\/api\/desktops\/(dsk_[0-9a-z]{26})\/relay$/;
const PAIR_FAIL_LIMIT = 5;
const PAIR_FAIL_WINDOW_SECONDS = 600;
const POLL_AFTER_MS = 2000;

export function relayStub(userId: string): DurableObjectStub<DesktopRelay> {
  const ns = env.DesktopRelay as unknown as DurableObjectNamespace<DesktopRelay>;
  return ns.get(ns.idFromName(userId));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomId(prefix: string): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  return `${prefix}${[...crypto.getRandomValues(new Uint8Array(20))].map((b) => alphabet[b % 36]).join("")}`;
}

/** `GET /api/desktops/<id>/relay` (WebSocket upgrade). No cookies: the device key signs in. */
export async function handleRelaySocket(request: Request, desktopId: string): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return apiError("bad_request", "Expected a WebSocket upgrade");
  }
  const row = await db.select().from(schema.desktops).where(eq(schema.desktops.id, desktopId)).get();
  if (!row) return apiError("not_found", "Not found");
  if (row.revokedAt) return apiError("forbidden", "This Desktop was removed");
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  headers.set("x-duckbot-desktop", desktopId);
  headers.set("x-duckbot-user", row.userId);
  await db.update(schema.desktops).set({ lastSeenAt: new Date() }).where(eq(schema.desktops.id, desktopId)).run();
  return relayStub(row.userId).fetch(new Request(request.url, { method: "GET", headers }));
}

/** Register (or find) the Desktop for a public key. Same User + same key = same `desktopId`. */
export async function registerDesktop(
  userId: string,
  input: PairingStartRequest,
): Promise<{ desktopId: string; created: boolean }> {
  const publicKeyHash = await sha256Hex(input.publicKey);
  const existing = await db
    .select()
    .from(schema.desktops)
    .where(
      and(
        eq(schema.desktops.userId, userId),
        eq(schema.desktops.publicKeyHash, publicKeyHash),
        isNull(schema.desktops.revokedAt),
      ),
    )
    .get();
  if (existing) return { desktopId: existing.id, created: false };
  const desktopId = newDesktopId();
  await db
    .insert(schema.desktops)
    .values({ id: desktopId, userId, name: input.name, platform: input.platform, publicKeyHash })
    .run();
  await relayStub(userId).registerDevice({ userId, desktopId, ...input });
  logEvent("info", "desktop.paired", { userId, desktopId });
  return { desktopId, created: true };
}

export async function startPairing(input: PairingStartRequest): Promise<PairingStartResponse> {
  const code = generatePairingCode((n) => crypto.getRandomValues(new Uint8Array(n)));
  const pairingId = randomId("pair_");
  const expiresAt = Date.now() + PAIRING_CODE_TTL_MS;
  await db
    .insert(schema.desktopPairings)
    .values({
      id: pairingId,
      codeHash: await sha256Hex(code),
      publicKey: input.publicKey,
      name: input.name,
      platform: input.platform,
      appVersion: input.appVersion,
      expiresAt: new Date(expiresAt),
    })
    .run();
  return { pairingId, code, expiresAt, pollAfterMs: POLL_AFTER_MS };
}

export async function pollPairing(pairingId: string): Promise<PairingPollResponse | null> {
  const row = await db.select().from(schema.desktopPairings).where(eq(schema.desktopPairings.id, pairingId)).get();
  if (!row) return null;
  if (row.desktopId) return { status: "paired", desktopId: row.desktopId };
  if (row.expiresAt.getTime() <= Date.now()) return { status: "expired" };
  return { status: "pending" };
}

function pairingError(code: "invalid_code" | "expired_code" | "rate_limited", message: string): Response {
  const status = code === "invalid_code" ? 400 : code === "expired_code" ? 410 : 429;
  return json({ error: { code, message } }, status);
}

/** Web confirms the code the Desktop shows. 5 wrong codes per User in 10 minutes. */
export async function confirmPairing(userId: string, rawCode: string): Promise<Response> {
  const failKey = `pair-fail:${userId}`;
  const fails = Number((await env.KV.get(failKey)) ?? "0");
  if (fails >= PAIR_FAIL_LIMIT) return pairingError("rate_limited", "Too many tries. Wait 10 minutes.");
  const fail = async () => {
    await env.KV.put(failKey, String(fails + 1), { expirationTtl: PAIR_FAIL_WINDOW_SECONDS });
    return pairingError("invalid_code", "This code is not valid");
  };
  if (!isPairingCode(rawCode)) return fail();
  const code = normalizePairingCode(rawCode);
  const row = await db
    .select()
    .from(schema.desktopPairings)
    .where(eq(schema.desktopPairings.codeHash, await sha256Hex(code)))
    .get();
  if (!row || row.confirmedAt) return fail();
  if (row.expiresAt.getTime() <= Date.now()) return pairingError("expired_code", "This code expired");
  const { desktopId } = await registerDesktop(userId, {
    publicKey: row.publicKey,
    name: row.name,
    platform: row.platform,
    appVersion: row.appVersion,
  });
  await db
    .update(schema.desktopPairings)
    .set({ userId, desktopId, confirmedAt: new Date() })
    .where(eq(schema.desktopPairings.id, row.id))
    .run();
  const desktop = await relayStub(userId).getDesktop(desktopId);
  return json({ desktop: DesktopView.parse(desktop) });
}

/** The User's own Desktop row (404 for another User's id). */
export async function ownDesktop(userId: string, desktopId: string) {
  const row = await db
    .select()
    .from(schema.desktops)
    .where(and(eq(schema.desktops.id, desktopId), eq(schema.desktops.userId, userId)))
    .get();
  return row && !row.revokedAt ? row : null;
}

export async function revokeDesktop(userId: string, desktopId: string): Promise<boolean> {
  const row = await ownDesktop(userId, desktopId);
  if (!row) return false;
  await db.update(schema.desktops).set({ revokedAt: new Date() }).where(eq(schema.desktops.id, desktopId)).run();
  await relayStub(userId).revoke(desktopId);
  logEvent("info", "desktop.revoked", { userId, desktopId });
  return true;
}

export function computerService(userId: string, account = "PRIMARY"): ComputerService {
  const baseUrl = (env.INSTABOX_API_URL || INSTABOX_DEFAULT_API).replace(/\/$/, "");
  return new ComputerService({
    account,
    db: env.DB,
    kv: env.KV,
    userId,
    baseUrl,
    apiKey: async () => {
      const hub = await hubStub(userId);
      return hub.resolveSecretValue(instaboxSecret(account), `${baseUrl}/v1/machines`).catch(() => null);
    },
  });
}

export async function computersView(userId: string, refresh = false): Promise<ComputersView> {
  const [desktops, computer] = await Promise.all([
    relayStub(userId).listDesktops(),
    computerService(userId).view(refresh),
  ]);
  const keys = await (await hubStub(userId)).listSecrets();
  const accounts = keys
    .filter((k) => k.kind === "instabox-key" && k.name.startsWith(INSTABOX_KEY_SECRET + "_"))
    .map((k) => k.name.slice(INSTABOX_KEY_SECRET.length + 1))
    .filter((a) => a !== "PRIMARY" && SandboxAccount.safeParse(a).success);
  const extras = await Promise.all(accounts.map((a) => computerService(userId, a).view(refresh)));
  return { desktops: desktops.map((d) => DesktopView.parse(d)), computer, sandboxes: [computer, ...extras] };
}
