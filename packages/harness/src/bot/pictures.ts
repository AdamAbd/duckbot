import * as schema from "@duckbot/db/bot-agent";
import {
  chatFileKey,
  MAKE_PICTURES_TOOL,
  MadePictureFile,
  MAX_PICTURE_PROMPT_CHARS,
  MAX_PICTURE_SOURCE_BYTES,
  MAX_PICTURES,
  ModelVendor,
  pictureInfo,
  shapeSides,
  type ModelRef,
  type PictureChoice,
  type PictureInfo,
  type PictureView,
} from "@duckbot/domain";
import type { TokenUsage } from "@tanstack/ai";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { z } from "zod";
import { codedError } from "../hub/errors";
import { errorFields, logEvent } from "../observability/log";
import type { HarnessTool } from "../tools/types";
import type { RouterConfig } from "../turn/model-router";
import {
  choiceForCall,
  makePicture,
  PictureMemory,
  PictureProblem,
  STOPPED_MESSAGE,
  type PictureJob,
} from "../turn/pictures";
import type { Access, Endpoint } from "../turn/speech";

type Row = typeof schema.pictures.$inferSelect;

/** The Image Model of the Bot now, with its saved options and its key. */
interface ImageModel extends PictureChoice {
  ref: ModelRef;
  endpoint: Endpoint;
  access: Access;
  resolveKey: (url: string) => Promise<string>;
  stop?: PictureJob["stop"];
}

/** A call that a pause and `Pause all Runs` stop. `check` throws after a stop. */
export interface PaidCall {
  signal: AbortSignal;
  check: () => void;
  stop: () => void;
  end: () => void;
}

interface PicturePorts {
  db: DrizzleSqliteDODatabase<typeof schema>;
  r2: Pick<R2Bucket, "get" | "head" | "put" | "delete">;
  config: Pick<RouterConfig, "MODEL_BASE_URL">;
  userId: string;
  botId: string;
  /** `null`: the Bot has no Image Model. */
  model(): Promise<ImageModel | null>;
  /** The description is saved, so it must not have a Secret. */
  redact(text: string): string;
  /** Each call counts for the Bot, also when the vendor counts no tokens. */
  recordUsage(vendor: ModelVendor, usage: TokenUsage | undefined): Promise<void>;
  /** Tell the Surfaces about the pictures of this Turn. */
  changed(runId: string): void;
  /** False: the User archived or deleted the Group or the Channel of this Turn. */
  isWanted(runId: string): Promise<boolean>;
  paidCall(): PaidCall;
  /** Work that continues after the answer to the User. */
  background(work: () => Promise<unknown>): void;
}

interface MakePicturesInput {
  runId: string;
  answerId: string;
  ownerId: string;
  toolCallId: string;
  prompt: string;
  count: number;
  /** The ID of a made picture, or of an attached one. */
  edit?: string | undefined;
}

/** For the Model. It has no picture data. */
interface MadePictures {
  pictures: { id: string; state: string }[];
  note: string;
}

interface Source {
  fileId: string;
  width: number;
  height: number;
}

const NOTES = {
  ready: "The User sees these pictures with your answer. Do not describe the files or link to them.",
  problem:
    "The User sees a card with the problem and what to do. Do not try again, and do not promise a picture. Say it in one short sentence.",
  no_model:
    "You have no Image Model that works, so nothing was made. The User sees a card to choose one. Do not try again, and say it in one short sentence.",
};

/**
 * The pictures of one Bot (M37). The table has the facts of each picture, and R2 has its data. A row exists before its
 * request, so a repeated tool call or a restart never makes a paid picture a second time.
 */
export class Pictures {
  private readonly memory = new PictureMemory();
  /** Calls after `Try again` or `Make again`, by picture ID. */
  private readonly pressed = new Map<string, PaidCall>();

  constructor(private readonly p: PicturePorts) {}

  // ------------------------------------------------------------------- data

  private row(id: string): Row | undefined {
    return this.p.db.select().from(schema.pictures).where(eq(schema.pictures.id, id)).get();
  }

