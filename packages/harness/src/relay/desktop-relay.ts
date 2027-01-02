import { backupPage, gateBackup, pause, resume, type Lease } from "../account/backup";
import { agentStub } from "../rpc";
import { guardEvents } from "../observability/events";
import {
  BRIDGE_PING_FRAME,
  BRIDGE_PONG_FRAME,
  userHubName,
  type BridgeCommandName,
  type BridgeReservedCommand,
} from "@duckbot/domain";
import { DurableObject } from "cloudflare:workers";
import type { BotAgent } from "../bot/bot-agent";
import { saveReportedDevice } from "../computer/computer-color";
import type { HarnessEnv } from "../env";
import type { UserHub } from "../hub/user-hub";
import { errorFields, logEvent } from "../observability/log";
import {
  randomNonce,
  RelayCore,
  verifyEd25519,
  type PairingTry,
  type RelayResult,
  type RelaySocket,
  type RelaySocketAttachment,
} from "./relay-core";

/**
 * `DesktopRelay` DO: one per User (`idFromName(userId)`), the Bridge between `BotAgent` and the
 * Desktop daemons of that User (docs/architecture/bridge-protocol.md). Daemon sockets use the
 * hibernation API; heartbeat pings are answered by the runtime auto-response without waking
 * the DO. The Worker, `UserHub` and `BotAgent` call its RPC methods.
 */
export class DesktopRelay extends DurableObject<HarnessEnv> {
  private readonly core: RelayCore;

