import { z } from "zod";

/** Opaque string IDs. Server code generates them; clients never invent IDs for server records. */
export const Id = z.string().min(1).max(128);
export type Id = z.infer<typeof Id>;

/** Lower-case kebab-case slug, used in routes such as `/chat/<bot>`. */
export const Slug = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lower-case letters, digits, and single hyphens");
export type Slug = z.infer<typeof Slug>;

/** ISO 8601 timestamp string (UTC). Wire format for every date in the API. */
export const Timestamp = z.iso.datetime({ offset: true });
export type Timestamp = z.infer<typeof Timestamp>;

/** IANA timezone name, validated against the runtime's Intl database. */
export const TimeZone = z.string().min(1).refine(isValidTimeZone, { error: "Unknown IANA timezone" });
export type TimeZone = z.infer<typeof TimeZone>;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** IANA timezone of this device, or `undefined` when the platform does not give a valid one. */
export function deviceTimeZone(): string | undefined {
  const parsed = TimeZone.safeParse(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  return parsed.success ? parsed.data : undefined;
}

/** Convert a free-form name into a slug (`Chief of Staff` -> `chief-of-staff`). */
export function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "bot"
  );
}
