import {
  CHIEF_OF_STAFF_SLUG,
  chatFileKey,
  slugify,
  type ChannelMember,
  type ChannelState,
  type ChannelTriggerKind,
  type ChannelView,
  type CreateChannelInput,
  type CreateGroupInput,
  type GroupState,
  type GroupView,
  type MemberBot,
  type Report,
  type UpdateChannelInput,
  type UpdateGroupInput,
} from "@duckbot/domain";
import {
  codedError,
  deleteStoredFiles,
  errorFields,
  hashReportToken,
  logEvent,
  REPORT_PATH,
  RPC_ERROR,
} from "@duckbot/harness";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { AccountStoppedError } from "./account-state";
import { getSession, type SessionInfo } from "./auth";
import { channelStub, groupStub, listBots, NotFoundError } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";
import { openSocket } from "./session-sockets";
import { redeemTicket } from "./ws";

/**
 * M6 Groups and Channels (directory rows in D1, conversation state in one `GroupDO` / `ChannelDO`
 * per Group or Channel). Every DO name is `${userId}:${id}`: `userId` from the session and `id`
 * from a D1 row of that User (AGENTS.md "DO Safety"). URL params are only lookup keys.
 */

type BotRow = typeof schema.bots.$inferSelect;

function memberOf(row: BotRow): MemberBot {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    character: row.character,
    description: row.description,
    ...(row.copyOf ? { isCopy: true } : {}),
  };
}

/** Bots of this User by slug, in the given order. Unknown slugs are a 400. */
async function botsBySlugs(userId: string, slugs: ReadonlyArray<string>): Promise<BotRow[]> {
  const unique = [...new Set(slugs)];
  const rows = await db
    .select()
    .from(schema.bots)
    .where(and(eq(schema.bots.userId, userId), inArray(schema.bots.slug, unique), isNull(schema.bots.deletingAt)))
    .all();
  if (rows.length !== unique.length) throw codedError("bad_request", "Pick Bots from your own list");
  return unique.map((s) => rows.find((r) => r.slug === s)!);
}

export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Delete a Group or a Channel with its files. First its work stops, so that no Run uses the data. The D1 row
 * goes last: if an earlier step fails, the conversation is still there and the User deletes it again. An upload
 * that ends before `deleteRow` can store one more file, so the files go again after it. A later upload finds no
 * conversation and deletes its own file.
 */
async function deleteConversation(
  userId: string,
  id: string,
  stopWork: () => Promise<void>,
  destroy: () => Promise<void>,
  deleteRow: () => Promise<unknown>,
): Promise<void> {
  const files = chatFileKey(userId, id, "");
  await stopWork();
  await deleteStoredFiles(env.R2, files);
  await destroy();
  await deleteRow();
  await deleteStoredFiles(env.R2, files).catch((error: unknown) =>
    logEvent("warn", "chat_files.delete_failed", { userId, ...errorFields(error) }),
  );
}

/** `null`: the Durable Object has no data, because the last step of a deletion failed. */
async function stateOrNull<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof Error && RPC_ERROR.exec(error.message)?.[1] === "not_found") return null;
    throw error;
  }
}

export { channelStub, groupStub };

// ---------------------------------------------------------------- Groups

async function groupRow(userId: string, groupId: string) {
  const row = await db
    .select()
    .from(schema.groups)
    .where(and(eq(schema.groups.userId, userId), eq(schema.groups.id, groupId)))
    .get();
  if (!row) throw new NotFoundError("Group not found");
  return row;
}

async function groupMembers(userId: string, id?: string) {
  const members = await db
    .select({ id: schema.groupMembers.groupId, bot: schema.bots })
    .from(schema.groupMembers)
    .innerJoin(schema.groups, eq(schema.groupMembers.groupId, schema.groups.id))
    .innerJoin(schema.bots, eq(schema.groupMembers.botId, schema.bots.id))
    .where(
      and(
        eq(schema.groups.userId, userId),
        eq(schema.bots.userId, userId),
        id ? eq(schema.groupMembers.groupId, id) : undefined,
        isNull(schema.bots.deletingAt),
      ),
    )
    .orderBy(asc(schema.bots.createdAt))
    .all();
  const byId = new Map<string, MemberBot[]>();
  for (const { id, bot } of members) {
    const list = byId.get(id) ?? [];
    list.push(memberOf(bot));
    byId.set(id, list);
  }
  return byId;
}