  private rowsOf(answerId: string): Row[] {
    const { pictures } = schema;
    return this.p.db
      .select()
      .from(pictures)
      .where(eq(pictures.answerId, answerId))
      .orderBy(asc(pictures.position))
      .all();
  }

  private set(id: string, values: Partial<typeof schema.pictures.$inferInsert>): void {
    this.p.db
      .update(schema.pictures)
      .set({ ...values, updatedAt: Date.now() })
      .where(eq(schema.pictures.id, id))
      .run();
  }

  /** The pictures of one Turn, in order. */
  views(runId: string): PictureView[] {
    const { pictures } = schema;
    return this.p.db
      .select()
      .from(pictures)
      .where(eq(pictures.runId, runId))
      .orderBy(asc(pictures.position))
      .all()
      .map((row) => this.view(row));
  }

  private view(row: Row): PictureView {
    return {
      id: row.id,
      state: row.state,
      width: row.width,
      height: row.height,
      file: fileOf(row),
      vendor: ModelVendor.safeParse(row.vendor).data ?? null,
      edit: row.sourceFileId !== null,
      message: row.message,
      attempt: row.attempt,
    };
  }

  // ------------------------------------------------------------- the Bot asks

  /** The tool. At most `MAX_PICTURES` in one answer, and after a problem the User decides. */
  async make(input: MakePicturesInput, signal: AbortSignal): Promise<MadePictures> {
    const { answerId, toolCallId } = input;
    const before = this.rowsOf(answerId);
    // The same call again: its pictures are there, or the vendor got the request already.
    const same = before.filter((r) => r.toolCallId === toolCallId);
    if (same.length > 0) return resultOf(same);
    this.requireRoom(before);
    const model = await this.p.model();
    if (!model) return this.askForModel(input);
    const source = input.edit ? await this.source(input.edit, input.ownerId) : null;
    let choice: PictureChoice = {};
    let problem: PictureProblem | null = null;
    try {
      choice = await choiceForCall(this.p.config, model.ref, model, source !== null, model.resolveKey);
    } catch (error) {
      if (!(error instanceof PictureProblem)) throw error;
      problem = error;
    }
    signal.throwIfAborted();
    // From here to the rows there is no other work: two tool calls at the same time cannot make more than the limit.
    const room = this.requireRoom(this.rowsOf(answerId));
    const frame = frameOf(model.ref, choice, source);
    const rows = Array.from({ length: problem ? 1 : Math.min(input.count, room) }, () =>
      this.insert(input, {
        ...frame,
        state: problem ? problem.state : "making",
        attempt: 1,
        vendor: model.ref.vendor,
        sourceFileId: source?.fileId ?? null,
        message: problem?.message ?? null,
      }),
    );
    this.p.changed(input.runId);
    if (!problem) await Promise.all(rows.map((row) => this.run(row, model, choice, signal)));
    signal.throwIfAborted();
    return resultOf(this.rowsOf(answerId).filter((r) => r.toolCallId === toolCallId));
  }

  private requireRoom(rows: Row[]): number {
    if (rows.some((r) => r.state !== "ready" && r.state !== "making"))
      throw new Error(
        "A picture of this answer has a problem, and the User sees it. The User decides what comes next.",
      );
    if (rows.length >= MAX_PICTURES) throw new Error(`One answer has at most ${MAX_PICTURES} pictures.`);
    return MAX_PICTURES - rows.length;
  }

  private askForModel(input: MakePicturesInput): MadePictures {
    const asked = this.rowsOf(input.answerId).find((r) => r.state === "no_model");
    const row =
      asked ??
      this.insert(input, { width: 3, height: 2, state: "no_model", attempt: 0, vendor: null, sourceFileId: null });
    if (!asked) this.p.changed(input.runId);
    return resultOf([row]);
  }

