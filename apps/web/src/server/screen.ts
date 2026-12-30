import { availableCapabilities, bindingAllows, instaboxSecret, ScreenRequest } from "@duckbot/domain";
import { and, eq } from "drizzle-orm";
import { type SessionInfo } from "./auth";
import { findBot, botStub, hubStub } from "./bots";
import { db, schema } from "./db";
import { appOfRequest } from "./device-names";
import { env } from "./env";
import { apiError, json } from "./http";

export function syntheticScreen() {
  return (
    env.SYNTHETIC_SCREEN === "on" &&
    /^http:\/\/localhost:\d+$/.test(env.INSTABOX_API_URL ?? "") &&
    availableCapabilities({ screenView: true }, env.DISABLED_COMPUTER_CAPABILITIES).screenView
  );
}

export async function handleScreen(request: Request, session: SessionInfo) {
  const denied = () => apiError("forbidden", "Screen unavailable.");
  const parsed = ScreenRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("bad_request", "Invalid screen request.");
  const input = parsed.data;
  const { userId, sessionId } = session;
  if (input.surface !== (session.app ?? "web") || input.surface !== (appOfRequest(request.headers) ?? "web"))
    return denied();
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
    account = target.account;
  }
  const hub = await hubStub(userId);
  if (account !== undefined) {
    // Check the Vault binding without opening a Secret for each synthetic frame.
    const name = instaboxSecret(account);
    const key = (await hub.listSecrets()).find((item) => item.name === name && item.available);
    if (key?.kind !== "instabox-key" || !bindingAllows(key.binding, env.INSTABOX_API_URL ?? "")) return denied();
  }
  const result = await hub.screen({ ...input, userId, sessionId });
  if (!result) return denied();
  const response = json(result);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