function toGroupView(row: typeof schema.groups.$inferSelect, members: MemberBot[]): GroupView {
  return {
    id: row.id,
    name: row.name,
    members,
    leadBotId: row.leadBotId,
    responderMode: row.responderMode,
    roundLimit: row.roundLimit,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findGroup(userId: string, groupId: string): Promise<GroupView> {
  const row = await groupRow(userId, groupId);
  return toGroupView(row, (await groupMembers(userId, row.id)).get(row.id) ?? []);
}

/** After a deletion that failed at its last step, the Group opens empty and archived: its menu has `Delete`. */
export async function groupState(
  userId: string,
  groupId: string,
  page?: string,
): Promise<GroupState & { position?: number }> {
  const group = await findGroup(userId, groupId);
  const state = await stateOrNull(async () => (await groupStub(userId, group.id)).getState(page));
  return (
    state ?? {
      group: { ...group, archived: true },
      messages: [],
      round: { count: 0, limit: group.roundLimit },
      roundLimitReached: false,
      working: [],
      next: [],
    }
  );
}

export async function listGroups(userId: string): Promise<GroupView[]> {
  const rows = await db
    .select()
    .from(schema.groups)
    .where(eq(schema.groups.userId, userId))
    .orderBy(asc(schema.groups.createdAt))
    .all();
  const members = await groupMembers(userId);
  return rows.map((row) => toGroupView(row, members.get(row.id) ?? []));
}

function pickLead(members: BotRow[], lead: string | undefined): string {
  const chosen = lead ? members.find((m) => m.slug === lead) : undefined;
  if (lead && !chosen) throw codedError("bad_request", "The lead must be a member of the Group");
  return (chosen ?? members.find((m) => m.slug === CHIEF_OF_STAFF_SLUG) ?? members[0]!).id;
}

export async function createGroup(userId: string, userName: string, input: CreateGroupInput): Promise<GroupView> {
  const members = await botsBySlugs(userId, input.bots);
  const id = `grp_${crypto.randomUUID()}`;
  await db
    .insert(schema.groups)
    .values({
      id,
      userId,
      name: input.name,
      leadBotId: pickLead(members, input.lead),
      responderMode: input.responderMode ?? "lead",
      roundLimit: input.roundLimit ?? 6,
    })
    .run();
  await db
    .insert(schema.groupMembers)
    .values(members.map((m) => ({ groupId: id, botId: m.id })))
    .run();
  const view = await findGroup(userId, id);
  await (await groupStub(userId, id)).configure(view, firstName(userName), true);
  logEvent("info", "group.created", { userId, groupId: id, count: members.length });
  return view;
}

/** The saved values of the changed columns only: a change from a different device stays. */
function oldValues<T extends object>(row: T, changes: Partial<T>): Partial<T> {
  const keys = Object.keys(changes) as Array<keyof T>;
  return Object.fromEntries(keys.map((key) => [key, row[key]])) as Partial<T>;
}

export async function updateGroup(
  userId: string,
  userName: string,
  groupId: string,
  input: UpdateGroupInput,
): Promise<GroupView> {
  const row = await groupRow(userId, groupId);
  let leadBotId = row.leadBotId;
  if (input.bots) {
    const members = await botsBySlugs(userId, input.bots);
    await db.delete(schema.groupMembers).where(eq(schema.groupMembers.groupId, groupId)).run();
    await db
      .insert(schema.groupMembers)
      .values(members.map((m) => ({ groupId, botId: m.id })))
      .run();
    leadBotId = members.some((m) => m.id === leadBotId) && !input.lead ? leadBotId : pickLead(members, input.lead);
  } else if (input.lead) {
    const current = await findGroup(userId, groupId);
    const lead = current.members.find((m) => m.slug === input.lead);
    if (!lead) throw codedError("bad_request", "The lead must be a member of the Group");
    leadBotId = lead.id;
  }
  const changes = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.responderMode !== undefined ? { responderMode: input.responderMode } : {}),
    ...(input.roundLimit !== undefined ? { roundLimit: input.roundLimit } : {}),
    ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date() : null } : {}),
  };
  await db
    .update(schema.groups)
    .set({ ...changes, leadBotId })
    .where(and(eq(schema.groups.userId, userId), eq(schema.groups.id, groupId)))
    .run();
  const view = await findGroup(userId, groupId);
  try {
    await (await groupStub(userId, groupId)).configure(view, firstName(userName), false);
  } catch (error) {
    // The User sees an error, so the list must not show the new values either.
    if (Object.keys(changes).length > 0)
      await db.update(schema.groups).set(oldValues(row, changes)).where(eq(schema.groups.id, row.id)).run();
    throw error;
  }
  return view;
}

