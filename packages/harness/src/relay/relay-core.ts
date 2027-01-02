import {
  AgentsDetectResult,
  BRIDGE_COMMAND_DEADLINE_MS,
  BRIDGE_HEARTBEAT_MS,
  BRIDGE_HELLO_TIMEOUT_MS,
  BRIDGE_MAX_FRAME_BYTES,
  BRIDGE_PRESENCE_STALE_MS,
  BRIDGE_SUPPORTED_PROTOCOLS,
  BridgeCloseCode,
  BridgeCommandResults,
  BridgeCommandPayloads,
  type CodingAgent,
  BridgeEventFrame,
  BridgeEventPayloads,
  BridgeResultFrame,
  bridgeChallengeMessage,
  FoldersChangedPayload,
  FolderRequest,
  type DesktopFolderAction,
  HelloAuth,
  PresenceUpdatePayload,
  ProjectsListResult,
  SessionDonePayload,
  SessionEventPayload,
  SessionPermissionPayload,
  UsageSnapshotPayload,
  BridgeCommandName,
  BridgeReservedCommand,
  type BridgeVersion,
  type BridgeError,
  type CodingAgentUsageSnapshot,
  type DesktopPresence,
  type DesktopView,
  type DetectedAgent,
  type AllowedFolder,
} from "@duckbot/domain";
import { errorFields, logEvent } from "../observability/log";

/**
 * Bridge relay logic (docs/architecture/bridge-protocol.md), independent of the Workers runtime
 * so Vitest can drive it with the fake daemon. `DesktopRelay` (the DO) wraps it with the
 * hibernatable WebSocket API. One instance per User; one socket per paired Desktop.
 */

export interface RelaySocketAttachment {
  desktopId: string;
  nonce: string;
  authed: boolean;
  deskConnection?: string;
  deskSession?: string;
  protocol?: BridgeVersion;
  capabilities?: DesktopView["capabilities"];
  connectedAt: number;
}

export interface RelaySocket {
  send(text: string): void;
  close(code: number, reason: string): void;
  attachment(): RelaySocketAttachment | null;
  setAttachment(value: RelaySocketAttachment): void;
}

export interface SqlPort {
  exec(query: string, ...bindings: unknown[]): { toArray(): Array<Record<string, unknown>> };
}

/** What the relay forwards to the Bot that owns a Run. */
export interface RelayRunEvent {
  name: "session.event" | "session.permission" | "session.done";
  desktopId: string;
  payload: unknown;
  /** True when the relay made this event (Desktop gone, revoked). */
  synthetic?: boolean;
}

export interface RelayPorts {
  sql: SqlPort;
  sockets(): RelaySocket[];
  /** Last auto-response ping time of a socket (hibernation API), or null. */
  lastPing(socket: RelaySocket): number | null;
  now(): number;
  deliverToBot(botName: string, event: RelayRunEvent): Promise<void>;
  recordUsage(snapshot: CodingAgentUsageSnapshot): Promise<void>;
  saveDevice(desktopId: string, name?: string, platform?: DesktopView["platform"]): Promise<void>;
  /** A Desktop came online: Bots run Catch-up (Missed Runs). */
  onDesktopOnline(botNames: string[]): Promise<void>;
  verify(publicKeyB64: string, message: string, signatureB64: string): Promise<boolean>;
  randomNonce(): string;
}

export type RelayResult = { ok: true; payload: unknown } | { ok: false; error: BridgeError };

interface Pending {
  resolve: (r: RelayResult) => void;
  timer: ReturnType<typeof setTimeout>;
  desktopId: string;
}

