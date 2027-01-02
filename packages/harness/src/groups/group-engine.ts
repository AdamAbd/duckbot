import { historyPage, pageEdges } from "../surfaces/history";
import {
  isNothingToReport,
  parseMentions,
  splitChatFiles,
  withChatFiles,
  withoutFileNames,
  type ChatFileState,
  type GroupRoute,
  type GroupMessage,
  type GroupState,
  type GroupView,
  type MemberBot,
  type PictureView,
  type Quote,
  type SentChatFile,
  type SurfaceMessageReactions,
  type SurfaceProblem,
  type SurfaceQuote,
  type SurfaceCard,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/group";
import { and, asc, desc, eq, gt, lt, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { errorFields, logEvent } from "../observability/log";
import { oneEmoji } from "../turn/reactions";
import {
  canGetBotReaction,
  changedPictures,
  earlierReactionNotes,
  fileStatesOf,
  firstLine,
  mergeFileStates,
  messageNotes,
  problemToSave,
  savedPictures,
  savedProblem,
  quoteToSave,
  resultCards,
  sameQuote,
  savedQuote,
  surfacePrompt,
  withPictureIds,
  type StartSurfaceRunInput,
  type StartSurfaceRunResult,
  type TranscriptLine,
  type SurfaceRunEvent,
} from "../team/surface";
import { reactionViews, SurfaceReactions } from "../team/surface-reactions";

/**
 * Group conversation logic (M6, harness.md "Surface"): one User and several Bots, four
 * Responder Modes, and a Round Limit. Bots reply one at a time, so each reply sees the replies
 * before it. Every Bot reply is a Surface Run on that Bot (own Policy, own Run budget).
 *
 * Responder Modes:
 * - `lead` (default): the lead Bot replies (or the `@mentioned` Bots). Bots may wake other Bots
 *   by `@mention` in their replies.
 * - `auto`: the Decision Model, else the Background Model, picks the Bots (or the `@mentioned` ones). Mentions chain.
 * - `all`: every Bot replies once, lead first. Replies never wake other Bots.
 * - `mention`: only `@mentioned` Bots reply. Mentions in Bot replies chain.
 *
 * Round Limit (Glossary): the maximum number of consecutive Bot replies before the User must
 * respond. When it is reached, the Group posts the Round Limit card and stops every Bot. The
 * User can `Continue 3 rounds` or `Request summary` (one lead reply, no chaining).
 */

export interface GroupConfig {
  group: GroupView;
  /** First name of the User, for the lead introduction. */
  userFirstName: string;
}

export interface GroupPorts {
  startRun(botId: string, input: StartSurfaceRunInput & { runId: string }): Promise<StartSurfaceRunResult>;
  /** Stop this reply. The Group does not wait for the answer. */
  stopRun(botId: string, runId: string): void;
  /** Archive and Delete: stop all work of these Bots for this Group. The Group does not wait for the answer. */
  stopAll(botIds: string[]): void;
  /** `auto` mode: the Decision Model or the Background Model selects the Bots. */
  route(text: string, members: ReadonlyArray<MemberBot>): Promise<GroupRoute>;
  /** Send changed messages to connected Surfaces (`duckbot.group-updated`). */
  changed(handoffBot?: string): void;
  now(): number;
}

type Db = DrizzleSqliteDODatabase<typeof schema>;

const STATE = {
  config: "config",
  count: "roundCount",
  extra: "extraRounds",
  reached: "roundLimitReached",
  /** Names of Bots that left, by id: their messages stay with the name. */
  former: "formerNames",
  /** Files that a Bot could not read in full, by file id. */
  files: "fileStates",
  /** The last reaction that each Bot read, by Bot id. */
  reactionsRead: "reactionsRead",
} as const;

export const SUMMARY_PROMPT = "Summarize the discussion so far in a few short lines for the User.";

export class GroupEngine {
  private readonly reactions: SurfaceReactions;

  constructor(
    private readonly db: Db,
    private readonly ports: GroupPorts,
  ) {
    this.reactions = new SurfaceReactions(db as never, schema.reactions);
  }

  // ------------------------------------------------------------------ state

  private get<T>(key: string, fallback: T): T {
    const row = this.db.select().from(schema.state).where(eq(schema.state.key, key)).get();
    return row ? (row.value as T) : fallback;
  }

  private set(key: string, value: unknown): void {
    const now = this.ports.now();
    this.db
      .insert(schema.state)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({ target: schema.state.key, set: { value, updatedAt: now } })
      .run();
  }

  config(): GroupConfig | null {
    return this.get<GroupConfig | null>(STATE.config, null);
  }

  private requireConfig(): GroupConfig {
    const config = this.config();
    if (!config) throw new Error("[not_found] Group not found");
    return config;
  }

  /** An archived Group takes no new message, from the User or from a Bot. */
  requireOpen(): GroupConfig {
    const config = this.requireConfig();
    if (config.group.archived) throw new Error("[conflict] This Group is archived");
    return config;
  }

  private limit(config: GroupConfig): number {
    return config.group.roundLimit + this.get<number>(STATE.extra, 0);
  }

  /** Store the directory data (Worker writes it after each change). Intros once, on create. */
  configure(config: GroupConfig, options: { introduce?: boolean } = {}): void {
    const before = this.config();
    const isNew = before === null;
    const left = (before?.group.members ?? []).filter((m) => !config.group.members.some((n) => n.id === m.id));
    if (left.length > 0) {
      this.set(STATE.former, { ...this.former(), ...Object.fromEntries(left.map((m) => [m.id, m.name])) });
    }
    this.set(STATE.config, config);
    if (config.group.archived && !before?.group.archived) this.stopMembers(config);
    if (isNew && options.introduce) this.introduce(config);
    this.ports.changed();
  }

  /** `Delete account`: stop all work. The Group is not archived, because the User can keep the account. */
  halt(): void {
    const config = this.config();
    if (config) this.stopMembers(config);
  }

  /** Delete: first as Archive, so that nothing new starts. If a later step fails, the Group stays archived here. */
  close(): void {
    const config = this.config();
    if (!config) return;
    const closed = { ...config, group: { ...config.group, archived: true } };
    this.set(STATE.config, closed);
    this.stopMembers(closed);
    this.ports.changed();
  }

  /**
   * Without its `work` row, a late event of a reply adds no message. A Run that ended has no row, but the work
   * that it handed to another Bot can continue. So each Bot that is or was a member gets the stop.
   */
  private stopMembers(config: GroupConfig): void {
    this.db.delete(schema.queue).run();
    this.db.delete(schema.work).run();
    this.ports.stopAll([...new Set([...config.group.members.map((m) => m.id), ...Object.keys(this.former())])]);
  }

  private former(): Record<string, string> {
    return this.get<Record<string, string>>(STATE.former, {});
  }

  /** Delete Bot: the Bot leaves the Group. Its messages stay; its queued and active replies go. */
  async removeMember(botId: string, nextLeadBotId: string | null): Promise<void> {
    const config = this.config();
    if (!config) return;
    this.db.delete(schema.queue).where(eq(schema.queue.botId, botId)).run();
    this.db.delete(schema.work).where(eq(schema.work.botId, botId)).run();
    const members = config.group.members.filter((m) => m.id !== botId);
    const leadBotId = config.group.leadBotId === botId ? nextLeadBotId : config.group.leadBotId;
    this.configure({ ...config, group: { ...config.group, members, leadBotId } });
    await this.pump();
  }

  /** I10: each Bot says one line; up to three Suggestion Chips under the last one (no Model call). */
  private introduce(config: GroupConfig): void {
    const { group } = config;
    const lead = group.members.find((m) => m.id === group.leadBotId) ?? group.members[0];
    const ordered = lead ? [lead, ...group.members.filter((m) => m.id !== lead.id)] : group.members;
    const topic =
      group.name
        .replace(/\s+team$/i, "")
        .trim()
        .toLowerCase() || "work";
    ordered.forEach((bot, i) => {
      const text =
        bot.id === lead?.id
          ? `Hi${config.userFirstName ? ` ${config.userFirstName}` : ""}, I lead this Group and keep the ${topic} on track.`
          : bot.isCopy
            ? "I help with this Group."
            : `I'm ${bot.name}. ${bot.description || "I help with this Group."}`;
      const chips =
        i === ordered.length - 1 ? [`Plan the ${topic} post`, "Find three examples", "Draft a timeline"] : [];
      this.append({ author: { kind: "bot", botId: bot.id }, text, kind: "intro", chips });
    });
  }

  // --------------------------------------------------------------- messages

  private readonly changedIds = new Set<string>();

  private append(input: {
    author: GroupMessage["author"];
    text: string;
    kind: GroupMessage["kind"];
    cards?: SurfaceCard[];
    chips?: string[];
    runId?: string | null;
    idempotencyKey?: string;
    quote?: SurfaceQuote | null;
    pictures?: PictureView[] | undefined;
    problem?: SurfaceProblem | null;
  }): string {
    const id = `gmsg_${crypto.randomUUID()}`;
    const seq =
      (this.db
        .select({ max: sql<number>`coalesce(max(${schema.messages.seq}), 0)` })
        .from(schema.messages)
        .get()?.max ?? 0) + 1;
    this.db
      .insert(schema.messages)
      .values({
        id,
        seq,
        authorKind: input.author.kind,
        botId: input.author.kind === "bot" ? input.author.botId : null,
        text: input.text,
        kind: input.kind,
        cards: input.cards ?? [],
        chips: input.chips ?? [],
        runId: input.runId ?? null,
        createdAt: this.ports.now(),
        idempotencyKey: input.idempotencyKey ?? null,
        quote: input.quote ?? null,
        pictures: input.pictures?.length ? input.pictures : null,
        problem: input.problem ?? null,
      })
      .run();
    this.changedIds.add(id);
    return id;
  }

  messages(ids?: string[]): GroupMessage[] {
    if (ids?.length === 0) return [];
    const config = this.config();
    const former = this.former();
    const states = this.get<Record<string, ChatFileState>>(STATE.files, {});
    const isMember = (id: string | null) => config?.group.members.some((m) => m.id === id) ?? false;
    const formerName = (id: string) => (isMember(id) ? undefined : former[id]);
    const reactions = this.reactions.all(ids);
    const quoteOf = (value: unknown) => {
      const quote = savedQuote(value);
      const name = quote?.botId ? formerName(quote.botId) : undefined;
      return quote ? { quote: { ...quote, ...(name ? { name } : {}) } } : {};
    };
    return this.db
      .select()
      .from(schema.messages)
      .where(ids && inArray(schema.messages.id, ids))
      .orderBy(asc(schema.messages.seq))
      .all()
      .map((r) => ({ ...r, ...(r.authorKind === "user" ? splitChatFiles(r.text) : { files: [] }) }))
      .map((r) => ({
        id: r.id,
        seq: r.seq,
        ...(r.authorKind === "user" && r.idempotencyKey ? { idempotencyKey: r.idempotencyKey } : {}),
        groupId: config?.group.id ?? "",
        author:
          r.authorKind === "bot"
            ? {
                kind: "bot" as const,
                botId: r.botId ?? "",
                ...(!isMember(r.botId) && former[r.botId ?? ""] ? { name: former[r.botId ?? ""] } : {}),
              }
            : r.authorKind === "user"
              ? { kind: "user" as const }
              : { kind: "system" as const },
        text: r.text,
        attachments: r.files,
        ...fileStatesOf(r.files, states),
        kind: r.kind,
        cards: (r.cards as SurfaceCard[]) ?? [],
        chips: (r.chips as string[]) ?? [],
        ...quoteOf(r.quote),
        ...(reactions.has(r.id) ? { reactions: reactionViews(reactions.get(r.id)!, formerName) } : {}),
        ...savedPictures(r.pictures),
        ...savedProblem(r.problem),
        ...(r.hasSteps && r.runId ? { stepsOf: r.runId } : {}),
        createdAt: new Date(r.createdAt).toISOString(),
      }));
  }

  takeChange() {
    const ids = [...this.changedIds];
    this.changedIds.clear();
    // Reserve one of the 100 SQL bindings for the Thread or its opening post.
    if (ids.length > 99) return undefined;
    return this.state(undefined, ids);
  }

  state(page?: string, ids?: string[]): GroupState {
    const m = schema.messages;
    const window = page
      ? historyPage(
          page,
          (id) => this.db.select({ seq: m.seq }).from(m).where(eq(m.id, id)).get(),
          (forward, bound, count) =>
            this.db
              .select({ id: m.id })
              .from(m)
              .where(bound === undefined ? undefined : forward ? gt(m.seq, bound) : lt(m.seq, bound))
              .orderBy(forward ? asc(m.seq) : desc(m.seq))
              .limit(count + 1)
              .all(),
        )
      : undefined;
    const config = this.requireConfig();
    return {
      group: config.group,
      messages: pageEdges(this.messages(window?.rows.map((r) => r.id) ?? ids), window),
      round: { count: this.get<number>(STATE.count, 0), limit: this.limit(config) },
      roundLimitReached: this.get<boolean>(STATE.reached, false),
      working: this.db
        .select()
        .from(schema.work)
        .all()
        .map((w) => ({
          botId: w.botId,
          runId: w.runId,
          status: w.status,
          step: w.step,
          startedAt: new Date(w.startedAt).toISOString(),
        })),
      next: this.db
        .select()
        .from(schema.queue)
        .orderBy(asc(schema.queue.seq))
        .all()
        .map((q) => q.botId),
    };
  }

  // ------------------------------------------------------------ User input

  async userMessage(
    text: string,
    idempotencyKey?: string,
    files: readonly SentChatFile[] = [],
    quote?: Quote,
  ): Promise<void> {
    if (this.saveUserMessage(text, idempotencyKey, files, quote)) await this.answerUser(text, files);
  }

  /**
   * Save the message before the server answers. False: a message with this key exists, so this is
   * a retry after a lost answer and no Bot must reply again.
   */
  saveUserMessage(
    message: string,
    idempotencyKey?: string,
    files: readonly SentChatFile[] = [],
    quoted?: Quote,
  ): boolean {
    const text = withChatFiles(message, files);
    const quote = quoteToSave(quoted, quoted && this.row(quoted.messageId));
    const saved = idempotencyKey
      ? this.db.select().from(schema.messages).where(eq(schema.messages.idempotencyKey, idempotencyKey)).get()
      : undefined;
    if (saved) {
      if (saved.text !== text || !sameQuote(savedQuote(saved.quote), quote))
        throw new Error("[conflict] This key belongs to another message");
      return false;
    }
    this.requireOpen();
    this.append({ author: { kind: "user" }, text, kind: "normal", idempotencyKey, quote });
    this.set(STATE.count, 0);
    this.set(STATE.extra, 0);
    this.set(STATE.reached, false);
    this.db.delete(schema.queue).run();
    this.ports.changed();
    return true;
  }

  private row(id: string) {
    return this.db.select().from(schema.messages).where(eq(schema.messages.id, id)).get();
  }

  /** The saved text of one Bot message, and its Bot. Also in an archived Group: it only reads data. */
  savedReply(messageId: string): { botId: string; text: string } {
    const message = this.row(messageId);
    if (message?.authorKind !== "bot" || !message.botId) throw new Error("[not_found] Message not found");
    return { botId: message.botId, text: message.text };
  }

  /** The User adds, changes or removes one reaction. It only saves data: it wakes no Bot and counts no round. */
  setReaction(messageId: string, sent: string | null): SurfaceMessageReactions {
    this.requireOpen();
    const emoji = sent === null ? null : oneEmoji(sent);
    if (sent !== null && emoji === null) throw new Error("[bad_request] Send one emoji");
    const message = this.row(messageId);
    if (!message || message.authorKind === "system") throw new Error("[not_found] Message not found");
    if (this.reactions.set(messageId, "user", emoji)) {
      this.changedIds.add(messageId);
      this.ports.changed();
    }
    return { messageId, reactions: this.messages([messageId])[0]?.reactions ?? [] };
  }

  /**
   * The Bot reacts to the message that it answers: the newest one at the start of its Run. False: it cannot,
   * or it reacted before, so the emoji stays a normal reply.
   */
  private reactAsBot(botId: string, emoji: string, startedAt: number): boolean {
    const message = this.db
      .select()
      .from(schema.messages)
      .where(and(ne(schema.messages.authorKind, "system"), lte(schema.messages.createdAt, startedAt)))
      .orderBy(desc(schema.messages.seq))
      .limit(1)
      .get();
    if (!canGetBotReaction(message) || message.botId === botId) return false;
    if (this.reactions.of(message.id).some((r) => r.author === botId)) return false;
    this.changedIds.add(message.id);
    return this.reactions.set(message.id, botId, emoji);
  }

  /** Wake the Bots that the Responder Mode selects for a saved User message. */
  async answerUser(text: string, files: readonly SentChatFile[] = []): Promise<void> {
    const config = this.requireConfig();
    const { group } = config;
    const members = group.members;
    const mentioned = parseMentions(withoutFileNames(text, files), members);
    const lead = group.leadBotId ?? members[0]?.id ?? null;
    let responders: string[] = [];
    let chain = true;
    switch (group.responderMode) {
      case "mention":
        responders = mentioned;
        break;
      case "all":
        responders = lead ? [lead, ...members.map((m) => m.id).filter((id) => id !== lead)] : members.map((m) => m.id);
        chain = false;
        break;
      case "lead":
        responders = mentioned.length > 0 ? mentioned : lead ? [lead] : [];
        break;
      case "auto": {
        if (mentioned.length > 0) responders = mentioned;
        else {
          const topic = text || `Attached files: ${files.map((f) => f.name).join(", ")}`;
          const slugs = await this.ports.route(topic, members).catch(() => null);
          if (slugs === "stopped") return;
          const picked = (slugs ?? []).map((s) => members.find((m) => m.slug === s)?.id).filter(Boolean) as string[];
          responders = picked.length > 0 ? picked : lead ? [lead] : [];
        }
        break;
      }
    }
    // The User can archive the Group while a Model selects the Bots.
    if (this.requireConfig().group.archived) return;
    for (const botId of responders) this.enqueue(botId, "reply", chain);
    this.ports.changed();
    await this.pump();
  }

  /** Round Limit card: `Continue 3 rounds`. Bots go on from the last reply (mentions, else the lead). */
  async continueRounds(rounds: number): Promise<void> {
    const config = this.requireOpen();
    // A second click or a retry: the User selected an action already.
    if (!this.get<boolean>(STATE.reached, false)) return;
    this.set(STATE.extra, this.get<number>(STATE.extra, 0) + rounds);
    this.set(STATE.reached, false);
    const last = [...this.messages()].reverse().find((m) => m.author.kind === "bot" && m.kind === "normal");
    const author = last?.author.kind === "bot" ? last.author.botId : null;
    const next = last ? parseMentions(last.text, config.group.members).filter((id) => id !== author) : [];
    const lead = config.group.leadBotId ?? config.group.members[0]?.id;
    const targets = next.length > 0 ? next : lead ? [lead] : [];
    for (const botId of targets) this.enqueue(botId, "reply", config.group.responderMode !== "all");
    this.ports.changed();
    await this.pump();
  }

  /** Round Limit card: `Request summary`. One reply of the lead, else of the next Bot that can reply. No chaining. */
  async requestSummary(): Promise<void> {
    const config = this.requireOpen();
    if (!this.get<boolean>(STATE.reached, false)) return;
    this.set(STATE.reached, false);
    this.enqueueSummary(config);
    this.ports.changed();
    await this.pump();
  }

  /** The next Bot for a summary, when `after` cannot give it: the lead first, then the other members. */
  private enqueueSummary(config: GroupConfig, after?: string): void {
    const ids = config.group.members.map((m) => m.id);
    const lead = config.group.leadBotId;
    const order = lead ? [lead, ...ids.filter((id) => id !== lead)] : ids;
    const botId = order[after ? order.indexOf(after) + 1 : 0];
    if (botId) this.enqueue(botId, "summary", false);
  }

  private enqueue(botId: string, purpose: "reply" | "summary", chain: boolean): void {
    const queued = this.db.select().from(schema.queue).all();
    if (queued.some((q) => q.botId === botId && q.purpose === purpose)) return;
    this.db.insert(schema.queue).values({ botId, purpose, chain }).run();
  }

  // ------------------------------------------------------------ the queue

  /** Start the next Bot reply, one at a time. Waiting (Approval) replies do not block others. */
  async pump(): Promise<void> {
    const config = this.config();
    if (!config) return;
    for (let guard = 0; guard < 50; guard += 1) {
      if (
        this.db
          .select()
          .from(schema.work)
          .all()
          .some((w) => w.status === "working")
      )
        return;
      const next = this.db.select().from(schema.queue).orderBy(asc(schema.queue.seq)).limit(1).get();
      if (!next) return;
      this.db.delete(schema.queue).where(eq(schema.queue.seq, next.seq)).run();
      const bot = config.group.members.find((m) => m.id === next.botId);
      if (!bot) continue;
      const count = this.get<number>(STATE.count, 0);
      if (next.purpose === "reply" && count >= this.limit(config)) {
        this.reachLimit();
        return;
      }
      // The work row exists before the Run starts, so a fast reply always finds it.
      const runId = `run_${crypto.randomUUID()}`;
      this.db
        .insert(schema.work)
        .values({
          runId,
          botId: bot.id,
          status: "working",
          step: null,
          purpose: next.purpose,
          chain: next.chain,
          messageId: null,
          startedAt: this.ports.now(),
        })
        .run();
      const lastReaction = this.reactions.lastSeq();
      const result = await this.ports
        .startRun(bot.id, { ...this.runInput(config, bot, next.purpose), runId })
        .catch((error: unknown): StartSurfaceRunResult => {
          logEvent("warn", "group.start_failed", { groupId: config.group.id, botId: bot.id, ...errorFields(error) });
          // The Bot can have the work although its answer is lost.
          this.ports.stopRun(bot.id, runId);
          return { status: "run-limit", runId };
        });
      if (result.status !== "started") {
        const waited = this.db.delete(schema.work).where(eq(schema.work.runId, runId)).returning().all();
        // The User archived the Group, or the Bot left it, while the Bot started.
        if (waited.length === 0) return;
        this.append({
          author: { kind: "system" },
          text: result.status === "paused" ? `${bot.name} is paused.` : `${bot.name} reached its daily Run limit.`,
          kind: "notice",
        });
        if (next.purpose === "summary") this.enqueueSummary(config, bot.id);
        this.ports.changed();
        continue;
      }
      this.set(STATE.reactionsRead, { ...this.reactionsRead(), [bot.id]: lastReaction });
      // An archive before the Run existed could not stop it.
      const kept = this.db.select().from(schema.work).where(eq(schema.work.runId, runId)).get();
      if (!kept) this.ports.stopRun(bot.id, runId);
      this.ports.changed();
      return;
    }
  }

  private reactionsRead(): Record<string, number> {
    return this.get<Record<string, number>>(STATE.reactionsRead, {});
  }

  private reachLimit(): void {
    this.db.delete(schema.queue).run();
    if (this.get<boolean>(STATE.reached, false)) return;
    this.set(STATE.reached, true);
    this.append({
      author: { kind: "system" },
      text: "Round limit reached",
      kind: "notice",
      cards: [{ type: "round-limit" }],
    });
    logEvent("info", "group.round_limit", { groupId: this.config()?.group.id ?? "" });
    this.ports.changed();
  }

  private runInput(config: GroupConfig, bot: MemberBot, purpose: "reply" | "summary"): StartSurfaceRunInput {
    const { group } = config;
    const all = this.messages().filter((m) => m.kind !== "notice");
    // Everything since this Bot's last message (at most the last 30 lines).
    let from = 0;
    all.forEach((m, i) => {
      if (m.author.kind === "bot" && m.author.botId === bot.id) from = i + 1;
    });
    const nameOf = (id: string) => group.members.find((b) => b.id === id)?.name ?? this.former()[id] ?? "Bot";
    const speaker = ({ author }: GroupMessage): TranscriptLine["speaker"] =>
      author.kind === "user" ? "User" : author.kind === "bot" ? { botName: nameOf(author.botId) } : "Group";
    const reader = { botId: bot.id, nameOf };
    const reactions = this.reactions.all();
    const read = all.slice(Math.max(from, all.length - 30));
    const lines = read.map((m) => ({
      speaker: speaker(m),
      text: withPictureIds(m.text, m.pictures),
      files: m.attachments,
      notes: messageNotes(m, reactions.get(m.id), reader),
    }));
    const newReactions = this.reactions
      .fromUserSince(this.reactionsRead()[bot.id] ?? 0)
      .filter((r) => !read.some((m) => m.id === r.messageId));
    const before = [earlierReactionNotes(newReactions, all, reader)];
    const others = group.members.filter((m) => m.id !== bot.id);
    const system = [
      `You are ${bot.isCopy ? "a shared Bot" : bot.name} in the Group "${group.name}" with the User and ${others.map((o) => (o.isCopy ? "a shared Bot" : `${o.name} (@${o.slug})`)).join(", ")}.`,
      group.leadBotId === bot.id ? "You lead this Group: you choose who speaks next." : "",
      "Reply with one short message. Mention another Bot with @slug only when you need it to answer.",
      `The Group stops after ${this.limit(config)} Bot replies in a row until the User answers.`,
    ]
      .filter(Boolean)
      .join(" ");
    return {
      kind: "group",
      targetId: group.id,
      threadId: `group:${group.id}`,
      prompt:
        surfacePrompt(lines, { before, ...(purpose === "summary" ? { after: SUMMARY_PROMPT } : {}) }) ||
        "The User opened the Group.",
      systemPrompt: system,
      meta: { purpose },
    };
  }

  // ------------------------------------------------------------ Bot events

  /** `Show steps` is on the last bubble of the Run. It can be the one before an Approval. */
  private placeShowSteps(runId: string): void {
    const last = this.db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.runId, runId), ne(schema.messages.text, "")))
      .orderBy(desc(schema.messages.seq))
      .limit(1)
      .get();
    if (last) this.changedIds.add(last.id);
    if (last) this.db.update(schema.messages).set({ hasSteps: true }).where(eq(schema.messages.id, last.id)).run();
  }

  /** For an answer of the Backup Model. One Run tells it one time, also when it waited for an Approval. */
  private answerProblem(event: Extract<SurfaceRunEvent, { type: "ended" }>): SurfaceProblem | null {
    const told = and(eq(schema.messages.runId, event.runId), isNotNull(schema.messages.problem));
    return this.db.select().from(schema.messages).where(told).get() ? null : problemToSave(event);
  }

  async botEvent(event: SurfaceRunEvent): Promise<void> {
    const config = this.config();
    if (!config) return;
    if (event.type === "files") {
      const saved = this.get<Record<string, ChatFileState>>(STATE.files, {});
      const states = mergeFileStates(saved, event.states);
      if (JSON.stringify(states) === JSON.stringify(saved)) return;
      this.set(STATE.files, states);
      for (const m of this.messages()) if (m.attachments.some((f) => f.id in event.states)) this.changedIds.add(m.id);
      this.ports.changed();
      return;
    }
    if (event.type === "pictures") {
      const rows = this.db.select().from(schema.messages).where(eq(schema.messages.runId, event.runId)).all();
      for (const { id, pictures: saved } of rows) {
        const pictures = changedPictures(saved, event.pictures);
        if (!pictures) continue;
        this.changedIds.add(id);
        this.db.update(schema.messages).set({ pictures }).where(eq(schema.messages.id, id)).run();
        this.ports.changed();
      }
      return;
    }
    const work = this.db.select().from(schema.work).where(eq(schema.work.runId, event.runId)).get();
    if (!work) return;
    switch (event.type) {
      case "step":
        this.db.update(schema.work).set({ step: event.step }).where(eq(schema.work.runId, event.runId)).run();
        this.ports.changed();
        return;
      case "approval":
        this.ports.changed();
        return;
      case "waiting": {
        const cards: SurfaceCard[] = [
          ...event.approvalIds.map((approvalId) => ({ type: "approval" as const, approvalId, bot: event.botSlug })),
          ...resultCards(event),
        ];
        const messageId = this.append({
          author: { kind: "bot", botId: event.botId },
          text: event.text,
          kind: "normal",
          cards,
          runId: event.runId,
          pictures: event.pictures,
          problem: problemToSave(event),
        });
        this.db
          .update(schema.work)
          .set({ status: "waiting", step: "Waiting for your approval", messageId })
          .where(eq(schema.work.runId, event.runId))
          .run();
        this.ports.changed();
        await this.pump();
        return;
      }
      case "ended": {
        const handoffBot = event.hasHandoff ? config.group.members.find((m) => m.id === event.botId)?.slug : undefined;
        this.db.delete(schema.work).where(eq(schema.work.runId, event.runId)).run();
        const bot = config.group.members.find((m) => m.id === event.botId);
        const cards = resultCards(event);
        const reacted =
          event.reaction !== undefined &&
          event.status === "done" &&
          work.purpose === "reply" &&
          cards.length === 0 &&
          !event.pictures?.length &&
          this.reactAsBot(event.botId, event.reaction, work.startedAt);
        const silent = reacted || !event.text.trim() || isNothingToReport(event.text);
        const text = event.status === "done" && !silent ? event.text : "";
        if (text || cards.length > 0 || event.pictures?.length) {
          this.append({
            author: { kind: "bot", botId: event.botId },
            text,
            kind: "normal",
            cards,
            runId: event.runId,
            pictures: event.pictures,
            problem: event.status === "done" ? this.answerProblem(event) : null,
          });
        }
        if (event.hasSteps) this.placeShowSteps(event.runId);
        if (event.status === "failed") {
          this.append({
            author: { kind: "system" },
            text: `${bot?.name ?? "A Bot"} couldn't finish.`,
            kind: "notice",
            problem: problemToSave(event),
          });
        }
        // A reaction is not a reply, so it is not a round.
        if (work.purpose === "reply" && !reacted) {
          const count = this.get<number>(STATE.count, 0) + 1;
          this.set(STATE.count, count);
          if (work.chain && event.status === "done" && !silent) {
            for (const id of parseMentions(event.text, config.group.members)) {
              if (id !== event.botId) this.enqueue(id, "reply", true);
            }
          }
          const queued = this.db.select().from(schema.queue).all().length > 0;
          if (count >= this.limit(config) && queued) this.reachLimit();
        }
        logEvent("info", "group.reply", {
          groupId: config.group.id,
          botId: event.botId,
          status: event.status,
          failedSteps: event.failedSteps,
          length: firstLine(event.text).length,
        });
        this.ports.changed(handoffBot);
        await this.pump();
        return;
      }
    }
  }
}
