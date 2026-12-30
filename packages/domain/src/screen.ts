import { z } from "zod";
import { Id, Slug } from "./ids";

const scope = {
  bot: Slug,
  targetId: Id,
  mode: z.literal("view"),
  surface: z.enum(["web", "desktop"]),
};
export const ScreenRequest = z.discriminatedUnion("action", [
  z.strictObject({ ...scope, action: z.literal("issue") }),
  z.strictObject({ ...scope, action: z.enum(["connect", "frame", "disconnect"]), key: z.uuid() }),
]);
export type ScreenRequest = z.infer<typeof ScreenRequest>;

export const ScreenReply = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("grant"), key: z.uuid() }),
  z.object({
    kind: z.literal("picture"),
    key: z.uuid(),
    remaining: z.number().positive(),
    picture: z.string().startsWith("data:image/svg+xml,"),
  }),
  z.object({ kind: z.literal("ended") }),
]);
export type ScreenReply = z.infer<typeof ScreenReply>;
