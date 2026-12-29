import { z } from "zod";

import { ModelVendor, PictureOption, type ModelRef } from "./brain";
import { ChatFile } from "./chat-files";
import { Id } from "./ids";

/** Pictures that a Bot makes or edits with the Image Model (M37). */

/** One answer has at most this many pictures. The server counts them. */
export const MAX_PICTURES = 4;
/** A larger picture is not saved. The limit for the files of the User does not change (`MAX_CHAT_BYTES`). */
export const MAX_MADE_PICTURE_BYTES = 20 * 1024 * 1024;
/** A picture that a Bot can edit. The request has it as text (4/3 of its bytes), and it must fit into the memory of the Bot. */
export const MAX_PICTURE_SOURCE_BYTES = 10 * 1024 * 1024;
/** The longest description of a picture. */
export const MAX_PICTURE_PROMPT_CHARS = 8_000;

export const MAKE_PICTURES_TOOL = "make_pictures";

/** What one Image Model can do. An empty list: the User has no choice. `Auto` is not in a list: it sends no option. */
export const PictureOptions = z.object({
  /** Levels such as `high`, or sizes such as `2K`, from low to high. */
  quality: z.array(PictureOption),
  /** Width and height, such as `16:9`. */
  shape: z.array(PictureOption),
});
export type PictureOptions = z.infer<typeof PictureOptions>;

const words = (text: string) => text.split(" ");
const OPENAI_SHAPES = words("1:1 3:2 2:3");
const GOOGLE_SHAPES = words("1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9");
const GOOGLE_LONG_SHAPES = [...GOOGLE_SHAPES, ...words("1:4 4:1 1:8 8:1")];

/** The start of a Model ID, then its options. The first entry that fits is correct. */
const FIXED: Partial<Record<ModelVendor, [model: RegExp, options: PictureOptions][]>> = {
  openai: [
    [/^gpt-image-2\.[56]-/, { quality: words("low medium high xhigh max"), shape: OPENAI_SHAPES }],
    [/^gpt-image-2(-\d|$)/, { quality: words("low medium high"), shape: OPENAI_SHAPES }],
  ],
  google: [
    [/^gemini-nano-banana-3/, { quality: words("1K 2K 4K 8K"), shape: GOOGLE_LONG_SHAPES }],
    [/^gemini-nano-banana-2\.1/, { quality: words("1K 2K 4K"), shape: GOOGLE_LONG_SHAPES }],
    [/^gemini-3\.1-flash-image/, { quality: words("512 1K 2K 4K"), shape: GOOGLE_LONG_SHAPES }],
    // These two make one size only.
    [/^gemini-3\.1-flash-lite-image/, { quality: [], shape: GOOGLE_LONG_SHAPES }],
    [/^gemini-2\.5-flash-image/, { quality: [], shape: GOOGLE_SHAPES }],
    [/^gemini-3-pro-image/, { quality: words("1K 2K 4K"), shape: GOOGLE_SHAPES }],
  ],
};

/**
 * The options of an Image Model whose vendor has no list of them. `null`: the vendor has a list (OpenRouter).
 * Checked on 29 December 2026 against:
 * - https://developers.openai.com/api/docs/guides/image-generation. The stop dates are in `model-catalog.ts`. The
 *   earlier Image Models of OpenAI stopped in 2026.
 * - https://ai.google.dev/gemini-api/docs/image-generation
 */
export function fixedPictureOptions(ref: ModelRef): PictureOptions | null {
  if (ref.vendor === "openrouter") return null;
  return FIXED[ref.vendor]?.find(([model]) => model.test(ref.model))?.[1] ?? { quality: [], shape: [] };
}

/** What the User selected for one Image Model. Absent: `Auto`. */
export interface PictureChoice {
  quality?: string | undefined;
  shape?: string | undefined;
}

/** The saved options that the Model has. An option of an earlier Model is not in the request. */
export function pictureOptionsInUse(options: PictureOptions, saved: PictureChoice): PictureChoice {
  const has = (list: readonly string[], value: string | undefined) => (value && list.includes(value) ? value : null);
  const quality = has(options.quality, saved.quality);
  const shape = has(options.shape, saved.shape);
  return { ...(quality ? { quality } : {}), ...(shape ? { shape } : {}) };
}

const QUALITY_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};
/** `Auto` for an absent quality. A size shows as it is. */
export const pictureQualityLabel = (quality: string | undefined) =>
  quality ? (QUALITY_LABELS[quality] ?? (quality === "512" ? "0.5K" : quality)) : "Auto";

/** Width and height of a shape, as small numbers. `null`: not a shape. */
export function shapeSides(shape: string | undefined): { width: number; height: number } | null {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(shape ?? "");
  if (!match) return null;
  const [width, height] = [Math.round(Number(match[1]) * 100), Math.round(Number(match[2]) * 100)];
  return width > 0 && height > 0 && width < 10_000 && height < 10_000 ? { width, height } : null;
}

const Side = z.number().int().positive().max(65_535);

/** A made picture in storage. It has the same key as an attachment, and only its size limit is different. */
export const MadePictureFile = z.object({
  id: ChatFile.shape.id,
  name: ChatFile.shape.name,
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
  size: z.number().int().positive().max(MAX_MADE_PICTURE_BYTES),
  width: Side,
  height: Side,
});
export type MadePictureFile = z.infer<typeof MadePictureFile>;

/** The end of a `message` when the vendor does not have the Model. Then the chat offers the choice of a Model. */
export const CHOOSE_ANOTHER = "Choose a different model.";

/**
 * - `making`: the vendor works. With a `file`: `Make again`, and the earlier picture stays until the new one is saved.
 * - `failed`: `Try again` starts one new call.
 * - `refused`: the vendor declined the request, so the same request does not start again.
 * - `no_model`: the Bot has no Image Model. With a `message`, it has one, but the vendor does not have this Model.
 */
export const PictureState = z.enum(["making", "ready", "failed", "refused", "no_model"]);
export type PictureState = z.infer<typeof PictureState>;

/** One picture of an answer. It never has the description or the data of the picture. */
export const PictureView = z.object({
  id: Id,
  state: PictureState,
  /** The frame, before the picture is there and after. Only its shape is important. */
  width: Side,
  height: Side,
  file: MadePictureFile.nullish(),
  /** The vendor that gets the description, and the picture of an edit. `null`: no request. */
  vendor: ModelVendor.nullable().catch(null),
  /** The vendor also gets a picture of this conversation. */
  edit: z.boolean(),
  /** A sentence of Duck Bot, never the text of the vendor. */
  message: z.string().max(300).nullable(),
  /** `Try again` and `Make again` send it back, so two presses of the same button make one call. */
  attempt: z.number().int().min(0),
});
export type PictureView = z.infer<typeof PictureView>;

/** In a message or a Turn. A picture from a newer server must not break the list. */
export const PictureViews = z.array(PictureView).max(MAX_PICTURES).optional().catch(undefined);

/** One press of `Try again` or `Make again`. `attempt`: the one that the User sees. */
export const MakePictureAgainInput = z.object({ attempt: z.number().int().min(0) });
export type MakePictureAgainInput = z.infer<typeof MakePictureAgainInput>;

/** The line in the sidebar for an answer that has only pictures. */
export const PICTURES_LINE = "Sent a picture";
