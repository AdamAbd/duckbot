import { getIP } from "better-auth/api";
import { sql } from "drizzle-orm";
import { db, schema } from "./db";
import { apiError } from "./http";

export interface TryLimit {
  id: string;
  max: number;
  windowMs: number;
}

/**
 * Counts one try, before the work. One D1 statement for each limit, so tries at the same time cannot pass it. The
 * answer is the time to wait, or null. A try above one limit does not count for the limits after it. The rows are in
 * the table for temporary values of Better Auth, which deletes rows that expired.
 */
export async function startTry(limits: readonly TryLimit[], now = Date.now()): Promise<number | null> {
  const { value, expiresAt } = schema.verification;
  for (const { id, max, windowMs } of limits) {
    const row = await db
      .insert(schema.verification)
      .values({ id, identifier: id, value: "1", expiresAt: new Date(now + windowMs) })
      .onConflictDoUpdate({
        target: schema.verification.id,
        set: {
          value: sql`case when ${expiresAt} <= ${now} then '1' else cast(cast(${value} as integer) + 1 as text) end`,
          expiresAt: sql`case when ${expiresAt} <= ${now} then ${now + windowMs} else ${expiresAt} end`,
        },
      })
      .returning({ tries: value, until: expiresAt })
      .get();
    if (Number(row.tries) > max) return row.until.getTime() - now;
  }
  return null;
}

export function tooManyTriesText(waitMs: number): string {
  const minutes = Math.ceil(waitMs / 60_000);
  return `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

export const tooManyTries = (waitMs: number) =>
  apiError("rate_limited", tooManyTriesText(waitMs), { retryAfterSeconds: Math.ceil(waitMs / 1000) });

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The ID of a count for an email or a network address. The table gets only the hash. */
export const tryId = async (kind: string, ...parts: string[]) => `${kind}:${await sha256(parts.join("\n"))}`;

/**
 * The network of a request. Cloudflare writes `CF-Connecting-IP`, and a client cannot change it. `X-Forwarded-For`
 * can have values of the client. An IPv6 network (/64) is one address, because one person can use all of it.
 */
export const networkOf = (headers: Headers | undefined): string =>
  (headers && getIP(headers, { advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } } })) ?? "unknown";
