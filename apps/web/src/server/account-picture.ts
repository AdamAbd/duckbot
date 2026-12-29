import {
  ACCOUNT_PICTURE_TYPES,
  accountPictureId,
  accountPictureKey,
  accountPictureRecord,
  withoutMetadata,
} from "@duckbot/domain";
import { errorFields, logEvent } from "@duckbot/harness";
import { and, eq, isNull } from "drizzle-orm";
import { hubStub, NotFoundError } from "./bots";
import { db, schema } from "./db";
import { env } from "./env";
import { CORS_HEADERS } from "./http";

/**
 * The account picture (M41). The order is important: save the new file, change the record, and then delete the old file.
 * A failure at any step keeps the old picture. The alarm of `UserHub` deletes a file that such a failure leaves.
 */

const { user } = schema;
const MAX_TRIES = 5;

async function recordOf(userId: string): Promise<string | null> {
  const row = await db.select({ image: user.image }).from(user).where(eq(user.id, userId)).get();
  if (!row) throw new NotFoundError();
  return row.image;
}

/** Each change deletes the file that it replaced, also when two changes come at the same time. */
async function changeRecord(userId: string, next: string | null): Promise<void> {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const before = await recordOf(userId);
    const changed = await db
      .update(user)
      .set({ image: next, updatedAt: new Date() })
      .where(and(eq(user.id, userId), before === null ? isNull(user.image) : eq(user.image, before)))
      .returning({ id: user.id })
      .get();
    if (!changed) continue;
    const old = accountPictureId(before);
    if (old)
      await env.R2.delete(accountPictureKey(userId, old)).catch((error: unknown) =>
        logEvent("warn", "account_picture.delete_failed", { userId, ...errorFields(error) }),
      );
    return;
  }
  throw new Error("The account picture changed too often");
}

/** `null`: the bytes are not a PNG, JPEG, or WebP picture, and nothing changed. */
export async function saveAccountPicture(userId: string, bytes: Uint8Array): Promise<string | null> {
  const picture = withoutMetadata(bytes);
  if (!picture) return null;
  await (await hubStub(userId)).planPictureCleanup();
  const id = crypto.randomUUID();
  await env.R2.put(accountPictureKey(userId, id), picture.bytes, { httpMetadata: { contentType: picture.mime } });
  await changeRecord(userId, accountPictureRecord(id));
  return id;
}

export async function removeAccountPicture(userId: string): Promise<void> {
  await (await hubStub(userId)).planPictureCleanup();
  await changeRecord(userId, null);
}

/** The key has the User of the session, so an ID of another User finds nothing. */
export async function accountPictureResponse(userId: string, id: string): Promise<Response> {
  if (accountPictureId(await recordOf(userId)) !== id) throw new NotFoundError();
  const object = await env.R2.get(accountPictureKey(userId, id));
  const mime = ACCOUNT_PICTURE_TYPES.find((type) => type === object?.httpMetadata?.contentType);
  if (!object || !mime) throw new NotFoundError();
  return new Response(object.body, {
    headers: {
      ...CORS_HEADERS,
      "Content-Type": mime,
      "Content-Length": String(object.size),
      "Content-Disposition": "attachment",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      // The next User of this browser must not get it.
      "Cache-Control": "private, no-store",
    },
  });
}
