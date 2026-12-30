import { z } from "zod";
import { Id, Slug } from "./ids";

const scope = {
  bot: Slug,
  targetId: Id,
  mode: z.literal("view"),
  surface: z.enum(["web", "desktop"]),
};
const control = { ...scope, mode: z.literal("control"), key: z.uuid() };
export const ScreenRequest = z.discriminatedUnion("action", [
  z.strictObject({ ...scope, action: z.literal("issue") }),
  z.strictObject({ ...scope, action: z.enum(["connect", "frame", "disconnect"]), key: z.uuid() }),
  z.strictObject({ ...control, action: z.literal("take") }),
  z.strictObject({ ...control, action: z.literal("move"), from: z.uuid() }),
  z.strictObject({ ...control, action: z.literal("control"), grant: z.uuid() }),
  z.strictObject({ ...control, action: z.enum(["keep", "release"]), id: z.uuid() }),
]);
export type ScreenRequest = z.infer<typeof ScreenRequest>;

const ScreenControl = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("view") }),
  z.object({ kind: z.literal("other"), device: z.string(), id: z.uuid() }),
  z.object({ kind: z.literal("mine"), id: z.uuid() }),
  z.object({ kind: z.literal("idle"), id: z.uuid(), seconds: z.number().int().positive() }),
]);
export type ScreenControl = z.infer<typeof ScreenControl>;
export const ScreenReply = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("grant"), key: z.uuid() }),
  z.object({ kind: z.literal("busy") }),
  z.object({
    kind: z.literal("picture"),
    key: z.uuid(),
    remaining: z.number().positive(),
    picture: z.string().startsWith("data:image/svg+xml,"),
    control: ScreenControl.optional(),
  }),
  z.object({ kind: z.literal("ended") }),
]);
export type ScreenReply = z.infer<typeof ScreenReply>;