  private insert(
    input: MakePicturesInput,
    values: Pick<Row, "width" | "height" | "state" | "attempt" | "vendor" | "sourceFileId"> & {
      message?: string | null;
    },
  ): Row {
    const now = Date.now();
    const last = this.rowsOf(input.answerId).at(-1);
    return this.p.db
      .insert(schema.pictures)
      .values({
        id: `pic_${crypto.randomUUID()}`,
        runId: input.runId,
        answerId: input.answerId,
        toolCallId: input.toolCallId,
        position: last ? last.position + 1 : 0,
        ownerId: input.ownerId,
        prompt: this.p.redact(input.prompt),
        file: null,
        createdAt: now,
        updatedAt: now,
        ...values,
      })
      .returning()
      .get();
  }

  /**
   * The picture to edit. The ID comes from the Model, so only a picture of this conversation is correct: the key in R2
   * has the User and the Bot, the Group, or the Channel of the session.
   */
  private async source(id: string, ownerId: string): Promise<Source> {
    const none = () => new Error("This conversation has no picture with this ID. Ask the User for the picture.");
    const large = () => new Error("This picture is too large to edit. The limit is 10 MB.");
    const made = this.row(id);
    const file = made?.ownerId === ownerId ? fileOf(made) : null;
    if (file) {
      if (file.size > MAX_PICTURE_SOURCE_BYTES) throw large();
      return { fileId: file.id, width: file.width, height: file.height };
    }
    if (made || !z.uuid().safeParse(id).success) throw none();
    const key = chatFileKey(this.p.userId, ownerId, id);
    const found = await this.p.r2.head(key);
    if (!found || !isPicture(found.httpMetadata?.contentType)) throw none();
    if (found.size > MAX_PICTURE_SOURCE_BYTES) throw large();
    const info = pictureInfo(new Uint8Array((await (await this.p.r2.get(key))?.arrayBuffer()) ?? new ArrayBuffer(0)));
    if (!info) throw none();
    return { fileId: id, width: info.width, height: info.height };
  }

  // ------------------------------------------------------------ the one call

  /** One request to the vendor for a row with the state `making`. It never throws. */
  private async run(row: Row, model: ImageModel, choice: PictureChoice, signal: AbortSignal): Promise<void> {
    const { ref, endpoint, access } = model;
    const { userId, r2, botId } = this.p;
    let counted: Promise<void> | undefined;
    try {
      const file = await makePicture(
        ref,
        endpoint,
        access,
        this.memory,
        {
          ...choice,
          prompt: row.prompt,
          signal,
          stop: model.stop,
          onUsage: (usage) => (counted = this.p.recordUsage(ref.vendor, usage)),
          ...(row.sourceFileId
            ? {
                source: async () => {
                  const found = await r2.get(chatFileKey(userId, row.ownerId, row.sourceFileId!));
                  if (!found) throw new PictureProblem("failed", SOURCE_GONE);
                  return { bytes: await found.arrayBuffer(), mime: found.httpMetadata?.contentType ?? "image/png" };
                },
              }
            : {}),
        },
        (bytes, info) => this.save(row, bytes, info),
      );
      this.set(row.id, { state: "ready", file, message: null });
      const old = fileOf(row);
      if (old) this.p.background(() => this.deleteFiles(row.ownerId, [old.id]));
    } catch (error) {
      const problem = error instanceof PictureProblem ? error : null;
      // The error can have the text of the vendor, so only its name goes out of here.
      logEvent("warn", "picture.failed", {
        botId,
        vendor: ref.vendor,
        status: problem?.state ?? "failed",
        ...errorFields(error),
      });
      this.end(row, problem?.state ?? "failed", problem?.message ?? "The picture was not saved.");
    } finally {
      await counted?.catch(() => undefined);
      this.p.changed(row.runId);
    }
  }

  /** The earlier picture stays when a new one failed. The User sees the reason below it. */
  private end(row: Row, state: PictureProblem["state"], message: string): void {
    this.set(row.id, row.file ? { state: "ready", message } : { state, message });
  }

