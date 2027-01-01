import { z } from "zod";
import { Id, Timestamp } from "./ids";

/** Canonical lower-case kebab-case Desk types (routes.md "Desk Type Filters"). */
export const DeskItemType = z.enum([
  "approval",
  "secret-request",
  "missed-run",
  "profile-proposal",
  "usage-warning",
  "routine",
  "channel-reply",
  "dreaming",
  "data-download",
]);
export type DeskItemType = z.infer<typeof DeskItemType>;

/** Phase 1 supports seven types; `channel-reply` arrives in Phase 2 (M6) and `data-download` in Phase 3 (M42). */
export const PHASE_1_DESK_TYPES: ReadonlyArray<DeskItemType> = DeskItemType.options.filter(
  (t) => t !== "channel-reply" && t !== "data-download",
);

export const DeskSection = z.enum(["needs-you", "done-while-away"]);
export type DeskSection = z.infer<typeof DeskSection>;

export const DeskItemState = z.enum(["open", "resolved", "expired"]);

export const DeskItem = z.object({
  id: Id,
  type: DeskItemType,
  botId: Id,
  /** ID of the Approval, Secret request, Missed Run, Profile Proposal, Run, or Thread. */
  refId: Id,
  title: z.string().max(200),
  /** Plain words. Never money, never Secret values. */
  body: z.string().max(1000).default(""),
  state: DeskItemState.default("open"),
  /**
   * Plain display data for the card (no money, no Secret values): `source` (Routine or App
   * name), `field`/`from`/`to` (Profile Proposal), `used`/`limit` (usage warning), `approvalId`,
   * `routineId`, `threadId`, `quiet` (no notification: the User saw it in the open chat or Channel, or it came in
   * the quiet hours).
   */
  meta: z.record(z.string(), z.string()).default({}),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type DeskItem = z.infer<typeof DeskItem>;

/**
 * Section for an item. Pending Approvals are `Needs you`; expired Approvals move to
 * `Done while you were away`. Routine, Trigger, Heartbeat, Dreaming, and Channel results are
 * always `Done while you were away`.
 */
export function deskSectionFor(item: Pick<DeskItem, "type" | "state">): DeskSection {
  switch (item.type) {
    case "approval":
      return item.state === "open" ? "needs-you" : "done-while-away";
    case "secret-request":
    case "missed-run":
    case "profile-proposal":
    case "usage-warning":
      return "needs-you";
    case "routine":
    case "channel-reply":
    case "dreaming":
    case "data-download":
      return "done-while-away";
  }
}

export const DeskFilter = z.object({
  bot: z.string().optional(),
  type: DeskItemType.optional(),
});
export type DeskFilter = z.infer<typeof DeskFilter>;

/** Desk write API (UserHub). Upsert by `(type, refId)`; the Proactivity component also writes here. */
export const PutDeskItemInput = z.object({
  type: DeskItemType,
  botId: Id,
  refId: Id,
  title: z.string().min(1).max(200),
  body: z.string().max(1000).default(""),
  state: DeskItemState.default("open"),
  meta: z.record(z.string(), z.string().max(500)).default({}),
  /** False: the User sees it now, in the open chat or Channel. No push and no toast. */
  notify: z.boolean().optional(),
});
export type PutDeskItemInput = z.infer<typeof PutDeskItemInput>;

export const DeskView = z.object({
  live: z.boolean().optional(),
  needsYou: z.array(DeskItem),
  doneWhileAway: z.array(DeskItem),
  /** Only for a Desktop: the IDs of the tests that it must show (`Send a test`). It has no push address. */
  tests: z.array(Id).optional(),
});
export type DeskView = z.infer<typeof DeskView>;

/** `Needs you` items that send a notification (Approval needed, Secret needed, Missed Run). */
export function deskItemNotifies(item: Pick<DeskItem, "type" | "state">): boolean {
  return item.state === "open" && deskSectionFor(item) === "needs-you";
}
