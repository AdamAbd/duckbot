import { historyPage, pageEdges } from "../surfaces/history";
import {
  CHANNEL_ROUND_LIMIT,
  checkFileNames,
  isNothingToReport,
  parseMentions,
  SentChatFile,
  THREAD_SUMMARY_REQUEST,
  withoutFileNames,
  type ChatFileState,
  type ChannelPost,
  type ChannelState,
  type ChannelTriggerKind,
  type ChannelView,
  type PictureView,
  type PutDeskItemInput,
  type Quote,
  type SurfaceCard,
  type SurfaceMessageReactions,
  type SurfaceProblem,
  type SurfaceQuote,
  type ThreadDetail,
  type ThreadLabels,
  type ThreadSummary,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/channel";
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
import { reactionViews, SurfaceReactions, type StoredReaction } from "../team/surface-reactions";

/**
 * Channel logic (M6, async `Channel -> Thread -> Message`). The Channel view shows only each
 * Thread's opening message and a Reply Summary; replies open in the Thread Panel.
 *
 * Who replies:
 * - A new Thread fires the `new-thread` Channel Trigger: every subscribed Bot (not the author)
 *   wakes, plus the Bots the opening message mentions.
 * - A User reply wakes the mentioned Bots; else the Bot that opened the Thread; else the last Bot
 *   that replied; else the `new-thread` subscribers.
 * - A Bot reply may wake the Bots it mentions (chain). A Round Limit per Thread stops Bot-to-Bot
 *   loops: after `CHANNEL_ROUND_LIMIT` consecutive Bot replies, the Thread gets a notice and
 *   no Bot replies until the User replies.
 * - `label-change` and `task-ready` wake subscribed Bots (harness.md §4 internal Channel Triggers).
 *
 * Every Bot reply puts one Desk `channel-reply` item per Thread (`Done while you were away`).
 */

export interface ChannelConfig {
  channel: ChannelView;
}

export interface ChannelPorts {
  userPosted?(): void;
  startRun(botId: string, input: StartSurfaceRunInput & { runId: string }): Promise<StartSurfaceRunResult>;
  /** Stop this reply. The Channel does not wait for the answer. */
  stopRun(botId: string, runId: string): void;
  /** Archive and Delete: stop all work of these Bots for this Channel. The Channel does not wait for the answer. */
  stopAll(botIds: string[]): void;
  putDesk(item: PutDeskItemInput): Promise<void>;
  changed(threadId: string | null, handoffBot?: string): void;
  now(): number;
}

export interface LinkTaskInput {
  title: string;
  taskId: string;
  bot: string;
  threadId?: string;
  idempotencyKey?: string;
}

export interface ReplyInput {
  markdown: string;
  attachments?: SentChatFile[];
  quote?: Quote | undefined;
  idempotencyKey?: string;
}

type Db = DrizzleSqliteDODatabase<typeof schema>;

export class ChannelEngine {
  private readonly reactions: SurfaceReactions;

  constructor(
    private readonly db: Db,
    private readonly ports: ChannelPorts,
  ) {
    this.reactions = new SurfaceReactions(db as never, schema.reactions);
  }

  // ------------------------------------------------------------------ state

  config(): ChannelConfig | null {
    const row = this.db.select().from(schema.state).where(eq(schema.state.key, "config")).get();
    return row ? (row.value as ChannelConfig) : null;
  }

  private requireConfig(): ChannelConfig {
    const config = this.config();
    if (!config) throw new Error("[not_found] Channel not found");
    return config;
  }

  configure(config: ChannelConfig, options: { welcome?: boolean } = {}): void {
    const before = this.config();
    const isNew = before === null;
    const left = (before?.channel.members ?? []).filter((m) => !config.channel.members.some((n) => n.id === m.id));
    if (left.length > 0) {
      this.set("formerNames", { ...this.former(), ...Object.fromEntries(left.map((m) => [m.id, m.name])) });
    }
    this.set("config", config);
    if (config.channel.archived && !before?.channel.archived) this.stopMembers(config);
    if (isNew && options.welcome) this.welcome(config.channel);
    this.ports.changed(null);
  }

  /** `Delete account`: stop all work. The Channel is not archived, because the User can keep the account. */
  halt(): void {
    const config = this.config();
    if (config) this.stopMembers(config);
  }

  /** Delete: first as Archive, so that nothing new starts. If a later step fails, the Channel stays archived here. */
  close(): void {
    const config = this.config();
    if (!config) return;
    const closed = { channel: { ...config.channel, archived: true } };
    this.set("config", closed);
    this.stopMembers(closed);
    this.ports.changed(null);
  }

  /** As in a Group: without its `work` row, a late event of a reply adds no post. */
  private stopMembers(config: ChannelConfig): void {
    this.db.delete(schema.work).run();
    this.ports.stopAll([...new Set([...config.channel.members.map((m) => m.id), ...Object.keys(this.former())])]);
  }

  /** Files that a Bot could not read in full, by file id. */
  private fileStates(): Record<string, ChatFileState> {
    const row = this.db.select().from(schema.state).where(eq(schema.state.key, "fileStates")).get();
    return (row?.value as Record<string, ChatFileState> | undefined) ?? {};
  }

  private set(key: string, value: unknown): void {
    const now = this.ports.now();
    this.db
      .insert(schema.state)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({ target: schema.state.key, set: { value, updatedAt: now } })
      .run();
  }

  /** Names of Bots that left, by id: their posts stay with the name. */
  private former(): Record<string, string> {
    const row = this.db.select().from(schema.state).where(eq(schema.state.key, "formerNames")).get();
    return (row?.value as Record<string, string> | undefined) ?? {};
  }

  /** The name of a Bot that is no longer a member, else undefined. */
  private formerName(botId: string | null): string | undefined {
    if (!botId || this.config()?.channel.members.some((m) => m.id === botId)) return undefined;
    return this.former()[botId];
  }

  /** Delete Bot: the Bot leaves the Channel. Its posts stay; its active replies go. */
  removeMember(botId: string): void {
    const config = this.config();
    if (!config) return;
    this.db.delete(schema.work).where(eq(schema.work.botId, botId)).run();
    const members = config.channel.members.filter((m) => m.id !== botId);
    this.configure({ ...config, channel: { ...config.channel, members } });
  }

  /** I11: a welcome Thread. The first Bot opens it; the other Bots reply with one line each. */
  private welcome(channel: ChannelView): void {
    const [first, ...rest] = channel.members;
    if (!first) return;
    const threadId = this.createThread(
      { kind: "bot", botId: first.id },
      `Welcome to #${channel.slug}.${channel.description ? ` ${channel.description}` : ""}`,
      {},
      [],
    );
    for (const bot of rest) {
      this.addPost(
        threadId,
        { kind: "bot", botId: bot.id },
        bot.isCopy ? "I help in this Channel." : `I'm ${bot.name}. ${bot.description || "I help in this Channel."}`,
      );
    }
  }

  // ------------------------------------------------------------------ posts

  private nextSeq(threadId: string): number {
    return (
      (this.db
        .select({ max: sql<number>`coalesce(max(${schema.posts.seq}), 0)` })
        .from(schema.posts)
        .where(eq(schema.posts.threadId, threadId))
        .get()?.max ?? 0) + 1
    );
  }

  private readonly changedIds = new Set<string>();

  private addPost(
    threadId: string,
    author: ChannelPost["author"],
    markdown: string,
    extra: {
      attachments?: SentChatFile[];
      cards?: SurfaceCard[];
      runId?: string | null;
      idempotencyKey?: string;
      quote?: SurfaceQuote | null;
      pictures?: PictureView[] | undefined;
      problem?: SurfaceProblem | null;
    } = {},
  ): string {
    const id = `cpost_${crypto.randomUUID()}`;
    const now = this.ports.now();
    this.db
      .insert(schema.posts)
      .values({
        id,
        threadId,
        seq: this.nextSeq(threadId),
        authorKind: author.kind,
        botId: author.kind === "bot" ? author.botId : null,
        markdown,
        attachments: checkFileNames(markdown, extra.attachments ?? []),
        cards: extra.cards ?? [],
        runId: extra.runId ?? null,
        createdAt: now,
        idempotencyKey: extra.idempotencyKey ?? null,
        quote: extra.quote ?? null,
        pictures: extra.pictures?.length ? extra.pictures : null,
        problem: extra.problem ?? null,
      })
      .run();
    this.db.update(schema.threads).set({ updatedAt: now }).where(eq(schema.threads.id, threadId)).run();
    this.changedIds.add(id);
    return id;
  }

  private createThread(
    author: ChannelPost["author"],
    markdown: string,
    labels: ThreadLabels,
    attachments: SentChatFile[],
    cards: SurfaceCard[] = [],
    idempotencyKey?: string,
  ): string {
    const threadId = `cthr_${crypto.randomUUID()}`;
    const now = this.ports.now();
    this.db
      .insert(schema.threads)
      .values({ id: threadId, openingPostId: "", labels, createdAt: now, updatedAt: now })
      .run();
    const postId = this.addPost(threadId, author, markdown, { attachments, cards, idempotencyKey });
    this.db.update(schema.threads).set({ openingPostId: postId }).where(eq(schema.threads.id, threadId)).run();
    return threadId;
  }

  private toPost(
    channelId: string,
    r: typeof schema.posts.$inferSelect,
    reactions: readonly StoredReaction[] = this.reactions.of(r.id),
  ): ChannelPost {
    const quote = savedQuote(r.quote);
    const quoteName = this.formerName(quote?.botId ?? null);
    const name = r.authorKind === "bot" ? this.formerName(r.botId) : undefined;
    const attachments = filesOf(r);
    return {
      id: r.id,
      seq: r.seq,
      ...(r.authorKind === "user" && r.idempotencyKey ? { idempotencyKey: r.idempotencyKey } : {}),
      channelId,
      threadId: r.threadId,
      author:
        r.authorKind === "bot"
          ? { kind: "bot", botId: r.botId ?? "", ...(name ? { name } : {}) }
          : r.authorKind === "user"
            ? { kind: "user" }
            : { kind: "system" },
      markdown: r.markdown,
      attachments,
      ...(attachments.length > 0 ? fileStatesOf(attachments, this.fileStates()) : {}),
      cards: (r.cards as SurfaceCard[]) ?? [],
      ...(quote ? { quote: { ...quote, ...(quoteName ? { name: quoteName } : {}) } } : {}),
      ...(reactions.length > 0 ? { reactions: reactionViews(reactions, (id) => this.formerName(id)) } : {}),
      ...savedPictures(r.pictures),
      ...savedProblem(r.problem),
      ...(r.hasSteps && r.runId ? { stepsOf: r.runId } : {}),
      createdAt: new Date(r.createdAt).toISOString(),
    };
  }

  private threadPosts(threadId: string, ids?: string[]): Array<typeof schema.posts.$inferSelect> {
    return this.db
      .select()
      .from(schema.posts)
      .where(and(eq(schema.posts.threadId, threadId), ids && inArray(schema.posts.id, ids)))
      .orderBy(asc(schema.posts.seq))
      .all();
  }

  private summary(
    channelId: string,
    t: typeof schema.threads.$inferSelect,
    reactions: ReadonlyMap<string, StoredReaction[]>,
  ): ThreadSummary {
    const p = schema.posts;
    const opening = this.toPost(channelId, this.row(t.openingPostId)!, reactions.get(t.openingPostId) ?? []);
    const scope = eq(p.threadId, t.id);
    // Count every reply, but read no reply text for the summary.
    const authors = this.db
      .select({
        kind: p.authorKind,
        bot: p.botId,
        count: sql<number>`count(*)`,
        last: sql<number>`max(${p.createdAt})`,
      })
      .from(p)
      .where(and(scope, ne(p.id, t.openingPostId), ne(p.authorKind, "system")))
      .groupBy(p.authorKind, p.botId)
      .orderBy(sql`min(${p.seq})`)
      .all();
    const lastUser = this.db
      .select({ seq: p.seq })
      .from(p)
      .where(and(scope, eq(p.authorKind, "user")))
      .orderBy(desc(p.seq))
      .limit(1)
      .get();
    const failures = this.db
      .select()
      .from(p)
      .where(and(scope, gt(p.seq, lastUser?.seq ?? 0), eq(p.authorKind, "system"), isNotNull(p.problem)))
      .orderBy(asc(p.seq))
      .all()
      .map((row) => this.toPost(channelId, row, []));
    return {
      id: t.id,
      seq: this.db
        .select({ seq: sql<number>`rowid` })
        .from(schema.threads)
        .where(eq(schema.threads.id, t.id))
        .get()!.seq,
      labels: (t.labels as ThreadLabels) ?? {},
      opening,
      replies: {
        replyCount: authors.reduce((n, r) => n + r.count, 0),
        replierIds: authors.map((r) => (r.kind === "bot" ? r.bot! : "user")),
        lastReplyAt: authors.length ? new Date(Math.max(...authors.map((r) => r.last))).toISOString() : null,
      },
      ...(failures.length > 0 ? { failures } : {}),
      createdAt: new Date(t.createdAt).toISOString(),
    };
  }

  takeChange(threadId: string | null) {
    const ids = [...this.changedIds];
    this.changedIds.clear();
    // Reserve one of the 100 SQL bindings for the Thread or its opening post.
    if (ids.length > 99) return undefined;
    const affected = new Set(ids.map((id) => this.row(id)!.threadId));
    if (threadId) affected.add(threadId);
    const details = [...affected].map((id) => this.thread(id, undefined, ids));
    return {
      channel: this.requireConfig().channel,
      working: this.working(),
      threads: details.map((d) => d.thread),
      details,
    };
  }

  state(page?: string): ChannelState {
    const { channel } = this.requireConfig();
    // Threads are append-only. SQLite assigns a different rowid even for simultaneous openings.
    const t = schema.threads,
      seq = sql<number>`rowid`;
    const window = page
      ? historyPage(
          page,
          (id) =>
            this.db
              .select({ seq })
              .from(t)
              .where(sql`${t.id} = ${id} or ${t.openingPostId} = ${id}`)
              .get(),
          (forward, bound, count) =>
            this.db
              .select()
              .from(t)
              .where(bound === undefined ? undefined : forward ? gt(seq, bound) : lt(seq, bound))
              .orderBy(forward ? asc(seq) : desc(seq))
              .limit(count + 1)
              .all(),
        )
      : undefined;
    const threads = window?.rows ?? this.db.select().from(t).orderBy(asc(seq)).all();
    const reactions = this.reactions.all(window?.rows.map((r) => r.openingPostId));
    return {
      channel,
      threads: pageEdges(
        threads.filter((t) => t.openingPostId).map((t) => this.summary(channel.id, t, reactions)),
        window,
      ),
      working: this.working(),
    };
  }

  private working() {
    return this.db
      .select()
      .from(schema.work)
      .all()
      .map((w) => ({
        botId: w.botId,
        runId: w.runId,
        threadId: w.threadId,
        status: w.status,
        step: w.step,
        startedAt: new Date(w.startedAt).toISOString(),
      }));
  }

  thread(threadId: string, page?: string, ids?: string[]): ThreadDetail {
    const { channel } = this.requireConfig();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) throw new Error("[not_found] Thread not found");
    const p = schema.posts,
      scope = and(eq(p.threadId, threadId), ne(p.id, t.openingPostId));
    const window = page
      ? historyPage(
          page,
          (id) =>
            this.db
              .select({ seq: p.seq })
              .from(p)
              .where(and(scope, eq(p.id, id)))
              .get(),
          (forward, bound, count) =>
            this.db
              .select()
              .from(p)
              .where(and(scope, bound === undefined ? undefined : forward ? gt(p.seq, bound) : lt(p.seq, bound)))
              .orderBy(forward ? asc(p.seq) : desc(p.seq))
              .limit(count + 1)
              .all(),
        )
      : undefined;
    const rows = window?.rows ?? this.threadPosts(threadId, ids).filter((r) => r.id !== t.openingPostId);
    const reactions = this.reactions.all(page || ids ? [t.openingPostId, ...rows.map((r) => r.id)] : undefined);
    const summary = this.summary(channel.id, t, reactions);
    return {
      thread: summary,
      replies: pageEdges(
        rows.map((r) => this.toPost(channel.id, r, reactions.get(r.id) ?? [])),
        window,
      ),
      roundLimitReached: t.roundLimitReached,
      working: this.db
        .select()
        .from(schema.work)
        .where(eq(schema.work.threadId, threadId))
        .all()
        .map((w) => ({
          botId: w.botId,
          runId: w.runId,
          status: w.status,
          step: w.step,
          startedAt: new Date(w.startedAt).toISOString(),
        })),
    };
  }

  // ------------------------------------------------------------- User input

  /**
   * The post that already has this key: the request is a retry after a lost answer. A key with
   * another text, other files, or another place is refused, so no text is lost in silence.
   */
  private savedPost(
    key: string | undefined,
    markdown: string,
    threadId: string | null,
    files: readonly SentChatFile[] = [],
    quote: SurfaceQuote | null = null,
  ) {
    if (!key) return undefined;
    const post = this.db.select().from(schema.posts).where(eq(schema.posts.idempotencyKey, key)).get();
    if (!post) return undefined;
    const thread = this.db.select().from(schema.threads).where(eq(schema.threads.id, post.threadId)).get();
    const samePlace = thread?.openingPostId === post.id ? threadId === null : threadId === post.threadId;
    const ids = (list: readonly SentChatFile[]) => list.map((f) => f.id).join();
    if (
      !samePlace ||
      post.markdown !== markdown ||
      ids(filesOf(post)) !== ids(files) ||
      !sameQuote(savedQuote(post.quote), quote)
    )
      throw new Error("[conflict] This key belongs to another message");
    return post;
  }

  /** An archived Channel takes no new post, from the User, a Bot, or a Task. */
  requireOpen(): ChannelConfig {
    const config = this.requireConfig();
    if (config.channel.archived) throw new Error("[conflict] This Channel is archived");
    return config;
  }

  /** New Thread by the User (or, with `botId`, by a Bot: `post_to_channel`, Routine output). */
  async postThread(input: {
    markdown: string;
    labels?: ThreadLabels;
    attachments?: SentChatFile[];
    botId?: string;
    /** False: do not wake other Bots (Routine output that already ran). Default true. */
    wake?: boolean;
    idempotencyKey?: string;
    /** Called once the Thread row exists (before Bots wake). */
    onCreated?: (threadId: string) => void;
  }): Promise<string> {
    const config = this.requireConfig();
    const saved = this.savedPost(input.idempotencyKey, input.markdown, null, input.attachments);
    if (saved) {
      input.onCreated?.(saved.threadId);
      return saved.threadId;
    }
    this.requireOpen();
    const author: ChannelPost["author"] = input.botId ? { kind: "bot", botId: input.botId } : { kind: "user" };
    const threadId = this.createThread(
      author,
      input.markdown,
      input.labels ?? {},
      input.attachments ?? [],
      [],
      input.idempotencyKey,
    );
    if (!input.botId) this.ports.userPosted?.();
    input.onCreated?.(threadId);
    this.ports.changed(null);
    if (input.botId) {
      const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get()!;
      // A Bot-opened Thread counts as the first Bot round.
      this.db.update(schema.threads).set({ botStreak: 1 }).where(eq(schema.threads.id, t.id)).run();
      await this.deskReply(config, threadId, input.botId, input.markdown);
    }
    if (input.wake !== false) {
      const mentioned = parseMentions(
        withoutFileNames(input.markdown, input.attachments ?? []),
        config.channel.members,
      );
      const targets = unique([...this.subscribers(config, "new-thread"), ...mentioned]).filter(
        (id) => id !== input.botId,
      );
      for (const botId of targets)
        await this.startReply(config, threadId, botId, { trigger: "new-thread", chain: true });
    }
    this.ports.changed(threadId);
    return threadId;
  }

  async postReply(threadId: string, input: ReplyInput): Promise<string> {
    const { postId, created } = this.saveReply(threadId, input);
    if (created) await this.answerReply(threadId, input.markdown, input.attachments);
    return postId;
  }

  /**
   * Save a User reply before the server answers. `created` false: a reply with this key exists, so
   * no Bot must reply again.
   */
  saveReply(threadId: string, input: ReplyInput): { postId: string; created: boolean } {
    this.requireConfig();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) throw new Error("[not_found] Thread not found");
    const original = input.quote && this.row(input.quote.messageId);
    // Only a message of the same Thread.
    const quote = quoteToSave(input.quote, original?.threadId === threadId ? original : undefined);
    const saved = this.savedPost(input.idempotencyKey, input.markdown, threadId, input.attachments, quote);
    if (saved) return { postId: saved.id, created: false };
    this.requireOpen();
    const postId = this.addPost(threadId, { kind: "user" }, input.markdown, {
      attachments: input.attachments,
      idempotencyKey: input.idempotencyKey,
      quote,
    });
    this.db
      .update(schema.threads)
      .set({ botStreak: 0, extraRounds: 0, roundLimitReached: false })
      .where(eq(schema.threads.id, threadId))
      .run();
    this.ports.changed(threadId);
    return { postId, created: true };
  }

  private row(id: string) {
    return this.db.select().from(schema.posts).where(eq(schema.posts.id, id)).get();
  }

  /** The saved text of one Bot post or reply, and its Bot. Also in an archived Channel: it only reads data. */
  savedReply(messageId: string): { botId: string; text: string } {
    const post = this.row(messageId);
    if (post?.authorKind !== "bot" || !post.botId) throw new Error("[not_found] Message not found");
    return { botId: post.botId, text: post.markdown };
  }

  /** The User adds, changes or removes one reaction. It only saves data: it wakes no Bot and counts no round. */
  setReaction(messageId: string, sent: string | null): SurfaceMessageReactions {
    const { channel } = this.requireOpen();
    const emoji = sent === null ? null : oneEmoji(sent);
    if (sent !== null && emoji === null) throw new Error("[bad_request] Send one emoji");
    const post = this.row(messageId);
    if (!post || post.authorKind === "system") throw new Error("[not_found] Message not found");
    if (this.reactions.set(messageId, "user", emoji)) {
      this.changedIds.add(messageId);
      this.ports.changed(post.threadId);
    }
    return { messageId, reactions: this.toPost(channel.id, post).reactions ?? [] };
  }

  /** As in a Group: the Bot reacts to the newest message at the start of its Run. */
  private reactAsBot(threadId: string, botId: string, emoji: string, startedAt: number): boolean {
    const { posts } = schema;
    const post = this.db
      .select()
      .from(posts)
      .where(and(eq(posts.threadId, threadId), ne(posts.authorKind, "system"), lte(posts.createdAt, startedAt)))
      .orderBy(desc(posts.seq))
      .limit(1)
      .get();
    if (!canGetBotReaction(post) || post.botId === botId) return false;
    if (this.reactions.of(post.id).some((r) => r.author === botId)) return false;
    this.changedIds.add(post.id);
    return this.reactions.set(post.id, botId, emoji);
  }

  /** `Show steps` is on the last bubble of the Run. It can be the one before an Approval. */
  private placeShowSteps(runId: string): void {
    const last = this.db
      .select()
      .from(schema.posts)
      .where(and(eq(schema.posts.runId, runId), ne(schema.posts.markdown, "")))
      .orderBy(desc(schema.posts.seq))
      .limit(1)
      .get();
    if (last) this.changedIds.add(last.id);
    if (last) this.db.update(schema.posts).set({ hasSteps: true }).where(eq(schema.posts.id, last.id)).run();
  }

  /** Wake the Bots that answer a saved User reply. */
  async answerReply(threadId: string, markdown: string, files: readonly SentChatFile[] = []): Promise<void> {
    const config = this.requireConfig();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) return;
    const members = config.channel.members;
    const mentioned = parseMentions(withoutFileNames(markdown, files), members);
    let targets = mentioned;
    if (targets.length === 0) {
      const posts = this.threadPosts(threadId);
      const opening = posts.find((p) => p.id === t.openingPostId);
      const lastBot = [...posts].reverse().find((p) => p.authorKind === "bot" && p.botId);
      const pick =
        opening?.authorKind === "bot" && opening.botId && members.some((m) => m.id === opening.botId)
          ? opening.botId
          : lastBot?.botId && members.some((m) => m.id === lastBot.botId)
            ? lastBot.botId
            : null;
      targets = pick ? [pick] : this.subscribers(config, "new-thread");
    }
    // Round Limit card `Request summary`: one Bot answers, and its answer wakes no other Bot.
    const summary = markdown === THREAD_SUMMARY_REQUEST;
    if (summary) targets = [...targets, ...members.map((m) => m.id)];
    for (const botId of unique(targets)) {
      const started = await this.startReply(config, threadId, botId, { trigger: null, chain: !summary });
      if (summary && started) break;
    }
    this.ports.changed(threadId);
  }

  /** A Bot replies in a Thread with the `post_to_channel` tool (counts as a Bot round). */
  async botReply(threadId: string, botId: string, markdown: string): Promise<void> {
    const config = this.requireConfig();
    this.requireOpen();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) throw new Error("[not_found] Thread not found");
    if (t.roundLimitReached) throw new Error("[conflict] This Thread reached its Round limit");
    this.addPost(threadId, { kind: "bot", botId }, markdown);
    this.db
      .update(schema.threads)
      .set({ botStreak: t.botStreak + 1 })
      .where(eq(schema.threads.id, threadId))
      .run();
    await this.deskReply(config, threadId, botId, markdown);
    this.ports.changed(threadId);
  }

  async setLabels(threadId: string, labels: ThreadLabels): Promise<void> {
    const config = this.requireOpen();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) throw new Error("[not_found] Thread not found");
    const before = JSON.stringify(t.labels ?? {});
    this.db
      .update(schema.threads)
      .set({ labels, updatedAt: this.ports.now() })
      .where(eq(schema.threads.id, threadId))
      .run();
    if (before !== JSON.stringify(labels)) {
      for (const botId of this.subscribers(config, "label-change")) {
        await this.startReply(config, threadId, botId, { trigger: "label-change", chain: false });
      }
    }
    this.ports.changed(threadId);
  }

  /**
   * `task-ready` Channel Trigger (M7): a Task became ready (every dependency is done and no one
   * holds it). With `threadId` (the Task's linked Thread) a notice with the Task card goes into
   * that Thread; else a new Thread opens. Subscribed Bots wake in that Thread.
   */
  async taskReady(input: { title: string; taskId: string; threadId?: string; bot?: string }): Promise<string | null> {
    const config = this.requireConfig();
    if (config.channel.archived) return null;
    const subscribers = this.subscribers(config, "task-ready");
    const card: SurfaceCard[] = input.bot
      ? [{ type: "task", taskId: input.taskId, title: input.title.slice(0, 200), bot: input.bot }]
      : [];
    const existing = input.threadId
      ? this.db.select().from(schema.threads).where(eq(schema.threads.id, input.threadId)).get()
      : undefined;
    let threadId: string;
    if (existing) {
      threadId = existing.id;
      this.addPost(threadId, { kind: "system" }, `Task ready: ${input.title}`, { cards: card });
    } else {
      if (subscribers.length === 0) return null;
      threadId = this.createThread(
        { kind: "system" },
        `Task ready: ${input.title}`,
        { task: input.taskId.slice(0, 64) },
        [],
        card,
      );
    }
    for (const botId of subscribers)
      await this.startReply(config, threadId, botId, { trigger: "task-ready", chain: false });
    this.ports.changed(threadId);
    return threadId;
  }

  /**
   * M7 Task detail `Discuss`: open a Thread about a Task (User author) with the Task card, or add
   * the card to an existing Thread. Does not wake Bots (the User writes next).
   */
  linkTask(input: LinkTaskInput): string {
    this.requireConfig();
    const { idempotencyKey } = input;
    const markdown = `${input.threadId ? "Linked Task" : "Task"}: ${input.title}`;
    const saved = this.savedPost(idempotencyKey, markdown, input.threadId ?? null);
    if (saved) return saved.threadId;
    this.requireOpen();
    const card: SurfaceCard[] = [
      { type: "task", taskId: input.taskId, title: input.title.slice(0, 200), bot: input.bot },
    ];
    if (input.threadId) {
      const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, input.threadId)).get();
      if (!t) throw new Error("[not_found] Thread not found");
      this.addPost(t.id, { kind: "system" }, markdown, { cards: card, idempotencyKey });
      this.ports.changed(t.id);
      return t.id;
    }
    // The Task card carries the Task id; no `task=` label, so the Thread stays calm.
    const threadId = this.createThread({ kind: "user" }, markdown, {}, [], card, idempotencyKey);
    this.ports.changed(null);
    return threadId;
  }

  private subscribers(config: ChannelConfig, kind: ChannelTriggerKind): string[] {
    return config.channel.members.filter((m) => m.subscriptions.includes(kind)).map((m) => m.id);
  }

  // ------------------------------------------------------------ Bot replies

  private limitOf(t: typeof schema.threads.$inferSelect): number {
    return CHANNEL_ROUND_LIMIT + t.extraRounds;
  }

  /** False: the Bot cannot reply now. */
  private async startReply(
    config: ChannelConfig,
    threadId: string,
    botId: string,
    opts: { trigger: ChannelTriggerKind | null; chain: boolean },
  ): Promise<boolean> {
    const bot = config.channel.members.find((m) => m.id === botId);
    if (!bot) return false;
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    // The User can archive the Channel while an earlier Bot starts.
    if (!t || t.roundLimitReached || this.requireConfig().channel.archived) return false;
    const busy = this.db
      .select()
      .from(schema.work)
      .where(and(eq(schema.work.threadId, threadId), eq(schema.work.botId, botId)))
      .get();
    if (busy) return false;
    // The work row exists before the Run starts, so a fast reply always finds it.
    const runId = `run_${crypto.randomUUID()}`;
    this.db
      .insert(schema.work)
      .values({
        runId,
        botId,
        threadId,
        status: "working",
        step: null,
        chain: opts.chain,
        postId: null,
        startedAt: this.ports.now(),
      })
      .run();
    const lastReaction = this.reactions.lastSeq();
    const result = await this.ports
      .startRun(botId, { ...this.runInput(config, threadId, bot.id, opts.trigger), runId })
      .catch((error: unknown): StartSurfaceRunResult => {
        logEvent("warn", "channel.start_failed", { channelId: config.channel.id, botId, ...errorFields(error) });
        // The Bot can have the work although its answer is lost.
        this.ports.stopRun(botId, runId);
        return { status: "run-limit", runId };
      });
    if (result.status !== "started") {
      const waited = this.db.delete(schema.work).where(eq(schema.work.runId, runId)).returning().all();
      if (waited.length === 0) return false;
      this.addPost(
        threadId,
        { kind: "system" },
        result.status === "paused" ? `${bot.name} is paused.` : `${bot.name} reached its daily Run limit.`,
      );
      return false;
    }
    this.set(reactionsReadKey(threadId, botId), lastReaction);
    // An archive before the Run existed could not stop it.
    const kept = this.db.select().from(schema.work).where(eq(schema.work.runId, runId)).get();
    if (!kept) this.ports.stopRun(botId, runId);
    logEvent("info", "channel.trigger", {
      channelId: config.channel.id,
      botId,
      trigger: opts.trigger ?? "reply",
    });
    return true;
  }

  private runInput(
    config: ChannelConfig,
    threadId: string,
    botId: string,
    trigger: ChannelTriggerKind | null,
  ): StartSurfaceRunInput {
    const { channel } = config;
    const bot = channel.members.find((m) => m.id === botId)!;
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get()!;
    const all = this.threadPosts(threadId);
    const posts = all.slice(-30);
    const nameOf = (id: string | null) =>
      channel.members.find((m) => m.id === id)?.name ?? this.formerName(id) ?? "Bot";
    const speaker = (p: typeof schema.posts.$inferSelect): TranscriptLine["speaker"] =>
      p.authorKind === "user" ? "User" : p.authorKind === "bot" ? { botName: nameOf(p.botId) } : "Channel";
    const reader = { botId, nameOf };
    const reactions = this.reactions.all();
    const newReactions = this.reactions
      .fromUserSince(this.reactionsRead(threadId, botId))
      .filter((r) => !posts.some((p) => p.id === r.messageId));
    const earlier = earlierReactionNotes(
      newReactions,
      all
        .slice(0, -30)
        .map((p) => this.toPost(channel.id, p, []))
        .map((p) => ({ ...p, text: p.markdown })),
      reader,
    );
    const labels = Object.entries((t.labels as ThreadLabels) ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    const answered = posts.map((p) => p.botId).lastIndexOf(botId);
    const lines = posts.map((p, i) => ({
      speaker: speaker(p),
      text: withPictureIds(p.markdown, savedPictures(p.pictures).pictures),
      files: filesOf(p),
      answered: i < answered,
      notes: messageNotes({ quote: savedQuote(p.quote) ?? undefined }, reactions.get(p.id), reader),
    }));
    const reason =
      trigger === "new-thread"
        ? "A new Thread opened in the Channel."
        : trigger === "label-change"
          ? `The Thread labels changed to: ${labels || "(none)"}.`
          : trigger === "task-ready"
            ? "A Task is ready for you."
            : "";
    const others = channel.members.filter((m) => m.id !== botId);
    return {
      kind: "channel",
      targetId: channel.id,
      threadId: `channel:${channel.id}:${threadId}`,
      prompt: surfacePrompt(lines, { before: [reason, labels ? `Labels: ${labels}` : "", earlier] }),
      systemPrompt: [
        `You are ${bot.isCopy ? "a shared Bot" : bot.name} in the Channel #${channel.name}${channel.description ? ` (${channel.description})` : ""}.`,
        others.length > 0
          ? `Other Bots here: ${others.map((o) => (o.isCopy ? "a shared Bot" : `${o.name} (@${o.slug})`)).join(", ")}.`
          : "",
        "Reply in this Thread with one short Markdown message, or reply NOTHING_TO_REPORT when you have nothing to add.",
        "Mention another Bot with @slug only when you need it to answer.",
      ]
        .filter(Boolean)
        .join(" "),
      meta: { threadId, trigger: trigger ?? "reply" },
    };
  }

  private reactionsRead(threadId: string, botId: string): number {
    const key = reactionsReadKey(threadId, botId);
    return (this.db.select().from(schema.state).where(eq(schema.state.key, key)).get()?.value as number) ?? 0;
  }

  /** For an answer of the Backup Model. One Run tells it one time, also when it waited for an Approval. */
  private answerProblem(event: Extract<SurfaceRunEvent, { type: "ended" }>): SurfaceProblem | null {
    const told = and(eq(schema.posts.runId, event.runId), isNotNull(schema.posts.problem));
    return this.db.select().from(schema.posts).where(told).get() ? null : problemToSave(event);
  }

  async botEvent(event: SurfaceRunEvent): Promise<void> {
    const config = this.config();
    if (!config) return;
    const work = this.db.select().from(schema.work).where(eq(schema.work.runId, event.runId)).get();
    if (event.type === "files") {
      const saved = this.fileStates();
      const states = mergeFileStates(saved, event.states);
      if (JSON.stringify(states) === JSON.stringify(saved)) return;
      this.set("fileStates", states);
      for (const p of this.db.select().from(schema.posts).all())
        if (filesOf(p).some((f) => f.id in event.states)) this.changedIds.add(p.id);
      this.ports.changed(work?.threadId ?? null);
      return;
    }
    if (event.type === "pictures") {
      const rows = this.db.select().from(schema.posts).where(eq(schema.posts.runId, event.runId)).all();
      for (const { id, threadId, pictures: saved } of rows) {
        const pictures = changedPictures(saved, event.pictures);
        if (!pictures) continue;
        this.changedIds.add(id);
        this.db.update(schema.posts).set({ pictures }).where(eq(schema.posts.id, id)).run();
        this.ports.changed(threadId);
      }
      return;
    }
    if (!work) return;
    const threadId = work.threadId;
    switch (event.type) {
      case "step":
        this.db.update(schema.work).set({ step: event.step }).where(eq(schema.work.runId, event.runId)).run();
        this.ports.changed(threadId);
        return;
      case "approval":
        this.ports.changed(threadId);
        return;
      case "waiting": {
        const postId = this.addPost(threadId, { kind: "bot", botId: event.botId }, event.text, {
          cards: [
            ...event.approvalIds.map((approvalId) => ({ type: "approval" as const, approvalId, bot: event.botSlug })),
            ...resultCards(event),
          ],
          runId: event.runId,
          pictures: event.pictures,
          problem: problemToSave(event),
        });
        this.db
          .update(schema.work)
          .set({ status: "waiting", step: "Waiting for your approval", postId })
          .where(eq(schema.work.runId, event.runId))
          .run();
        this.ports.changed(threadId);
        return;
      }
      case "ended": {
        const handoffBot = event.hasHandoff
          ? config.channel.members.find((m) => m.id === event.botId)?.slug
          : undefined;
        this.db.delete(schema.work).where(eq(schema.work.runId, event.runId)).run();
        const silent = !event.text.trim() || isNothingToReport(event.text);
        const cards = resultCards(event);
        const { pictures = [] } = event;
        const answerProblem = event.status === "done" ? this.answerProblem(event) : null;
        const reacted =
          event.reaction !== undefined &&
          event.status === "done" &&
          cards.length === 0 &&
          pictures.length === 0 &&
          this.reactAsBot(threadId, event.botId, event.reaction, work.startedAt);
        if (event.status !== "done" || silent || reacted) {
          if (cards.length > 0 || pictures.length > 0)
            this.addPost(threadId, { kind: "bot", botId: event.botId }, "", {
              cards,
              pictures,
              runId: event.runId,
              problem: answerProblem,
            });
          if (event.hasSteps) this.placeShowSteps(event.runId);
          if (event.status === "failed") {
            const bot = config.channel.members.find((m) => m.id === event.botId);
            this.addPost(threadId, { kind: "system" }, `${bot?.name ?? "A Bot"} couldn't finish.`, {
              problem: problemToSave(event),
            });
          }
          this.ports.changed(threadId, handoffBot);
          return;
        }
        this.addPost(threadId, { kind: "bot", botId: event.botId }, event.text, {
          cards,
          pictures,
          runId: event.runId,
          problem: answerProblem,
        });
        if (event.hasSteps) this.placeShowSteps(event.runId);
        const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get()!;
        const streak = t.botStreak + 1;
        this.db.update(schema.threads).set({ botStreak: streak }).where(eq(schema.threads.id, threadId)).run();
        const next = work.chain
          ? parseMentions(event.text, config.channel.members).filter((id) => id !== event.botId)
          : [];
        // Before Desk: a new message from the User during that request starts a new count.
        const limited = streak >= this.limitOf(t) && (next.length > 0 || this.hasWorkingReply(threadId));
        if (limited && !t.roundLimitReached) this.reachLimit(config, threadId);
        await this.deskReply(config, threadId, event.botId, event.text);
        if (!limited)
          for (const botId of next) await this.startReply(config, threadId, botId, { trigger: null, chain: true });
        logEvent("info", "channel.reply", {
          channelId: config.channel.id,
          botId: event.botId,
          failedSteps: event.failedSteps,
          length: firstLine(event.text).length,
        });
        this.ports.changed(threadId, handoffBot);
        return;
      }
    }
  }

  /** Round Limit card in the Thread: `Continue 3 rounds` resumes the mentions without a reply, else the last Bot. */
  async continueRounds(threadId: string, rounds: number): Promise<void> {
    const config = this.requireOpen();
    const t = this.db.select().from(schema.threads).where(eq(schema.threads.id, threadId)).get();
    if (!t) throw new Error("[not_found] Thread not found");
    // A second click or a retry: the User selected an action already.
    if (!t.roundLimitReached) return;
    this.db
      .update(schema.threads)
      .set({ extraRounds: t.extraRounds + rounds, roundLimitReached: false })
      .where(eq(schema.threads.id, threadId))
      .run();
    let last: string | null = null;
    const next = new Set<string>();
    for (const p of this.threadPosts(threadId)) {
      if (p.authorKind === "system") continue;
      if (p.authorKind === "user") next.clear();
      for (const id of parseMentions(withoutFileNames(p.markdown, filesOf(p)), config.channel.members)) next.add(id);
      if (p.botId) next.delete(p.botId);
      last = p.botId ?? last;
    }
    if (next.size === 0 && last) next.add(last);
    for (const botId of next) await this.startReply(config, threadId, botId, { trigger: null, chain: true });
    this.ports.changed(threadId);
  }

  private hasWorkingReply(threadId: string): boolean {
    const working = and(eq(schema.work.threadId, threadId), eq(schema.work.status, "working"));
    return this.db.select().from(schema.work).where(working).get() !== undefined;
  }

  private reachLimit(config: ChannelConfig, threadId: string): void {
    // Bots reply at the same time in a Thread: the other replies must not come after the limit.
    const others = and(eq(schema.work.threadId, threadId), eq(schema.work.status, "working"));
    for (const w of this.db.delete(schema.work).where(others).returning().all()) this.ports.stopRun(w.botId, w.runId);
    this.db.update(schema.threads).set({ roundLimitReached: true }).where(eq(schema.threads.id, threadId)).run();
    this.addPost(threadId, { kind: "system" }, "Round limit reached", { cards: [{ type: "round-limit" }] });
    logEvent("info", "channel.round_limit", { channelId: config.channel.id });
  }

  private async deskReply(config: ChannelConfig, threadId: string, botId: string, text: string): Promise<void> {
    const { channel } = config;
    const replies = this.threadPosts(threadId).filter((p) => p.authorKind !== "system").length - 1;
    const count = Math.max(replies, 0);
    await this.ports
      .putDesk({
        type: "channel-reply",
        botId,
        refId: threadId,
        title: `New replies in #${channel.name}`,
        body: firstLine(text, 300),
        state: "resolved",
        meta: {
          source: count > 0 ? `#${channel.name} · ${count} ${count === 1 ? "reply" : "replies"}` : `#${channel.name}`,
          channel: channel.slug,
          channelId: channel.id,
          threadId,
        },
      })
      .catch((error: unknown) =>
        logEvent("warn", "channel.desk_failed", { channelId: channel.id, ...errorFields(error) }),
      );
  }

  /** Newest Thread ids (for tests and the Routine target). */
  latestThreadId(): string | null {
    return this.db.select().from(schema.threads).orderBy(desc(schema.threads.createdAt)).limit(1).get()?.id ?? null;
  }
}

/** The state row with the last reaction that a Bot read for a Thread. */
const reactionsReadKey = (threadId: string, botId: string) => `reactionsRead:${threadId}:${botId}`;

/** The files of a saved post. */
function filesOf(post: Pick<typeof schema.posts.$inferSelect, "attachments">): SentChatFile[] {
  return SentChatFile.array().safeParse(post.attachments).data ?? [];
}

function unique<T>(items: ReadonlyArray<T>): T[] {
  return [...new Set(items)];
}