  private async save(row: Row, bytes: Uint8Array, info: PictureInfo): Promise<MadePictureFile> {
    const { r2, userId } = this.p;
    const id = crypto.randomUUID();
    const file: MadePictureFile = {
      id,
      name: `picture-${id.slice(0, 8)}.${info.mime.slice("image/".length).replace("jpeg", "jpg")}`,
      mime: info.mime,
      size: bytes.byteLength,
      width: info.width,
      height: info.height,
    };
    const key = chatFileKey(userId, row.ownerId, id);
    await r2.put(key, bytes, {
      httpMetadata: { contentType: file.mime },
      customMetadata: { name: encodeURIComponent(file.name), [MADE]: "1" },
    });
    // The User can delete the message or the Group during the request. The row is last: nothing waits after it.
    const wanted = await this.p.isWanted(row.runId).catch(() => true);
    const now = this.row(row.id);
    if (wanted && now?.state === "making" && now.attempt === row.attempt) return file;
    await r2.delete(key);
    throw new PictureProblem("failed", STOPPED_MESSAGE);
  }

  /** Only files that a Bot made, and that no picture shows or has as its source: `Make again` needs the source. */
  private async deleteFiles(ownerId: string, ids: string[]): Promise<void> {
    const { db, r2, userId, botId } = this.p;
    const { pictures } = schema;
    const fileId = sql<string | null>`json_extract(${pictures.file}, '$.id')`;
    try {
      for (const id of new Set(ids)) {
        const key = chatFileKey(userId, ownerId, id);
        // The source of an edit can be a file that the User attached.
        if (!(await r2.head(key))?.customMetadata?.[MADE]) continue;
        const used = db
          .select({ id: pictures.id })
          .from(pictures)
          .where(or(eq(pictures.sourceFileId, id), eq(fileId, id)))
          .get();
        if (!used) await r2.delete(key);
      }
    } catch (error) {
      logEvent("warn", "picture.delete_failed", { botId, ...errorFields(error) });
    }
  }

  // ----------------------------------------------------------- the User asks

  /**
   * One press of `Try again` or `Make again`: one new call. `attempt` is the one that the User sees, so a second press or
   * a repeated request starts nothing. The answer comes before the picture.
   */
  async again(id: string, attempt: number): Promise<PictureView> {
    const row = this.row(id);
    if (!row) throw codedError("not_found", "Picture not found");
    const started = (r: Row) => r.state === "making" || r.attempt !== attempt;
    if (started(row)) return this.view(row);
    if (row.state === "refused") throw codedError("conflict", "Change the description and send it again.");
    const call = this.p.paidCall();
    try {
      call.check();
      if (!(await this.p.isWanted(row.runId))) throw codedError("conflict", "This conversation is archived.");
      const model = await this.p.model();
      if (!model) throw codedError("conflict", "Choose an Image Model in Settings first.");
      if (row.sourceFileId && !(await this.p.r2.head(chatFileKey(this.p.userId, row.ownerId, row.sourceFileId))))
        throw codedError("conflict", SOURCE_GONE);
      const choice = await choiceForCall(
        this.p.config,
        model.ref,
        model,
        row.sourceFileId !== null,
        model.resolveKey,
      ).catch((error: unknown) => {
        throw error instanceof PictureProblem ? codedError("conflict", error.message) : error;
      });
      call.check();
      const now = this.row(id);
      if (!now) throw codedError("not_found", "Picture not found");
      if (started(now)) {
        call.end();
        return this.view(now);
      }
      // An edit without a shape keeps its frame: it has the shape of its source.
      const frame = choice.shape || !row.sourceFileId ? frameOf(model.ref, choice, null) : {};
      this.set(id, { ...frame, state: "making", attempt: attempt + 1, vendor: model.ref.vendor, message: null });
      const making = this.row(id)!;
      this.pressed.set(id, call);
      this.p.background(async () => {
        try {
          await this.run(making, model, choice, call.signal);
        } finally {
          this.pressed.delete(id);
          call.end();
        }
      });
      this.p.changed(row.runId);
      return this.view(making);
    } catch (error) {
      call.end();
      throw error;
    }
  }

  /** `Not now` on the card without a Model, and `Stop` during `Try again` or `Make again`. */
  close(id: string): void {
    const row = this.row(id);
    if (!row) return;
    this.pressed.get(id)?.stop();
    if (row.state === "no_model") this.p.db.delete(schema.pictures).where(eq(schema.pictures.id, id)).run();
    // A Group or a Channel that missed the end of a call gets it now.
    this.p.changed(row.runId);
  }