  constructor(ctx: DurableObjectState, env: HarnessEnv) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BRIDGE_PING_FRAME, BRIDGE_PONG_FRAME));
    this.core = new RelayCore({
      sql: ctx.storage.sql,
      sockets: () => ctx.getWebSockets().map((ws) => this.wrap(ws)),
      lastPing: (socket) => {
        const ws = (socket as RelaySocket & { ws?: WebSocket }).ws;
        const at = ws ? ctx.getWebSocketAutoResponseTimestamp(ws) : null;
        return at ? at.getTime() : null;
      },
      now: () => Date.now(),
      deliverToBot: async (botName, event) => {
        const stub = await agentStub(env.BotAgent as unknown as DurableObjectNamespace<BotAgent>, botName);
        await stub.codingRunEvent(event);
      },
      recordUsage: async (snapshot) => {
        const userId = await this.userId();
        if (!userId) return;
        const hub = await agentStub(env.UserHub as unknown as DurableObjectNamespace<UserHub>, userHubName(userId));
        await hub.recordCodingAgentSnapshot(snapshot);
      },
      saveDevice: async (desktopId, name, platform) => {
        // Retry on the next connection if D1 is unavailable.
        await saveReportedDevice(env.DB, desktopId, name, platform).catch((error: unknown) =>
          logEvent("warn", "relay.device_failed", errorFields(error)),
        );
      },
      onDesktopOnline: async (botNames) => {
        for (const botName of botNames) {
          const stub = await agentStub(env.BotAgent as unknown as DurableObjectNamespace<BotAgent>, botName);
          await stub
            .onExecutorOnline()
            .catch((error: unknown) => logEvent("warn", "relay.notify_failed", errorFields(error)));
        }
      },
      verify: verifyEd25519,
      randomNonce,
    });
  }

  private wrap(ws: WebSocket): RelaySocket & { ws: WebSocket } {
    return {
      ws,
      send: (text) => ws.send(text),
      close: (code, reason) => ws.close(code, reason),
      attachment: () => (ws.deserializeAttachment() as RelaySocketAttachment | null) ?? null,
      setAttachment: (value) => ws.serializeAttachment(value),
    };
  }

  private async userId(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("userId")) ?? null;
  }

  private async setUser(userId: string): Promise<void> {
    if ((await this.userId()) !== userId) await this.ctx.storage.put("userId", userId);
  }

  /** WebSocket upgrade from the Worker (`/api/desktops/:id/relay`). The Worker checked the Desktop row. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const desktopId = request.headers.get("x-duckbot-desktop") ?? "";
    const userId = request.headers.get("x-duckbot-user") ?? "";
    if (!desktopId || !userId) return new Response("Bad request", { status: 400 });
    await this.setUser(userId);
    const revoked = this.core.isRevoked(desktopId);
    if (revoked === null) return new Response("Not found", { status: 404 });
    if (revoked) return new Response("Revoked", { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [desktopId]);
    this.core.onOpen(this.wrap(server), desktopId);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.core.onMessage(this.wrap(ws), message);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.core.onClose(this.wrap(ws));
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.core.onClose(this.wrap(ws));
  }

  // ---------------------------------------------------------------- RPC (Worker)

  async registerDevice(input: {
    userId: string;
    desktopId: string;
    publicKey: string;
    name: string;
    platform: string;
    appVersion: string;
  }): Promise<{ desktopId: string }> {
    await this.setUser(input.userId);
    const existing = this.core.deviceByKey(input.publicKey);
    if (existing) return { desktopId: existing };
    this.core.registerDevice(input);
    return { desktopId: input.desktopId };
  }

  async watchDesk(connection: string, session: string) {
    return this.core.watchDesk(connection, session);
  }

  async deskSessions() {
    return this.core.deskSessions();
  }

  async sendDesk(deskItemId: string, itemKind: string) {
    this.core.sendDesk(deskItemId, itemKind);
  }

  async listDesktops() {
    return Promise.all(this.core.listDesktops().map((d) => this.withDefaultFolder(d)));
  }

  async getDesktop(desktopId: string) {
    // The daemon reports its host name. Runs and Approvals use the name in Settings.
    const userId = await this.userId();
    if (!userId) return null;
    const saved = await this.env.DB.prepare(
      "SELECT name FROM desktops WHERE id = ?1 AND user_id = ?2 AND revoked_at IS NULL",
    )
      .bind(desktopId, userId)
      .first<{ name: string }>();
    const desktop = this.core.getDesktop(desktopId);
    return saved && desktop ? this.withDefaultFolder({ ...desktop, name: saved.name }) : null;
  }
  private async withDefaultFolder(d: import("@duckbot/domain").DesktopView) {
    const folder = await this.ctx.storage.get<string>("folder:" + d.id);
    return { ...d, defaultFolder: d.folders.find((f) => f.path === folder)?.path };
  }
  async changeFolder(id: string, input: import("@duckbot/domain").DesktopFolderAction) {
    return this.core.changeFolder(id, input);
  }
  async setDefaultFolder(id: string, folder: string) {
    if (!this.core.getDesktop(id)?.folders.some((f) => f.path === folder)) return false;
    await this.ctx.storage.put("folder:" + id, folder);
    return true;
  }

  async revoke(desktopId: string): Promise<boolean> {
    return this.core.revoke(desktopId);
  }

  /** `Delete account`: the Pairing of each Desktop ends. */
  async revokeAll(): Promise<void> {
    for (const { id } of this.core.listDesktops()) await this.core.revoke(id);
  }

  /** The removal of the account (M42): no row, no alarm, and no socket stays. A new start would make the tables again. */
  async eraseForAccount(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "Account deleted");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.sync();
    // After the answer, so that the `UserHub` does not see a failure.
    setTimeout(() => this.ctx.abort("Account deleted"), 0);
  }

  async startPairingTry(): Promise<PairingTry> {
    return this.core.startPairingTry();
  }

  async forgetPairingTry(id: number): Promise<void> {
    this.core.forgetPairingTry(id);
  }

  async updateAgent(id: string, agent: import("@duckbot/domain").CodingAgent, revision: number) {
    return this.core.updateAgent(id, agent, revision);
  }

  async detect(desktopId: string): Promise<RelayResult> {
    return this.core.detect(desktopId);
  }

  // ---------------------------------------------------------------- RPC (BotAgent)

  async pickDesktop(): Promise<string | null> {
    return this.core.pickDesktop();
  }

  async presence(desktopId: string) {
    return this.core.presenceOf(desktopId);
  }

  async remember(botName: string): Promise<void> {
    this.core.rememberBot(botName);
  }

  async forgetBot(botName: string): Promise<void> {
    await this.core.forgetBot(botName);
  }

  async startSession(botName: string, desktopId: string, payload: { runId: string } & Record<string, unknown>) {
    return this.core.startSession(botName, desktopId, payload);
  }

  async sessionInput(desktopId: string, payload: Record<string, unknown>) {
    return this.core.sessionInput(desktopId, payload);
  }

  async cancelRun(runId: string, reason: string) {
    return this.core.cancelRun(runId, reason);
  }

  async cancelAll(botName: string | null, reason: string) {
    return this.core.cancelAll(botName, reason);
  }

  async command(desktopId: string, name: BridgeCommandName | BridgeReservedCommand, payload: unknown) {
    return this.core.command(desktopId, name, payload);
  }
  async pauseBackup(lease: Lease) {
    pause(this.ctx.storage, lease, await this.ctx.storage.getAlarm());
  }
  async readBackup(id: string, cursor?: string) {
    return backupPage(this.ctx.storage, id, cursor);
  }
  async resumeBackup(id: string) {
    resume(this.ctx.storage, id);
  }
}

gateBackup(DesktopRelay.prototype);
guardEvents(
  "DesktopRelay",
  DesktopRelay.prototype,
  [],
  ["fetch", "webSocketMessage", "webSocketClose", "webSocketError"],
);