export async function deleteGroup(userId: string, groupId: string): Promise<void> {
  await groupRow(userId, groupId);
  await deleteConversation(
    userId,
    groupId,
    async () => (await groupStub(userId, groupId)).stopWork(),
    async () => (await groupStub(userId, groupId)).destroyGroup(),
    () =>
      db
        .delete(schema.groups)
        .where(and(eq(schema.groups.userId, userId), eq(schema.groups.id, groupId)))
        .run(),
  );
  logEvent("info", "group.deleted", { userId, groupId });
}

// -------------------------------------------------------------- Channels

async function channelRow(userId: string, slug: string) {
  const row = await db
    .select()
    .from(schema.channels)
    .where(and(eq(schema.channels.userId, userId), eq(schema.channels.slug, slug)))
    .get();
  if (!row) throw new NotFoundError("Channel not found");
  return row;
}

async function channelMembers(userId: string, id?: string) {
  const members = await db
    .select({
      id: schema.channelMembers.channelId,
      bot: schema.bots,
      subscriptions: schema.channelMembers.subscriptions,
    })
    .from(schema.channelMembers)
    .innerJoin(schema.channels, eq(schema.channelMembers.channelId, schema.channels.id))
    .innerJoin(schema.bots, eq(schema.channelMembers.botId, schema.bots.id))
    .where(
      and(
        eq(schema.channels.userId, userId),
        eq(schema.bots.userId, userId),
        id ? eq(schema.channelMembers.channelId, id) : undefined,
        isNull(schema.bots.deletingAt),
      ),
    )
    .orderBy(asc(schema.bots.createdAt))
    .all();
  const byId = new Map<string, ChannelMember[]>();
  for (const { id, bot, subscriptions } of members) {
    const list = byId.get(id) ?? [];
    list.push({
      ...memberOf(bot),
      subscriptions: (Array.isArray(subscriptions) ? subscriptions : []) as ChannelTriggerKind[],
    });
    byId.set(id, list);
  }
  return byId;
}

function toChannelView(row: typeof schema.channels.$inferSelect, members: ChannelMember[]): ChannelView {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    members,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findChannel(userId: string, slug: string): Promise<ChannelView> {
  const row = await channelRow(userId, slug);
  return toChannelView(row, (await channelMembers(userId, row.id)).get(row.id) ?? []);
}

/** As `groupState`. */
export async function channelState(
  userId: string,
  slug: string,
  page?: string,
): Promise<ChannelState & { position?: number }> {
  const channel = await findChannel(userId, slug);
  const state = await stateOrNull(async () => (await channelStub(userId, channel.id)).getState(page));
  return state ?? { channel: { ...channel, archived: true }, threads: [], working: [] };
}

export async function listChannels(userId: string): Promise<ChannelView[]> {
  const rows = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.userId, userId))
    .orderBy(asc(schema.channels.createdAt))
    .all();
  const members = await channelMembers(userId);
  return rows.map((row) => toChannelView(row, members.get(row.id) ?? []));
}

/**
 * The name after `#`. Bots can post to a Channel by its address (`slug`) or its name, so no other
 * Channel (not `except`) can have this text as one of the two.
 */
