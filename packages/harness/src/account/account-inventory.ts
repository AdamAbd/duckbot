import { accountPictureFolder, dataDownloadFolder } from "@duckbot/domain";

/**
 * Each place that can hold data of one User, with the step of `AccountRemoval` that empties it, or the reason why it
 * stays (docs/architecture/cloudflare.md, "Account Removal"). `account-inventory.test.ts` fails when the code has a
 * place that is not here: a new D1 table, R2 folder, KV key, or Durable Object class needs a decision.
 */

/** `?1` is the ID of the User. `rows`: the rows of this User in this table, and never a row of a different User. */
export type D1Place = { rows: string } | { stays: string };

const own = { rows: "user_id = ?1" };
const inOwn = (column: string, table: string) => `${column} IN (SELECT id FROM ${table} WHERE user_id = ?1)`;

/**
 * An OAuth client is an app, and other Users can have a consent for the same one. The deletion of the client would
 * delete their consents and tokens too, so such a client only loses its reference to this User (`releaseSharedClients`).
 */
const usedByOthers = ["oauth_consent", "oauth_refresh_token", "oauth_access_token"]
  .map(
    (t) =>
      `EXISTS (SELECT 1 FROM ${t} o WHERE o.client_id = oauth_client.client_id AND o.user_id IS NOT NULL AND o.user_id <> ?1)`,
  )
  .join(" OR ");
export const RELEASE_SHARED_CLIENTS = `UPDATE oauth_client SET user_id = NULL WHERE user_id = ?1 AND (${usedByOthers})`;

const json = (path: string) => `CASE WHEN json_valid(value) THEN json_extract(value, '${path}') END = ?1`;

/** In the order of the deletion: a row goes before the row that it refers to. */
export const D1_PLACES: Record<string, D1Place> = {
  pending_hub_removal: { stays: "The last step removes this retry after it empties the UserHub" },
  skill_stops: { stays: "A stop protects all Users and belongs to the service." },
  ready_bots: { stays: "The service owns the Bot catalog, drafts and tests." },
  skill_catalog: { stays: "The service owns the Skill Catalog. It contains no User data." },
  admin_activity: own,
  admin_runs: own,
  admin_health: { stays: "Service timings have no User identifiers or content." },
  open_approvals: own,
  bot_shares: { rows: inOwn("bot_id", "bots") },
  email_messages: own,
  email_threads: own,
  email_settings: own,
  telegram_connections: own,
  reports: own,
  skills: own,
  admin_skill_events: own,
  admin_bot_counts: own,
  admin_features: own,
  admin_apps: own,
  catalog_settings: { stays: "The service owns the catalog settings." },
  computers: own,
  desktops: own,
  pairing_codes: own,
  // A Pairing that nobody confirmed has no User.
  desktop_pairings: own,
  channel_members: { rows: `${inOwn("channel_id", "channels")} OR ${inOwn("bot_id", "bots")}` },
  group_members: { rows: `${inOwn("group_id", "groups")} OR ${inOwn("bot_id", "bots")}` },
  channels: own,
  groups: own,
  bots: own,
  oauth_access_token: own,
  oauth_refresh_token: own,
  oauth_consent: own,
  oauth_client: { rows: `user_id = ?1 AND NOT (${usedByOthers})` },
  /**
   * Reset links, password tries, codes of Coding Agents, and the state of a link of a sign-in method. The counts of
   * sign-ins have only a hash of the email with the network. They end after 15 minutes and stay.
   */
  verification: {
    rows: [
      "identifier IN ('password-reset:' || ?1, 'password-tries:user:' || ?1)",
      "id IN (SELECT 'password-tries:session:' || id FROM session WHERE user_id = ?1)",
      "(value = ?1 AND identifier NOT LIKE '%-tries:%')",
      json("$.userId"),
      json("$.link.userId"),
    ].join(" OR "),
  },
  session: own,
  account: own,
  user: { rows: "id = ?1" },
  oauth_client_resource: { stays: "It connects an app with the server. It goes with its client" },
  oauth_client_assertion: { stays: "IDs of used client assertions, without a User" },
  oauth_resource: { stays: "The address of the server" },
  jwks: { stays: "Signing keys of the server" },
};
/** Only the last transaction deletes them: until then, the same email cannot make a new account. */
export const LAST_TABLES = ["session", "account", "user"] as const;

/** R2. Each folder ends with a slash, so that the ID `abc` never matches `abcd`. */
export const R2_FOLDERS: Record<string, (userId: string) => string> = {
  attachments: (u) => `attachments/${encodeURIComponent(u)}/`,
  archive: (u) => `archive/${u}/`,
  reports: (u) => `reports/${u}/`,
  skills: (u) => `skills/${u}/`,
  pictures: accountPictureFolder,
  exports: dataDownloadFolder,
};

/** KV, by the first part of the key. */
export const KV_KEYS: Record<string, { step: "remove-keys" } | { stays: string }> = {
  "composio-hook": { step: "remove-keys" },
  "computer-agents": { step: "remove-keys" },
  "skill-check": { step: "remove-keys" },
  "ws-ticket": { stays: "It ends after one minute, and a stopped account gets none" },
  "desktop-code": { stays: "It ends after some minutes, and a stopped account gets none" },
  "model-catalog": { stays: "The list of Models, for all Users" },
  "vendor-policy": { stays: "The rules of a vendor, for all Users" },
  email: { stays: "The daily limit of the server, without a User. The outbox is only in development" },
};

export const DURABLE_OBJECTS: Record<string, "remove-objects" | "remove-hub"> = {
  BotAgent: "remove-objects",
  GroupDO: "remove-objects",
  ChannelDO: "remove-objects",
  DesktopRelay: "remove-objects",
  // Last: it holds the state of the removal.
  UserHub: "remove-hub",
};

/** Throws before any deletion. An empty ID would match a folder or rows of all Users. */
export function requireUserId(userId: unknown): string {
  if (typeof userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(userId))
    throw new Error("The removal of an account needs the ID of the User");
  return userId;
}
