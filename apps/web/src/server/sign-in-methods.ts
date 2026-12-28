import { and, eq, exists, inArray, isNotNull, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db, schema } from "./db";

/**
 * Deletes one sign-in method, but only while the User has another one that works: a password, or a provider in
 * `providers`. False: it is the last one. This is one D1 statement, so two requests at the same time cannot delete both
 * methods. Better Auth examines this in a separate step before the delete, so its own check can let both pass.
 */
export async function removeSignInMethod(
  method: { id: string; userId: string },
  providers: Iterable<string>,
): Promise<boolean> {
  const other = alias(schema.account, "other");
  const deleted = await db
    .delete(schema.account)
    .where(
      and(
        eq(schema.account.id, method.id),
        exists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.userId, method.userId),
                ne(other.id, method.id),
                or(
                  and(eq(other.providerId, "credential"), isNotNull(other.password)),
                  inArray(other.providerId, [...providers]),
                ),
              ),
            ),
        ),
      ),
    )
    .returning({ id: schema.account.id });
  if (deleted.length > 0) return true;
  // Another request removed the same method a moment ago.
  const [left] = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(eq(schema.account.id, method.id))
    .all();
  return !left;
}