async function uniqueChannelSlug(userId: string, name: string, except = ""): Promise<string> {
  const base = slugify(name).slice(0, 48) || "channel";
  const taken = new Set(
    (
      await db
        .select({ slug: schema.channels.slug, name: schema.channels.name })
        .from(schema.channels)
        .where(and(eq(schema.channels.userId, userId), ne(schema.channels.id, except)))
        .all()
    ).flatMap((r) => [r.slug, r.name]),
  );
  if (!taken.has(base) && base !== "new") return base;
  for (let i = 2; i < 100; i += 1) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

/** The Chief of Staff (when a member) opens the welcome Thread and watches new Threads. */
function orderMembers(members: BotRow[]): BotRow[] {
  const cos = members.filter((m) => m.slug === CHIEF_OF_STAFF_SLUG);
  return [...cos, ...members.filter((m) => m.slug !== CHIEF_OF_STAFF_SLUG)];
}

export async function createChannel(userId: string, input: CreateChannelInput): Promise<ChannelView> {
  const members = orderMembers(await botsBySlugs(userId, input.bots));
  const id = `chn_${crypto.randomUUID()}`;
  const slug = await uniqueChannelSlug(userId, input.name);
  await db
    .insert(schema.channels)
    .values({ id, userId, slug, name: slug, description: input.description ?? "" })
    .run();
  await db
    .insert(schema.channelMembers)
    .values(members.map((m, i) => ({ channelId: id, botId: m.id, subscriptions: i === 0 ? ["new-thread"] : [] })))
    .run();
  const view = await findChannel(userId, slug);
  // Members listed in welcome order (first Bot opens the Thread).
  const ordered = { ...view, members: members.map((m) => view.members.find((v) => v.id === m.id)!) };
  await (await channelStub(userId, id)).configure(ordered, true);
  logEvent("info", "channel.created", { userId, channelId: id, count: members.length });
  return ordered;
}

async function syncChannel(userId: string, slug: string): Promise<ChannelView> {
  const view = await findChannel(userId, slug);
  await (await channelStub(userId, view.id)).configure(view, false);
  return view;
}

/** A new name keeps the address (`slug`), so links, Routines, and Tasks still find the Channel. */
export async function updateChannel(userId: string, slug: string, input: UpdateChannelInput): Promise<ChannelView> {
  const row = await channelRow(userId, slug);
  const newName = input.name === undefined ? undefined : await uniqueChannelSlug(userId, input.name, row.id);
  if (input.bots) {
    const members = orderMembers(await botsBySlugs(userId, input.bots));
    const before = toChannelView(row, (await channelMembers(userId, row.id)).get(row.id) ?? []);
    await db.delete(schema.channelMembers).where(eq(schema.channelMembers.channelId, row.id)).run();
    await db
      .insert(schema.channelMembers)
      .values(
        members.map((m) => ({
          channelId: row.id,
          botId: m.id,
          subscriptions: before.members.find((b) => b.id === m.id)?.subscriptions ?? [],
        })),
      )
      .run();
  }
  const changes = {
    ...(newName !== undefined ? { name: newName } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date() : null } : {}),
  };
  await db
    .update(schema.channels)
    .set(changes)
    .where(and(eq(schema.channels.userId, userId), eq(schema.channels.id, row.id)))
    .run();
  try {
    return await syncChannel(userId, slug);
  } catch (error) {
    if (Object.keys(changes).length > 0)
      await db.update(schema.channels).set(oldValues(row, changes)).where(eq(schema.channels.id, row.id)).run();
    throw error;
  }
}

export async function setSubscriptions(
  userId: string,
  slug: string,
  botSlug: string,
  subscriptions: ChannelTriggerKind[],
): Promise<ChannelView> {
  const view = await findChannel(userId, slug);
  const member = view.members.find((m) => m.slug === botSlug);
  if (!member) throw new NotFoundError("Bot is not a member");
  await db
    .update(schema.channelMembers)
    .set({ subscriptions: [...new Set(subscriptions)] })
    .where(and(eq(schema.channelMembers.channelId, view.id), eq(schema.channelMembers.botId, member.id)))
    .run();
  return syncChannel(userId, slug);
}

export async function deleteChannel(userId: string, slug: string): Promise<void> {
  const row = await channelRow(userId, slug);
  await deleteConversation(
    userId,
    row.id,
    async () => (await channelStub(userId, row.id)).stopWork(),
    async () => (await channelStub(userId, row.id)).destroyChannel(),
    () =>
      db
        .delete(schema.channels)
        .where(and(eq(schema.channels.userId, userId), eq(schema.channels.id, row.id)))
        .run(),
  );
  logEvent("info", "channel.deleted", { userId, channelId: row.id });
}