interface DeviceRow {
  desktop_id: string;
  public_key: string;
  name: string;
  platform: string;
  app_version: string | null;
  paired_at: number;
  revoked_at: number | null;
  last_seen_at: number | null;
  presence: string | null;
  presence_at: number | null;
  folders: string | null;
  folders_at: number | null;
  agents: string | null;
  agents_at: number | null;
}

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS request_support (desktop_id TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS folder_requests (desktop_id TEXT PRIMARY KEY, id TEXT UNIQUE, request TEXT, failed INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS folder_support (desktop_id TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS removed_folders (desktop_id TEXT, path TEXT, PRIMARY KEY(desktop_id,path))`,
  `CREATE TABLE IF NOT EXISTS run_agents (run_id TEXT PRIMARY KEY, agent TEXT)`,
  `CREATE TABLE IF NOT EXISTS run_folders (run_id TEXT PRIMARY KEY, path TEXT)`,
  `CREATE TABLE IF NOT EXISTS devices (
    desktop_id TEXT PRIMARY KEY, public_key TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL,
    app_version TEXT, paired_at INTEGER NOT NULL, revoked_at INTEGER, last_seen_at INTEGER,
    presence TEXT, presence_at INTEGER, folders TEXT, folders_at INTEGER, agents TEXT, agents_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY, desktop_id TEXT NOT NULL, bot_name TEXT NOT NULL,
    started_at INTEGER NOT NULL, ended_at INTEGER)`,
  `CREATE TRIGGER IF NOT EXISTS release_run_agent AFTER UPDATE OF ended_at ON runs WHEN NEW.ended_at IS NOT NULL BEGIN DELETE FROM run_agents WHERE run_id=NEW.run_id; END`,
  `CREATE TRIGGER IF NOT EXISTS release_run_folder AFTER UPDATE OF ended_at ON runs WHEN NEW.ended_at IS NOT NULL BEGIN DELETE FROM run_folders WHERE run_id=NEW.run_id; END`,
  `CREATE TRIGGER IF NOT EXISTS forget_run_agent AFTER DELETE ON runs BEGIN DELETE FROM run_agents WHERE run_id=OLD.run_id; END`,
  `CREATE TRIGGER IF NOT EXISTS forget_run_folder AFTER DELETE ON runs BEGIN DELETE FROM run_folders WHERE run_id=OLD.run_id; END`,
  `CREATE TABLE IF NOT EXISTS bots (bot_name TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS pairing_tries (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL)`,
];

/** 5 wrong Pairing codes per User in 10 minutes (bridge-protocol.md section 3.3). */
const PAIRING_TRIES = 5;
const PAIRING_WINDOW_MS = 10 * 60_000;

/** One counted try, or the time until the User can try again. */
export type PairingTry = { ok: true; id: number } | { ok: false; waitMs: number };

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Ed25519 verification with WebCrypto (Workers and Node). */
export async function verifyEd25519(publicKeyB64: string, message: string, signatureB64: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", base64UrlToBytes(publicKeyB64), { name: "Ed25519" }, false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      base64UrlToBytes(signatureB64),
      new TextEncoder().encode(message),
    );
  } catch {
    return false;
  }
}

export function randomNonce(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function newDesktopId(): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  return `dsk_${[...bytes].map((b) => alphabet[b % 36]).join("")}`;
}

function usesFolder(path: string, root: string) {
  return path === root || path.startsWith(root + "/") || path.startsWith(root + "\\");
}

export class RelayCore {
  private readonly pending = new Map<string, Pending>();
  private seq = 0;

  constructor(private readonly p: RelayPorts) {
    for (const m of MIGRATIONS) p.sql.exec(m);
    // Reply handlers do not survive a relay restart. Never replay an interrupted command.
    for (const row of p.sql.exec("SELECT desktop_id,agents FROM devices WHERE agents LIKE '%updating%'").toArray()) {
      const agents = JSON.parse(String(row.agents)) as DetectedAgent[];
      for (const item of agents) if (item.updateState === "updating") item.updateState = "failed";
      this.saveAgents(String(row.desktop_id), agents);
    }
  }

  // ------------------------------------------------------------------ devices

  private device(desktopId: string): DeviceRow | null {
    return (
      (this.p.sql.exec("SELECT * FROM devices WHERE desktop_id = ?", desktopId).toArray()[0] as unknown as DeviceRow) ??
      null
    );
  }

  registerDevice(input: { desktopId: string; publicKey: string; name: string; platform: string; appVersion: string }) {
    const existing = this.device(input.desktopId);
    if (existing) {
      this.p.sql.exec(
        "UPDATE devices SET name = ?, app_version = ?, revoked_at = NULL WHERE desktop_id = ?",
        input.name,
        input.appVersion,
        input.desktopId,
      );
    } else {
      this.p.sql.exec(
        "INSERT INTO devices (desktop_id, public_key, name, platform, app_version, paired_at) VALUES (?, ?, ?, ?, ?, ?)",
        input.desktopId,
        input.publicKey,
        input.name,
        input.platform,
        input.appVersion,
        this.p.now(),
      );
    }
    logEvent("info", "relay.paired", { kind: input.platform });
  }

  /** Desktop id already paired with this public key (automatic Pairing is idempotent). */
  deviceByKey(publicKey: string): string | null {
    const row = this.p.sql
      .exec("SELECT desktop_id FROM devices WHERE public_key = ? AND revoked_at IS NULL", publicKey)
      .toArray()[0];
    return (row?.desktop_id as string | undefined) ?? null;
  }

  /** Counts the try before the code check, so two requests at the same time cannot pass the limit. */
  startPairingTry(): PairingTry {
    const now = this.p.now();
    this.p.sql.exec("DELETE FROM pairing_tries WHERE at <= ?", now - PAIRING_WINDOW_MS);
    const tries = this.p.sql.exec("SELECT at FROM pairing_tries ORDER BY id DESC").toArray();
    const oldest = tries[PAIRING_TRIES - 1];
    if (oldest) return { ok: false, waitMs: Number(oldest.at) + PAIRING_WINDOW_MS - now };
    this.p.sql.exec("INSERT INTO pairing_tries (at) VALUES (?)", now);
    return { ok: true, id: Number(this.p.sql.exec("SELECT MAX(id) AS id FROM pairing_tries").toArray()[0]!.id) };
  }

  /** The code was correct or expired: this try does not count. */
  forgetPairingTry(id: number): void {
    this.p.sql.exec("DELETE FROM pairing_tries WHERE id = ?", id);
  }

  isRevoked(desktopId: string): boolean | null {
    const d = this.device(desktopId);
    return d ? d.revoked_at !== null : null;
  }

  private socketsOf(desktopId: string, authedOnly = true): RelaySocket[] {
    return this.p.sockets().filter((s) => {
      const a = s.attachment();
      return a?.desktopId === desktopId && (!authedOnly || a.authed);
    });
  }

  /** The signed-in Desk request binds its session to this connection of the same User. */
  watchDesk(connection: string, session: string): boolean {
    for (const socket of this.p.sockets()) {
      const a = socket.attachment();
      if (!a?.authed || a.deskConnection !== connection || this.isRevoked(a.desktopId) !== false) continue;
      if (a.deskSession !== session) socket.setAttachment({ ...a, deskSession: session });
      return true;
    }
    return false;
  }

  deskSessions(): string[] {
    return this.p.sockets().flatMap((socket) => {
      const a = socket.attachment();
      return a?.authed && a.deskSession && this.presenceOf(a.desktopId) === "online" ? [a.deskSession] : [];
    });
  }

  sendDesk(deskItemId: string, itemKind: string): void {
    for (const socket of this.p.sockets()) {
      const a = socket.attachment();
      if (!a?.authed || !a.deskSession || this.isRevoked(a.desktopId) !== false) continue;
      try {
        socket.send(JSON.stringify({ v: a.protocol, kind: "desk", deskItemId, itemKind }));
      } catch {
        // A closed Desktop checks Desk when it connects again. Continue with the other devices.
      }
    }
  }

  presenceOf(desktopId: string): DesktopPresence {
    const d = this.device(desktopId);
    if (!d || d.revoked_at !== null) return "offline";
    if (d.presence === "asleep") return "asleep";
    const socket = this.socketsOf(desktopId)[0];
    if (!socket) return "offline";
    const last = Math.max(this.p.lastPing(socket) ?? 0, d.last_seen_at ?? 0, socket.attachment()?.connectedAt ?? 0);
    return this.p.now() - last < BRIDGE_PRESENCE_STALE_MS ? "online" : "offline";
  }

  private activeRunCount(desktopId: string): number {
    return Number(
      this.p.sql
        .exec("SELECT COUNT(*) AS n FROM runs WHERE desktop_id = ? AND ended_at IS NULL", desktopId)
        .toArray()[0]?.n ?? 0,
    );
  }

  private toView(d: DeviceRow): DesktopView {
    const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
    // The runtime answers the pings, so `last_seen_at` can be older than the last ping.
    const sockets = this.socketsOf(d.desktop_id);
    const pings = sockets.map((s) => this.p.lastPing(s) ?? 0);
    const lastSeen = Math.max(d.last_seen_at ?? 0, ...pings) || null;
    const parse = <T>(json: string | null, fallback: T): T => {
      try {
        return json ? (JSON.parse(json) as T) : fallback;
      } catch {
        return fallback;
      }
    };
    const removed = this.removed(d.desktop_id);
    const connection = sockets[0]?.attachment();
    const protocol = connection ? (connection.protocol ?? 1) : undefined;
    return {
      id: d.desktop_id,
      name: d.name,
      platform: d.platform as DesktopView["platform"],
      protocol,
      capabilities: protocol === 2 ? connection?.capabilities : undefined,
      appVersion: d.app_version,
      presence: this.presenceOf(d.desktop_id),
      pairedAt: new Date(d.paired_at).toISOString(),
      // A delayed close or ping must not move the start of sleep.
      lastSeenAt: iso(d.presence === "asleep" ? d.presence_at : lastSeen),
      canRequestFolder:
        protocol !== 1 &&
        this.p.sql.exec("SELECT 1 FROM request_support WHERE desktop_id=?", d.desktop_id).toArray().length > 0,
      folderRequest: this.folderRequest(d.desktop_id),
      canRemoveFolder: protocol !== 1 && this.supportsRemoval(d.desktop_id),
      folders: parse<AllowedFolder[]>(d.folders, []).filter(
        (f) => !removed.includes(f.path) && (!f.inheritedFrom || !removed.includes(f.inheritedFrom)),
      ),
      foldersUpdatedAt: iso(d.folders_at),
      agents: parse<DetectedAgent[]>(d.agents, []),
      agentsCheckedAt: iso(d.agents_at),
      activeRuns: this.activeRunCount(d.desktop_id),
    };
  }

  listDesktops(): DesktopView[] {
    return (
      this.p.sql
        .exec("SELECT * FROM devices WHERE revoked_at IS NULL ORDER BY paired_at")
        .toArray() as unknown as DeviceRow[]
    ).map((d) => this.toView(d));
  }

  getDesktop(desktopId: string): DesktopView | null {
    const d = this.device(desktopId);
    return d && d.revoked_at === null ? this.toView(d) : null;
  }

  /** First online Desktop (Phase 1 picks one when the Bot did not name it). */
  pickDesktop(): string | null {
    return this.listDesktops().find((d) => d.presence === "online")?.id ?? null;
  }

  /** Unpair: drop the socket now and refuse every reconnect (4403). Active Runs stop. */
  async revoke(desktopId: string): Promise<boolean> {
    const d = this.device(desktopId);
    if (!d || d.revoked_at !== null) return false;
    this.p.sql.exec(
      "UPDATE devices SET revoked_at = ?, agents=NULL, agents_at=NULL WHERE desktop_id = ?",
      this.p.now(),
      desktopId,
    );
    this.p.sql.exec("DELETE FROM removed_folders WHERE desktop_id=?", desktopId);
    this.p.sql.exec("DELETE FROM folder_support WHERE desktop_id=?", desktopId);
    this.p.sql.exec("DELETE FROM request_support WHERE desktop_id=?", desktopId);
    this.p.sql.exec("DELETE FROM folder_requests WHERE desktop_id=?", desktopId);
    for (const s of this.socketsOf(desktopId, false)) {
      try {
        s.send(JSON.stringify({ v: s.attachment()?.protocol ?? 1, kind: "revoked" }));
        s.close(BridgeCloseCode.revoked, "revoked");
      } catch {
        // already closed
      }
    }
    await this.failRuns(desktopId, null, "revoked");
    logEvent("warn", "relay.revoked", {});
    return true;
  }

  rememberBot(botName: string): void {
    this.p.sql.exec("INSERT OR IGNORE INTO bots (bot_name) VALUES (?)", botName);
  }

  // ------------------------------------------------------------------ sockets

  onOpen(socket: RelaySocket, desktopId: string): void {
    const nonce = this.p.randomNonce();
    socket.setAttachment({ desktopId, nonce, authed: false, connectedAt: this.p.now() });
    socket.send(
      JSON.stringify({
        v: 1,
        kind: "hello.challenge",
        nonce,
        serverTime: this.p.now(),
        protocols: [...BRIDGE_SUPPORTED_PROTOCOLS],
      }),
    );
  }

  async onMessage(socket: RelaySocket, data: string | ArrayBuffer): Promise<void> {
    const att = socket.attachment();
    if (!att) return;
    if (typeof data !== "string" || data.length > BRIDGE_MAX_FRAME_BYTES) {
      if (!att.authed) socket.close(BridgeCloseCode.badHello, "bad_hello");
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      if (!att.authed) socket.close(BridgeCloseCode.badHello, "bad_hello");
      return;
    }
    if (!att.authed) {
      if (!att.nonce) return;
      return this.onHello(socket, att, raw);
    }
    // A frame that was on its way when the User removed this Desktop.
    if (this.isRevoked(att.desktopId) !== false) return socket.close(BridgeCloseCode.revoked, "revoked");

    const kind = (raw as { kind?: unknown })?.kind;
    if (kind === "ping" && (raw as { v?: unknown }).v === 1) {
      socket.send(JSON.stringify({ v: 1, kind: "pong" }));
      this.touch(att.desktopId);
      return;
    }
    if ((raw as { v?: unknown })?.v !== (att.protocol ?? 1)) return;
    if (kind === "result") {
      const parsed = BridgeResultFrame.safeParse(raw);
      if (!parsed.success) return;
      const pending = this.pending.get(parsed.data.id);
      if (!pending || pending.desktopId !== att.desktopId) return;
      clearTimeout(pending.timer);
      this.pending.delete(parsed.data.id);
      pending.resolve(
        parsed.data.ok ? { ok: true, payload: parsed.data.payload } : { ok: false, error: parsed.data.error },
      );
      return;
    }
    if (kind === "event") {
      const parsed = BridgeEventFrame.safeParse(raw);
      if (parsed.success) await this.onEvent(att.desktopId, parsed.data.name, parsed.data.payload, parsed.data.at);
    }
  }

  private touch(desktopId: string, at = this.p.now()): void {
    this.p.sql.exec("UPDATE devices SET last_seen_at = ? WHERE desktop_id = ?", at, desktopId);
  }

  private async onHello(socket: RelaySocket, att: RelaySocketAttachment, raw: unknown): Promise<void> {
    if (this.p.now() - att.connectedAt > BRIDGE_HELLO_TIMEOUT_MS) {
      socket.close(BridgeCloseCode.badHello, "bad_hello");
      return;
    }
    if ((raw as { kind?: unknown })?.kind !== "hello.auth") return;
    const offered = (raw as { protocol?: unknown }).protocol;
    if (typeof offered === "number" && !(BRIDGE_SUPPORTED_PROTOCOLS as readonly number[]).includes(offered)) {
      return socket.close(BridgeCloseCode.unsupportedProtocol, "unsupported_protocol");
    }
    const parsed = HelloAuth.safeParse(raw);
    if (!parsed.success || parsed.data.desktopId !== att.desktopId) {
      socket.close(BridgeCloseCode.badHello, "bad_hello");
      return;
    }
    const hello = parsed.data;
    if (hello.v !== hello.protocol) return socket.close(BridgeCloseCode.badHello, "bad_hello");
    const device = this.device(att.desktopId);
    if (!device || device.revoked_at !== null) {
      socket.close(BridgeCloseCode.revoked, "revoked");
      return;
    }
    // One attempt per nonce.
    const nonce = att.nonce;
    socket.setAttachment({ ...att, nonce: "" });
    if (
      !nonce ||
      !(await this.p.verify(device.public_key, bridgeChallengeMessage(att.desktopId, nonce, hello.v), hello.signature))
    ) {
      logEvent("warn", "relay.bad_signature", {});
      socket.close(BridgeCloseCode.badSignature, "bad_signature");
      return;
    }
    // The User can remove this Desktop during the signature check.
    if (this.isRevoked(att.desktopId) !== false) return socket.close(BridgeCloseCode.revoked, "revoked");
    for (const other of this.socketsOf(att.desktopId)) {
      if (other !== socket) {
        // Ignore frames still in transit on the previous connection.
        other.setAttachment({ ...other.attachment()!, authed: false });
        other.close(BridgeCloseCode.replaced, "replaced");
      }
    }
    const deskConnection = crypto.randomUUID();
    socket.setAttachment({
      ...att,
      nonce: "",
      deskConnection,
      authed: true,
      protocol: hello.v,
      capabilities: hello.capabilities,
    });
    const now = this.p.now();
    this.p.sql.exec(
      "UPDATE devices SET last_seen_at = ?, presence = 'online', presence_at = ?, app_version = ?, name = COALESCE(?, name), platform = COALESCE(?, platform) WHERE desktop_id = ?",
      now,
      now,
      hello.appVersion,
      hello.name ?? null,
      hello.platform ?? null,
      att.desktopId,
    );
    socket.send(
      JSON.stringify({
        v: hello.v,
        kind: "hello.ok",
        deskConnection,
        desktopId: att.desktopId,
        heartbeatMs: BRIDGE_HEARTBEAT_MS,
        maxFrameBytes: BRIDGE_MAX_FRAME_BYTES,
      }),
    );
    if (hello.v === 1) this.p.sql.exec("DELETE FROM folder_support WHERE desktop_id=?", att.desktopId);
    else for (const path of this.removed(att.desktopId)) this.sendRemoval(att.desktopId, path);
    if (hello.v === 1) this.p.sql.exec("DELETE FROM request_support WHERE desktop_id=?", att.desktopId);
    else this.showRequest(att.desktopId);
    logEvent("info", "relay.online", { count: hello.activeRuns.length });
    // Without a wait: a Run that starts now is not in `activeRuns`.
    if (hello.name || hello.platform) void this.p.saveDevice(att.desktopId, hello.name, hello.platform);
    // Runs this relay thinks are active but the daemon does not: they ended while offline.
    await this.failRuns(att.desktopId, new Set(hello.activeRuns), "offline");
    // Runs that ended here while this Desktop was offline (a stop, or a deleted Bot): stop them.
    for (const runId of hello.activeRuns) {
      const known =
        this.p.sql.exec("SELECT 1 FROM runs WHERE run_id = ? AND ended_at IS NULL", runId).toArray().length > 0;
      if (!known) void this.command(att.desktopId, "session.cancel", { runId, reason: "revoked" });
    }
    void this.command(att.desktopId, "projects.list", {}).then((r) => {
      if (r.ok) this.storeFolders(att.desktopId, r.payload);
    });
    // Coding Agents installed on this Desktop (Settings > Computers shows them without a manual check).
    this.resumeUpdates(att.desktopId);
    void this.detect(att.desktopId).catch(() => undefined);
    const bots = this.p.sql
      .exec("SELECT bot_name FROM bots")
      .toArray()
      .map((r) => String(r.bot_name));
    if (bots.length > 0) {
      await this.p
        .onDesktopOnline(bots)
        .catch((error: unknown) => logEvent("warn", "relay.catch_up_failed", errorFields(error)));
    }
  }

  async onClose(socket: RelaySocket): Promise<void> {
    const att = socket.attachment();
    if (!att?.authed) return;
    if (this.socketsOf(att.desktopId).some((s) => s !== socket)) return;
    // After a network loss, the close can come much later than the last ping.
    const ping = this.p.lastPing(socket);
    const last = Math.max(ping ?? 0, this.device(att.desktopId)?.last_seen_at ?? 0, att.connectedAt);
    this.touch(att.desktopId, this.p.now() - last >= BRIDGE_PRESENCE_STALE_MS ? last : undefined);
    for (const [id, p] of this.pending) {
      if (p.desktopId !== att.desktopId) continue;
      clearTimeout(p.timer);
      this.pending.delete(id);
      p.resolve({ ok: false, error: { code: "offline", message: "The Desktop went offline" } });
    }
    logEvent("info", "relay.offline", {});
  }

  private folderRequest(desktopId: string) {
    const row = this.p.sql
      .exec("SELECT request,failed FROM folder_requests WHERE desktop_id=?", desktopId)
      .toArray()[0];
    if (!row) return undefined;
    const request = FolderRequest.parse(JSON.parse(String(row.request)));
    return { ...request, expired: this.p.now() >= request.createdAt + 86_400_000, failed: !!row.failed };
  }

  changeFolder(desktopId: string, input: DesktopFolderAction) {
    if (input.action === "remove") return this.removeFolder(desktopId, input.path, input.updatedAt);
    const desktop = this.getDesktop(desktopId);
    if (!desktop) return false;
    const pending = desktop.folderRequest;
    if (input.action === "cancel") {
      if (pending?.id !== input.id) return false;
      this.p.sql.exec("DELETE FROM folder_requests WHERE desktop_id=?", desktopId);
      void this.command(desktopId, "folders.request", { action: "cancel", desktopId, id: input.id });
      return true;
    }
    if (!desktop.canRequestFolder || (pending && !pending.expired && !pending.failed)) return false;
    const request = { id: crypto.randomUUID(), path: input.path, surface: input.surface, createdAt: this.p.now() };
    this.p.sql.exec(
      "INSERT OR REPLACE INTO folder_requests(desktop_id,id,request) VALUES(?,?,?)",
      desktopId,
      request.id,
      JSON.stringify(request),
    );
    this.showRequest(desktopId);
    return true;
  }

  private showRequest(desktopId: string) {
    const pending = this.folderRequest(desktopId);
    if (!pending || pending.expired || pending.failed) return;
    const request = FolderRequest.parse(pending);
    void this.command(desktopId, "folders.request", { action: "show", desktopId, ...request }).then((r) => {
      if (!r.ok && r.error.code !== "offline" && r.error.code !== "timeout")
        this.p.sql.exec("UPDATE folder_requests SET failed=1 WHERE desktop_id=? AND id=?", desktopId, request.id);
    });
  }

  private supportsRemoval(id: string) {
    return this.p.sql.exec("SELECT 1 FROM folder_support WHERE desktop_id=?", id).toArray().length > 0;
  }

  private removed(id: string) {
    return this.p.sql
      .exec("SELECT path FROM removed_folders WHERE desktop_id=?", id)
      .toArray()
      .map((row) => String(row.path));
  }

  // No await between the Run check and the durable block. startSession reserves its folder the same way.
  removeFolder(id: string, path: string, updatedAt: number) {
    const desktop = this.getDesktop(id);
    if (
      !desktop?.canRemoveFolder ||
      !desktop.folders.some((f) => f.path === path) ||
      this.device(id)?.folders_at !== updatedAt
    )
      return false;
    const active = this.p.sql
      .exec(
        "SELECT f.path FROM runs r LEFT JOIN run_folders f ON f.run_id=r.run_id WHERE r.desktop_id=? AND r.ended_at IS NULL",
        id,
      )
      .toArray();
    if (active.some((row) => typeof row.path !== "string" || usesFolder(row.path, path))) return false;
    this.p.sql.exec("INSERT INTO removed_folders VALUES (?,?)", id, path);
    this.sendRemoval(id, path);
    return true;
  }

  private sendRemoval(id: string, path: string) {
    void this.command(id, "folders.remove", { path }).then((r) => {
      if (r.ok) this.storeFolders(id, r.payload);
    });
  }

  private storeFolders(desktopId: string, payload: unknown): void {
    const parsed = ProjectsListResult.safeParse(payload);
    if (!parsed.success || parsed.data.updatedAt < (this.device(desktopId)?.folders_at ?? 0)) return;
    if (parsed.data.canRequest && this.socketsOf(desktopId)[0]?.attachment()?.protocol === 2)
      this.p.sql.exec("INSERT OR IGNORE INTO request_support VALUES (?)", desktopId);
    if (parsed.data.canRemove && this.socketsOf(desktopId)[0]?.attachment()?.protocol === 2)
      this.p.sql.exec("INSERT OR IGNORE INTO folder_support VALUES (?)", desktopId);
    for (const path of this.removed(desktopId)) {
      if (!parsed.data.folders.some((f) => f.path === path))
        this.p.sql.exec("DELETE FROM removed_folders WHERE desktop_id=? AND path=?", desktopId, path);
    }
    this.p.sql.exec(
      "UPDATE devices SET folders = ?, folders_at = ? WHERE desktop_id = ?",
      JSON.stringify(parsed.data.folders),
      parsed.data.updatedAt,
      desktopId,
    );
  }

  /** Close active Runs of a Desktop (Desktop gone or revoked), except `keep`. */
  private async failRuns(desktopId: string, keep: Set<string> | null, code: string): Promise<void> {
    const rows = this.p.sql
      .exec("SELECT run_id, bot_name, started_at FROM runs WHERE desktop_id = ? AND ended_at IS NULL", desktopId)
      .toArray();
    for (const r of rows) {
      const runId = String(r.run_id);
      if (keep?.has(runId)) continue;
      this.p.sql.exec("UPDATE runs SET ended_at = ? WHERE run_id = ?", this.p.now(), runId);
      await this.p
        .deliverToBot(String(r.bot_name), {
          name: "session.done",
          desktopId,
          synthetic: true,
          payload: {
            runId,
            seq: 1,
            status: code === "revoked" ? "cancelled" : "failed",
            summary: code === "revoked" ? "The Desktop was removed" : "The Desktop went offline",
            durationMs: this.p.now() - Number(r.started_at),
          },
        })
        .catch(() => undefined);
    }
  }

  private async onEvent(desktopId: string, name: string, payload: unknown, at: number): Promise<void> {
    if (!(name in BridgeEventPayloads)) return;
    switch (name) {
      case "session.event":
      case "session.permission":
      case "session.done": {
        const schema =
          name === "session.event"
            ? SessionEventPayload
            : name === "session.permission"
              ? SessionPermissionPayload
              : SessionDonePayload;
        const parsed = schema.safeParse(payload);
        if (!parsed.success) return;
        const runId = parsed.data.runId;
        const run = this.p.sql.exec("SELECT bot_name, desktop_id FROM runs WHERE run_id = ?", runId).toArray()[0] as
          | { bot_name: string; desktop_id: string }
          | undefined;
        // A Desktop can only report its own Runs.
        if (!run || run.desktop_id !== desktopId) return;
        if (name === "session.done")
          this.p.sql.exec("UPDATE runs SET ended_at = ? WHERE run_id = ?", this.p.now(), runId);
        if (name === "session.done") this.resumeUpdates(desktopId);
        await this.p
          .deliverToBot(run.bot_name, { name, desktopId, payload: parsed.data })
          .catch((error: unknown) => logEvent("warn", "relay.deliver_failed", { runId, ...errorFields(error) }));
        return;
      }
      case "usage.snapshot": {
        const parsed = UsageSnapshotPayload.safeParse(payload);
        if (!parsed.success) return;
        const pick = (re: RegExp) => parsed.data.limits.find((l) => re.test(l.name));
        const five = pick(/^(5h|five_hour|session)$/i);
        const seven = pick(/^(7d|seven_day|week(ly)?)$/i);
        await this.p
          .recordUsage({
            desktopId,
            agent: parsed.data.agent,
            fiveHourPercent: five?.usedPercent ?? null,
            sevenDayPercent: seven?.usedPercent ?? null,
            fiveHourResetsAt: five?.resetsAt ? new Date(five.resetsAt).toISOString() : null,
            sevenDayResetsAt: seven?.resetsAt ? new Date(seven.resetsAt).toISOString() : null,
            // The Desktop checked at `at`. The event can arrive later, after a reconnect.
            checkedAt: new Date(Math.min(at, this.p.now())).toISOString(),
          })
          .catch(() => undefined);
        return;
      }
      case "presence.update": {
        const parsed = PresenceUpdatePayload.safeParse(payload);
        if (!parsed.success) return;
        this.p.sql.exec(
          "UPDATE devices SET presence = ?, presence_at = ?, last_seen_at = ? WHERE desktop_id = ?",
          parsed.data.state,
          this.p.now(),
          this.p.now(),
          desktopId,
        );
        if (parsed.data.state === "online") {
          const bots = this.p.sql
            .exec("SELECT bot_name FROM bots")
            .toArray()
            .map((r) => String(r.bot_name));
          if (bots.length > 0) await this.p.onDesktopOnline(bots).catch(() => undefined);
        }
        return;
      }
      case "folders.answer": {
        if (this.socketsOf(desktopId)[0]?.attachment()?.protocol !== 2) return;
        const answer = BridgeEventPayloads[name].safeParse(payload);
        const pending = this.folderRequest(desktopId);
        if (
          !answer.success ||
          !pending ||
          pending.id !== answer.data.id ||
          pending.expired ||
          pending.failed ||
          pending.createdAt > this.p.now()
        )
          return;
        this.p.sql.exec("DELETE FROM folder_requests WHERE desktop_id=?", desktopId);
        if (answer.data.allow) {
          const result = await this.command(desktopId, "folders.request", {
            action: "commit",
            desktopId,
            id: pending.id,
          });
          if (result.ok) this.storeFolders(desktopId, result.payload);
        }
        return;
      }
      case "folders.changed": {
        const parsed = FoldersChangedPayload.safeParse(payload);
        if (parsed.success) this.storeFolders(desktopId, parsed.data);
        return;
      }
      case "sessions.stopped":
        logEvent("warn", "relay.tray_stop_all", {});
        return;
    }
  }

  // ------------------------------------------------------------------ commands

  /** Send one closed-list command and wait for its `result` (or `timeout` / `offline`). */
  command(desktopId: string, name: BridgeCommandName | BridgeReservedCommand, payload: unknown): Promise<RelayResult> {
    const socket = this.socketsOf(desktopId)[0];
    if (!socket || this.isRevoked(desktopId) !== false) {
      return Promise.resolve({ ok: false, error: { code: "offline", message: "The Desktop is offline" } });
    }
    const v = socket.attachment()?.protocol ?? 1;
    const active = BridgeCommandName.safeParse(name);
    if (!active.success || (v === 1 && (name.startsWith("folders.") || name === "agents.update"))) {
      const reserved = BridgeReservedCommand.safeParse(name).success;
      if (reserved && v === 2)
        return Promise.resolve({
          ok: false,
          error: { code: "command_disabled", message: "This command is not available yet." },
        });
      return Promise.resolve({
        ok: false,
        error: {
          code: "unknown_command",
          message: reserved ? "Update Desktop for this command." : "Unknown Bridge command.",
        },
      });
    }
    if (name === "agents.update" && !BridgeCommandPayloads[name].safeParse(payload).success)
      return Promise.resolve({ ok: false, error: { code: "invalid_payload", message: "Unknown Coding Agent." } });
    this.seq += 1;
    const id = `c${this.p.now().toString(36)}${this.seq}`;
    const deadlineMs = BRIDGE_COMMAND_DEADLINE_MS[active.data];
    return new Promise<RelayResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: { code: "timeout", message: "The Desktop did not answer" } });
      }, deadlineMs);
      this.pending.set(id, { resolve, timer, desktopId });
      try {
        socket.send(JSON.stringify({ v, kind: "command", id, name, payload, deadlineMs }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: { code: "offline", message: "The Desktop is offline" } });
      }
    }).then((r) => {
      if (!r.ok) return r;
      const parsed = BridgeCommandResults[active.data].safeParse(r.payload);
      return parsed.success
        ? { ok: true as const, payload: parsed.data }
        : { ok: false as const, error: { code: "invalid_payload", message: "The Desktop sent an invalid answer" } };
    });
  }

  private saveAgents(id: string, agents: DetectedAgent[]) {
    this.p.sql.exec("UPDATE devices SET agents = ? WHERE desktop_id = ?", JSON.stringify(agents), id);
  }

  updateAgent(id: string, agent: CodingAgent, revision: number) {
    const desktop = this.getDesktop(id);
    const item = desktop?.agents.find((a) => a.agent === agent);
    if (
      !desktop ||
      desktop.protocol !== 2 ||
      desktop.presence !== "online" ||
      !item?.installed ||
      !item.latestVersion ||
      !item.version
    )
      return false;
    const current = item.updateRevision ?? 0;
    if (revision !== current) return revision < current;
    if (item.updateState === "waiting" || item.updateState === "updating") return true;
    item.updateRevision = current + 1;
    item.updateState = "waiting";
    this.saveAgents(id, desktop.agents);
    this.resumeUpdates(id);
    return true;
  }

  // Reserve synchronously, like startSession. A Run from before this migration blocks all updates.
  private resumeUpdates(id: string) {
    const desktop = this.getDesktop(id);
    if (!desktop || desktop.protocol !== 2 || desktop.presence !== "online") return;
    for (const item of desktop.agents) {
      if (item.updateState !== "waiting") continue;
      const agent = item.agent;
      if (
        this.p.sql
          .exec(
            "SELECT 1 FROM runs r LEFT JOIN run_agents a ON a.run_id=r.run_id WHERE r.desktop_id=? AND r.ended_at IS NULL AND (a.agent=? OR a.agent IS NULL)",
            id,
            agent,
          )
          .toArray().length
      )
        continue;
      item.updateState = "updating";
      this.saveAgents(id, desktop.agents);
      void this.command(id, "agents.update", { agent }).then((r) => {
        const agents = this.getDesktop(id)?.agents;
        const updated = agents?.find((a) => a.agent === agent);
        if (!agents || !updated || updated.updateRevision !== item.updateRevision || updated.updateState !== "updating")
          return;
        const result = r.ok ? BridgeCommandResults["agents.update"].parse(r.payload) : null;
        if (result && item.version && result.version.localeCompare(item.version, "en", { numeric: true }) > 0) {
          updated.version = result.version;
          delete updated.latestVersion;
          delete updated.updateState;
        } else updated.updateState = "failed";
        this.saveAgents(id, agents);
      });
    }
  }

  async detect(desktopId: string): Promise<RelayResult> {
    const before = this.getDesktop(desktopId)?.agents;
    const r = await this.command(desktopId, "agents.detect", {});
    if (r.ok) {
      const parsed = AgentsDetectResult.parse(r.payload);
      const existing = this.getDesktop(desktopId)?.agents;
      this.p.sql.exec(
        "UPDATE devices SET agents = ?, agents_at = ? WHERE desktop_id = ?",
        JSON.stringify(
          parsed.agents.map((a) => {
            const current = existing?.find((old) => old.agent === a.agent);
            const previous = before?.find((old) => old.agent === a.agent);
            if (
              current &&
              (current.updateState === "updating" ||
                current.updateState === "waiting" ||
                previous?.updateRevision !== current.updateRevision ||
                previous?.updateState === "updating")
            )
              return current;
            const { agent, installed, version, login, authMethods, latestVersion } = a;
            return {
              agent,
              installed,
              version,
              login,
              authMethods,
              latestVersion:
                latestVersion ??
                (current?.version === version && current?.updateState === "failed" ? current.latestVersion : undefined),
              updateRevision: current?.updateRevision,
              updateState: current?.version === version ? current?.updateState : undefined,
            };
          }),
        ),
        this.p.now(),
        desktopId,
      );
      // A Run can end without an event. Each check starts an update that still waits.
      this.resumeUpdates(desktopId);
    }
    return r;
  }

  async refreshFolders(desktopId: string): Promise<void> {
    const r = await this.command(desktopId, "projects.list", {});
    if (r.ok) this.storeFolders(desktopId, r.payload);
  }

  /** `session.start` for a Bot. The relay remembers which Bot owns the Run. */
  async startSession(botName: string, desktopId: string, payload: { runId: string } & Record<string, unknown>) {
    const path = typeof payload.projectDir === "string" ? payload.projectDir : "";
    const desktop = this.getDesktop(desktopId);
    if (
      path &&
      !path.startsWith("@bot/") &&
      desktop?.foldersUpdatedAt &&
      (!desktop.folders.some((f) => usesFolder(path, f.path)) || path.split(/[\\/]/).includes(".."))
    ) {
      return {
        ok: false as const,
        error: { code: "folder_not_allowed" as const, message: "Check the folder in Settings." },
      };
    }
    if (
      desktop?.agents.some(
        (a) => a.agent === payload.agent && (a.updateState === "waiting" || a.updateState === "updating"),
      )
    )
      return {
        ok: false as const,
        error: { code: "session_busy" as const, message: "This Coding Agent is updating." },
      };
    this.rememberBot(botName);
    this.p.sql.exec(
      "INSERT OR REPLACE INTO run_agents VALUES (?,?)",
      payload.runId,
      typeof payload.agent === "string" ? payload.agent : null,
    );
    this.p.sql.exec("INSERT OR REPLACE INTO run_folders VALUES (?,?)", payload.runId, path);
    this.p.sql.exec(
      "INSERT OR REPLACE INTO runs (run_id, desktop_id, bot_name, started_at, ended_at) VALUES (?, ?, ?, ?, NULL)",
      payload.runId,
      desktopId,
      botName,
      this.p.now(),
    );
    const r = await this.command(desktopId, "session.start", payload);
    if (!r.ok) this.p.sql.exec("UPDATE runs SET ended_at = ? WHERE run_id = ?", this.p.now(), payload.runId);
    if (!r.ok) this.resumeUpdates(desktopId);
    return r;
  }

  sessionInput(desktopId: string, payload: Record<string, unknown>): Promise<RelayResult> {
    return this.command(desktopId, "session.input", payload);
  }

  /**
   * Kill switch for one Run. If the Desktop does not answer, the Run ends here, and the next
   * `hello.auth` stops it on that Desktop.
   */
  async cancelRun(runId: string, reason: string): Promise<RelayResult> {
    const result = await this.sendCancel(runId, reason);
    if (!result.ok)
      this.p.sql.exec("UPDATE runs SET ended_at = ? WHERE run_id = ? AND ended_at IS NULL", this.p.now(), runId);
    return result;
  }

  private async sendCancel(runId: string, reason: string): Promise<RelayResult> {
    const run = this.p.sql.exec("SELECT desktop_id FROM runs WHERE run_id = ?", runId).toArray()[0];
    if (!run) return { ok: true, payload: { stopped: [] } };
    return this.command(String(run.desktop_id), "session.cancel", { runId, reason });
  }

  /** Delete Bot: stop its Runs and drop every row about it. */
  async forgetBot(botName: string): Promise<void> {
    const active = this.p.sql
      .exec("SELECT run_id,desktop_id FROM runs WHERE bot_name = ? AND ended_at IS NULL", botName)
      .toArray();
    const results = await Promise.all(active.map((r) => this.sendCancel(String(r.run_id), "revoked")));
    // Online but silent: keep the rows and try again. An offline Desktop stops them on `hello.auth`.
    if (results.some((r) => !r.ok && r.error.code === "timeout")) throw new Error("The Desktop did not answer");
    this.p.sql.exec("DELETE FROM runs WHERE bot_name = ?", botName);
    this.p.sql.exec("DELETE FROM bots WHERE bot_name = ?", botName);
    for (const row of active) this.resumeUpdates(String(row.desktop_id));
  }

  /** Kill switch: every active Run of one Bot (or of every Bot), on every Desktop, in parallel. */
  async cancelAll(botName: string | null, reason: string): Promise<{ stopped: string[] }> {
    const rows = this.p.sql
      .exec(
        botName
          ? "SELECT run_id, desktop_id FROM runs WHERE ended_at IS NULL AND bot_name = ?"
          : "SELECT run_id, desktop_id FROM runs WHERE ended_at IS NULL",
        ...(botName ? [botName] : []),
      )
      .toArray();
    const results = await Promise.all(
      rows.map((r) => this.command(String(r.desktop_id), "session.cancel", { runId: String(r.run_id), reason })),
    );
    const stopped: string[] = [];
    for (const r of results) if (r.ok) stopped.push(...((r.payload as { stopped: string[] }).stopped ?? []));
    return { stopped };
  }
}
