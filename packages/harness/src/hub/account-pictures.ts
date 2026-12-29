import { accountPictureFolder, accountPictureId, accountPictureKey } from "@duckbot/domain";
import type { HarnessEnv } from "../env";

export const PICTURE_CLEANUP_SECONDS = 10 * 60;
/** A newer file can belong to a change that did not write its record yet. */
const MIN_AGE_MS = 5 * 60_000;

/** Deletes each picture in R2 that is not the picture of the User. False: a file is too new to decide. */
export async function deleteUnusedPictures(
  { DB, R2 }: Pick<HarnessEnv, "DB" | "R2">,
  userId: string,
  now = Date.now(),
): Promise<boolean> {
  const row = await DB.prepare("SELECT image FROM user WHERE id = ?").bind(userId).first<{ image: string | null }>();
  const id = accountPictureId(row?.image);
  const used = id && accountPictureKey(userId, id);
  let done = true;
  let cursor: string | undefined;
  do {
    const page = await R2.list({ prefix: accountPictureFolder(userId), ...(cursor ? { cursor } : {}) });
    const unused = page.objects.filter((o) => o.key !== used);
    const old = unused.filter((o) => now - o.uploaded.getTime() >= MIN_AGE_MS);
    if (old.length < unused.length) done = false;
    if (old.length > 0) await R2.delete(old.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return done;
}
