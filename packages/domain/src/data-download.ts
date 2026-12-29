import { z } from "zod";
import { Id, Timestamp } from "./ids";
import { DAY_MS } from "./clock";

/** `Download your data` (M42): one ZIP file with the data of the account. The link works for this time. */
export const DATA_DOWNLOAD_TTL_MS = 7 * DAY_MS;

/** All files of all downloads of one User, also the parts of a file that is not ready. */
export const dataDownloadFolder = (userId: string) => `exports/${encodeURIComponent(userId)}/`;

export const DataDownload = z.discriminatedUnion("status", [
  z.object({ status: z.literal("none") }),
  /** `progress`: whole percent. */
  z.object({ status: z.literal("preparing"), id: Id, progress: z.number().int().min(0).max(100) }),
  z.object({ status: z.literal("ready"), id: Id, size: z.number().int().positive(), expiresAt: Timestamp }),
  /** Nothing of the file is left. The User can start again. */
  z.object({ status: z.literal("failed"), id: Id }),
]);
export type DataDownload = z.infer<typeof DataDownload>;

/**
 * An app from before M42 does not know the Desk type `data-download`, and one such item breaks its whole Desk. So the
 * list of Desk leaves these items out when this query parameter is absent.
 */
export const KNOWS_DATA_DOWNLOAD = { name: "downloads", value: "1" } as const;
