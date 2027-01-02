import {
  availableCapabilities,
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
import {
  ComputerService,
  freeColor,
  logEvent,
  newDesktopId,
  savedComputers,
  visibleAgents,
  type DesktopRelay,
} from "@duckbot/harness";
import { and, eq, gt, isNull } from "drizzle-orm";
import { isAccountStopped } from "./account-deletion";
import { hubStub } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";
import { syntheticScreen } from "./screen";
import { sha256Hex } from "./hash";
import { apiError, json } from "./http";

/**
 * Desktop Pairing, the relay WebSocket entry, and the Computer service for the Worker.
 * Protocol: docs/architecture/bridge-protocol.md (sections 3, 4, 9).
 *
 * D1 keeps only hashes (`desktops.public_key_hash`, `desktop_pairings.code_hash`); the public key
 * itself lives in the User's `DesktopRelay` DO, which verifies every handshake signature.
 */

export const RELAY_SOCKET_PATTERN = /^\/api\/desktops\/(dsk_[0-9a-z]{26})\/relay$/;
const POLL_AFTER_MS = 2000;

export function relayStub(userId: string): DurableObjectStub<DesktopRelay> {
  const ns = env.DesktopRelay as unknown as DurableObjectNamespace<DesktopRelay>;
  return ns.get(ns.idFromName(userId));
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
  if (row.revokedAt || (await isAccountStopped(row.userId))) return apiError("forbidden", "This Desktop was removed");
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
  const find = () =>
    db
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
  const existing = await find();
  if (existing) return { desktopId: existing.id, created: false };
  const desktopId = newDesktopId();
  const added = await env.DB.prepare(
    `INSERT INTO desktops (id, user_id, name, platform, public_key_hash, color) SELECT ?1, ?2, ?3, ?4, ?5, ${freeColor("?2")}
     WHERE NOT EXISTS (SELECT 1 FROM desktops WHERE user_id = ?2 AND public_key_hash = ?5 AND revoked_at IS NULL)`,
  )
    .bind(desktopId, userId, input.name, input.platform, publicKeyHash)
    .run();
  // The same Desktop came two times at once. Without this, the second row keeps a color that nobody sees.
  const first = added.meta.changes === 0 ? await find() : null;
  if (first) return { desktopId: first.id, created: false };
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

/** Web confirms the code the Desktop shows. 5 wrong codes per User in 10 minutes. */
export async function confirmPairing(userId: string, rawCode: string): Promise<Response> {
  const relay = relayStub(userId);
  const attempt = await relay.startPairingTry();
  if (!attempt.ok) {
    const minutes = Math.ceil(attempt.waitMs / 60_000);
    return apiError("rate_limited", `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, {
      retryAfterSeconds: Math.ceil(attempt.waitMs / 1000),
    });
  }
  const fail = () => apiError("invalid_code", "This code is not valid");
  if (!isPairingCode(rawCode)) return fail();
  const code = normalizePairingCode(rawCode);
  const table = schema.desktopPairings;
  const hash = await sha256Hex(code);
  const now = new Date();
  // Claim once before registration, even when two different Users confirm at the same time.
  const row = await db
    .update(table)
    .set({ userId, confirmedAt: now })
    .where(and(eq(table.codeHash, hash), isNull(table.confirmedAt), gt(table.expiresAt, now)))
    .returning()
    .get();
  if (!row) {
    const expired = await db.select({ confirmed: table.confirmedAt }).from(table).where(eq(table.codeHash, hash)).get();
    if (!expired || expired.confirmed) return fail();
    await relay.forgetPairingTry(attempt.id);
    return apiError("expired_code", "This code expired");
  }
  await relay.forgetPairingTry(attempt.id);
  const { desktopId } = await registerDesktop(userId, {
    publicKey: row.publicKey,
    name: row.name,
    platform: row.platform,
    appVersion: row.appVersion,
  });
  await db.update(schema.desktopPairings).set({ desktopId }).where(eq(schema.desktopPairings.id, row.id)).run();
  const desktop = await desktopView(userId, desktopId);
  return desktop ? json({ desktop }) : apiError("not_found", "Not found");
}

/**
 * The account has the list, the names, and the colors. The relay has the live state. The relay is first: a Desktop that
 * pairs between the two reads is then only absent until the next read.
 */
export async function desktopViews(userId: string): Promise<DesktopView[]> {
  const live = await relayStub(userId).listDesktops();
  const saved = await savedComputers(env.DB, userId);
  return live.flatMap((desktop) => {
    // If the relay did not answer when the User removed a Desktop, it still has it.
    const own = saved.get(desktop.id);
    if (!own) return [];
    const capabilities = availableCapabilities(desktop.capabilities, env.DISABLED_COMPUTER_CAPABILITIES);
    return [
      DesktopView.parse({ ...desktop, ...own, ...visibleAgents(desktop.agents, own.removedAgents), capabilities }),
    ];
  });
}

export async function desktopView(userId: string, desktopId: string): Promise<DesktopView | undefined> {
  return (await desktopViews(userId)).find((d) => d.id === desktopId);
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

/** ID and name of each paired Desktop, without a call to the relay. */
export async function pairedDesktops(userId: string): Promise<Array<{ id: string; name: string }>> {
  return db
    .select({ id: schema.desktops.id, name: schema.desktops.name })
    .from(schema.desktops)
    .where(and(eq(schema.desktops.userId, userId), isNull(schema.desktops.revokedAt)))
    .all();
}

/** Safe to repeat: if the relay did not answer the first time, the next request closes the live socket. */
export async function revokeDesktop(userId: string, desktopId: string): Promise<boolean> {
  const own = and(eq(schema.desktops.id, desktopId), eq(schema.desktops.userId, userId));
  const row = await db.select().from(schema.desktops).where(own).get();
  if (!row) return false;
  if (!row.revokedAt) await db.update(schema.desktops).set({ revokedAt: new Date() }).where(own).run();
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
  // First, because it gives each Computer without a color its color.
  const desktops = await desktopViews(userId);
  const computer = await computerService(userId).view(refresh);
  const keys = await (await hubStub(userId)).listSecrets();
  const accounts = keys
    .filter((k) => k.kind === "instabox-key" && k.name.startsWith(INSTABOX_KEY_SECRET + "_"))
    .map((k) => k.name.slice(INSTABOX_KEY_SECRET.length + 1))
    .filter((a) => a !== "PRIMARY" && SandboxAccount.safeParse(a).success);
  const extras = await Promise.all(accounts.map((a) => computerService(userId, a).view(refresh)));
  const sandboxes = [computer, ...extras];
  if (syntheticScreen())
    for (const box of sandboxes) {
      if (box.hasKey && box.computer && box.status === "running")
        box.capabilities = {
          ...box.capabilities,
          screenView: true,
          screenInput: availableCapabilities({ screenInput: true }, env.DISABLED_COMPUTER_CAPABILITIES).screenInput,
        };
    }
  return { desktops, computer, sandboxes, cliReleased: env.DUCKBOT_CLI_RELEASED === "on" };
}