  // ------------------------------------------------------------------ the end

  /** A restart ended these calls. The vendor can have the request, so nothing starts again by itself. */
  endStale(): void {
    const { pictures } = schema;
    const stale = this.p.db.select().from(pictures).where(eq(pictures.state, "making")).all();
    for (const row of stale) this.end(row, "failed", STOPPED_MESSAGE);
    for (const runId of new Set(stale.map((r) => r.runId))) this.p.changed(runId);
  }

  /** `Retry` or `Edit` replaces the answers of these Turns. */
  deleteRuns(runIds: string[]): void {
    if (runIds.length === 0) return;
    const { pictures } = schema;
    const gone = this.p.db.delete(pictures).where(inArray(pictures.runId, runIds)).returning().all();
    for (const row of gone) this.pressed.get(row.id)?.stop();
    const files = gone.flatMap((row) => [fileOf(row)?.id, row.sourceFileId].filter((id) => id != null));
    const owner = gone[0]?.ownerId;
    if (owner && files.length > 0) this.p.background(() => this.deleteFiles(owner, files));
  }

  /** True: the answer has a picture, for the line in the sidebar. */
  hasPictures(runId: string): boolean {
    const { pictures } = schema;
    return (
      this.p.db
        .select({ id: pictures.id })
        .from(pictures)
        .where(and(eq(pictures.runId, runId), eq(pictures.state, "ready")))
        .get() !== undefined
    );
  }
}

/** In the metadata of a file in R2: a Bot made it, so it can go away with its picture. */
const MADE = "made";
const SOURCE_GONE = "The picture to edit is not there any more.";
const isPicture = (mime: string | undefined) => MadePictureFile.shape.mime.safeParse(mime).success;
const fileOf = (row: Row): MadePictureFile | null => MadePictureFile.safeParse(row.file).data ?? null;

/** The frame has its size before the picture comes, so the chat does not move. */
function frameOf(ref: ModelRef, { shape }: PictureChoice, source: Source | null): { width: number; height: number } {
  const sides = shapeSides(shape) ?? source;
  if (sides) return { width: sides.width, height: sides.height };
  // Google makes a square without a shape. OpenAI and OpenRouter select one from the description.
  return ref.vendor === "google" ? { width: 1, height: 1 } : { width: 3, height: 2 };
}

function resultOf(rows: Row[]): MadePictures {
  const note = rows.some((r) => r.state === "no_model")
    ? NOTES.no_model
    : rows.every((r) => r.state === "ready")
      ? NOTES.ready
      : NOTES.problem;
  return { pictures: rows.map(({ id, state }) => ({ id, state })), note };
}

const MakePicturesToolInput = z.object({
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(MAX_PICTURE_PROMPT_CHARS)
    .describe("What the picture shows, or what to change in it. The Image Model reads only this text."),
  count: z.number().int().min(1).max(MAX_PICTURES).default(1).describe("Only more than 1 when the User asks for it"),
  edit: z
    .string()
    .max(128)
    .optional()
    .describe("To change a picture of this conversation: its picture ID. Without it, you make a new picture."),
});

/** Without an Image Model the tool stays: its result is the card that offers one. */
export function makePicturesTool(
  make: (
    input: Pick<MakePicturesInput, "runId" | "toolCallId" | "prompt" | "count" | "edit">,
    signal: AbortSignal,
  ) => Promise<MadePictures>,
): HarnessTool<z.infer<typeof MakePicturesToolInput>> {
  return {
    name: MAKE_PICTURES_TOOL,
    description:
      "Make a picture, or change a picture of this conversation, with the Image Model of the User. Each picture costs the User money: use this only when the User asks for a picture.",
    source: "builtin",
    inputSchema: MakePicturesToolInput,
    actionClass: "read",
    label: ({ count, edit }) => (edit ? "Editing a picture" : count > 1 ? "Making pictures" : "Making a picture"),
    execute: ({ prompt, count, edit }, { runId, toolCallId, signal }) =>
      make({ runId, toolCallId, prompt, count, edit }, signal),
  };
}