// --------------------------------------------------------------- Reports

function toReport(row: typeof schema.reports.$inferSelect): Report {
  return {
    id: row.id,
    botId: row.botId,
    title: row.title,
    // The token is shown only once (in the Bot's reply); the list shows whether it still works.
    url: row.revokedAt ? null : REPORT_PATH,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

export async function listReports(userId: string): Promise<Report[]> {
  const rows = await db
    .select()
    .from(schema.reports)
    .where(eq(schema.reports.userId, userId))
    .orderBy(desc(schema.reports.createdAt))
    .all();
  return rows.map(toReport);
}

async function reportRow(userId: string, reportId: string) {
  const row = await db
    .select()
    .from(schema.reports)
    .where(and(eq(schema.reports.userId, userId), eq(schema.reports.id, reportId)))
    .get();
  if (!row) throw new NotFoundError("Report not found");
  return row;
}

export async function findReport(userId: string, reportId: string): Promise<Report> {
  return toReport(await reportRow(userId, reportId));
}

/** Revoke: the R2 object is deleted and the link answers 404 from now on. */
export async function revokeReport(userId: string, reportId: string): Promise<Report> {
  const row = await reportRow(userId, reportId);
  if (!row.revokedAt) {
    await env.R2.delete(row.r2Key);
    await db.update(schema.reports).set({ revokedAt: new Date() }).where(eq(schema.reports.id, row.id)).run();
  }
  logEvent("info", "report.revoked", { userId, reportId });
  return toReport((await db.select().from(schema.reports).where(eq(schema.reports.id, row.id)).get())!);
}

/** Public read-only page. Unknown, malformed, or revoked tokens are 404 (same answer). */
export async function serveReport(token: string): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return notFound();
  const row = await db
    .select({ r2Key: schema.reports.r2Key, revokedAt: schema.reports.revokedAt })
    .from(schema.reports)
    // Not in a stopped account (`Delete account`).
    .innerJoin(schema.user, and(eq(schema.user.id, schema.reports.userId), isNull(schema.user.deletionStartedAt)))
    .where(eq(schema.reports.tokenHash, await hashReportToken(token)))
    .get();
  if (!row || row.revokedAt) return notFound();
  const object = await env.R2.get(row.r2Key);
  if (!object) return notFound();
  return new Response(object.body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}

// --------------------------------------------------------------- Sockets

/** `GET /api/groups/:id/ws` and `GET /api/channels/:slug/ws`. Matched before TanStack. */
export const GROUP_SOCKET_PATTERN = /^\/api\/groups\/([A-Za-z0-9_-]{1,80})\/ws$/;
export const CHANNEL_SOCKET_PATTERN = /^\/api\/channels\/([a-z0-9-]{1,64})\/ws$/;

export async function handleSurfaceSocket(request: Request, kind: "group" | "channel", key: string): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const ticket = new URL(request.url).searchParams.get("ticket");
  let session: Pick<SessionInfo, "userId" | "sessionId"> | null;
  let id: string;
  try {
    let issuedFor: string | null = null;
    if (ticket) {
      const redeemed = await redeemTicket(ticket);
      session = redeemed;
      issuedFor = redeemed?.target ?? null;
    } else session = await getSession(request.headers);
    if (!session) return new Response("Unauthorized", { status: 401 });
    const { userId } = session;
    id = kind === "group" ? (await groupRow(userId, key)).id : (await channelRow(userId, key)).id;
    // A ticket opens only the Group or Channel it was issued for.
    if (ticket && issuedFor !== `${kind}:${id}`) return new Response("Unauthorized", { status: 401 });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    if (error instanceof AccountStoppedError) return new Response("Unauthorized", { status: 401 });
    throw error;
  }
  const { userId } = session;
  logEvent("info", "ws.connect", { userId, kind, ...(kind === "group" ? { groupId: id } : { channelId: id }) });
  return openSocket(request, session, kind === "group" ? await groupStub(userId, id) : await channelStub(userId, id));
}

/** Every Bot slug of the User (for membership pickers and validation). */
export async function botSlugs(userId: string): Promise<string[]> {
  return (await listBots(userId)).map((b) => b.slug);
}
