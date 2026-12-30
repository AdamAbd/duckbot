import { availableCapabilities, bindingAllows, instaboxSecret, ScreenRequest } from "@duckbot/domain";
import { and, eq } from "drizzle-orm";
import { type SessionInfo } from "./auth";
import { findBot, botStub, hubStub } from "./bots";
import { db, schema } from "./db";
import { appOfRequest, nameOfApp } from "./device-names";
import { env } from "./env";
import { apiError, json } from "./http";

export function syntheticScreen() {
  return (
    env.SYNTHETIC_SCREEN === "on" &&
    /^http:\/\/localhost:\d+$/.test(env.INSTABOX_API_URL ?? "") &&
    availableCapabilities({ screenView: true }, env.DISABLED_COMPUTER_CAPABILITIES).screenView
  );
}

// Include Bots that are being removed.
async function hasConflictingRun(userId: string, targetId: string) {
  const bots = await db.select({ id: schema.bots.id }).from(schema.bots).where(eq(schema.bots.userId, userId));
  const conflicts = await Promise.all(
    bots.map(async (bot) => (await botStub(userId, bot.id)).hasActiveComputerRun(targetId)),
  );
  return conflicts.some(Boolean);
}

export async function handleScreen(request: Request, session: SessionInfo) {
  const denied = () => apiError("forbidden", "Screen unavailable.");
  const parsed = ScreenRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("bad_request", "Invalid screen request.");
  const input = parsed.data;
  const { userId, sessionId } = session;
  if (input.surface !== (session.app ?? "web") || input.surface !== (appOfRequest(request.headers) ?? "web"))
    return denied();
  let allowed = false;
  let account: string | undefined;
  // Disconnect must work even after revocation. It never delivers a picture.
  if (input.action !== "disconnect") {
    const { computers } = schema;
    const target = await db
      .select({ account: computers.account, status: computers.status })
      .from(computers)
      .where(and(eq(computers.id, input.targetId), eq(computers.userId, userId)))
      .get();
    if (!target || target.status !== "running") return denied();
    const bot = await findBot(userId, input.bot);
    const settings = await (await botStub(userId, bot.id)).getSettings();
    if (
      settings.execution !== "computer" ||
      (settings.sandboxAccount ?? "PRIMARY") !== target.account ||
      settings.policy.levels.read !== "allow"
    )
      return denied();
    if (!syntheticScreen()) return denied();
    allowed =
      settings.policy.levels.write === "allow" &&
      availableCapabilities({ screenInput: true }, env.DISABLED_COMPUTER_CAPABILITIES).screenInput;
    if (!allowed && input.mode === "control") return denied();
    account = target.account;
  }
  const hub = await hubStub(userId);
  if (account !== undefined) {
    // Check the Vault binding without opening a Secret for each synthetic frame.
    const name = instaboxSecret(account);
    const key = (await hub.listSecrets()).find((item) => item.name === name && item.available);
    if (key?.kind !== "instabox-key" || !bindingAllows(key.binding, env.INSTABOX_API_URL ?? "")) return denied();
  }
  // The current controller blocks new Runs. UserHub checks its ID again in the transfer transaction.
  if (input.action === "move" && (await hasConflictingRun(userId, input.targetId))) return json({ kind: "busy" });
  const device = nameOfApp(input.surface, request.headers.get("user-agent") ?? "");
  const result = await hub.screen({ ...input, userId, sessionId, device, allowed });
  if (!result) return denied();
  // Without a controller, reserve the Computer before checking for Runs.
  // The client only gets the single-use grant after all checks succeed.
  if (result.kind === "grant" && input.action === "take") {
    let busy = true;
    try {
      busy = await hasConflictingRun(userId, input.targetId);
    } finally {
      if (busy) await hub.cancelScreenGrant(result.key);
    }
    if (busy) return json({ kind: "busy" });
  }
  const response = json(result);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
