// Better Auth core tables (email + password, OAuth accounts, sessions). Shape matches the
// Better Auth 1.7 Drizzle generator output. `user.timezone` is a Better Auth additional field
// (declared in apps/web auth config). Single-user accounts only: no organization plugin tables
// (ADR 0006).
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).default(false).notNull(),
  /** `accountPictureRecord()`. A sign-in with Google or GitHub can write an address here, and Duck Bot ignores it. */
  image: text("image"),
  timezone: text("timezone").default("UTC").notNull(),
  /** M8 Theme: `light`, `dark`, or `system` (Better Auth additional field, like `timezone`). */
  theme: text("theme", { enum: ["light", "dark", "system"] })
    .default("system")
    .notNull(),
  sendWith: text("send_with", { enum: ["enter", "mod-enter"] })
    .default("enter")
    .notNull(),
  /** Null: a User from before this column. The old value is still in the Bots (`advancedMode()` in apps/web). */
  advancedMode: integer("advanced_mode", { mode: "boolean" }).default(false),
  /**
   * `Delete account` (M42). With a value, the account is stopped: nobody and nothing gets access, and no work starts.
   * Each entry point reads it (docs/architecture/cloudflare.md, "Account Deletion").
   */
  deletionStartedAt: integer("deletion_started_at", { mode: "timestamp_ms" }),
  /** The final date: the server deletes the data after it. */
  deletionAt: integer("deletion_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** M41: `web`, `desktop`, `android`, or `ios`. Null: a sign-in from before this column. */
    app: text("app", { enum: ["web", "desktop", "android", "ios"] }),
    /** From the Desktop and mobile apps. A browser has none: the server reads its user agent. */
    deviceName: text("device_name"),
    /**
     * The app session that this browser session signed in, or `pending` before the app has it. Null after the User opens
     * Duck Bot in the browser itself.
     */
    appSessionId: text("app_session_id"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_userId_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("account_userId_idx").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(now)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);
