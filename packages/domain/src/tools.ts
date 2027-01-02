import { z } from "zod";
import { AppCategory, AppConnectionType } from "./app-catalog";
import { Effort, ModelVendor } from "./brain";
import { CustomProviderFailure, CustomProviderId } from "./custom-provider";
import { Id, Slug, Timestamp } from "./ids";
import { OptionalModelType, OptionalReleaseDate, OptionalTokenLimit } from "./model-catalog";
import { CatalogSkill, CatalogCheck } from "./skill-catalog";
import { ActionClass } from "./policy";
import { CHOOSE_ACCOUNT_TOOL } from "./proactivity";
import { SecretName } from "./vault";

/**
 * Tool registry, Apps (Composio BYOK), custom HTTPS MCP servers, Skills, and Composer
 * suggestions (harness.md §1). Every tool registers an Action Class; unknown tools fail closed.
 */

export const ToolSource = z.enum(["builtin", "app", "mcp", "skill", "dev"]);
export type ToolSource = z.infer<typeof ToolSource>;

export const ToolInfo = z.object({
  name: z.string().min(1).max(64),
  source: ToolSource,
  actionClass: ActionClass,
  description: z.string().max(1000),
});
export type ToolInfo = z.infer<typeof ToolInfo>;

// ---------------------------------------------------------------------------------------------
// Apps (Composio)
// ---------------------------------------------------------------------------------------------

export const AppStatus = z.enum(["connected", "needs-sign-in", "error"]);

/** One App has at most this number of accounts, through Composio and MCP together (OD-14.4). */
export const MAX_APP_ACCOUNTS = 5;

/** One account of an App, through Composio or through the MCP server of the vendor. */
export const AppAccount = z.object({
  /** Empty only for an account from a server of before #230. */
  id: z.string().max(64),
  /** Only for an account through MCP: its server. The settings of a Bot use this ID (#234). `appsOfUser` fills it. */
  server: z.string().optional(),
  /** The name from the User. */
  name: z.string().nullable(),
  /** Who signed in, for example an email address. Personal data and untrusted text. */
  identity: z.string().nullable(),
  status: AppStatus,
  /** False for each account after the first one: a Bot can use it only after a choice of the User for that Bot. */
  onForBots: z.boolean(),
  /** Null: the User did not finish the first sign-in. It is not an account yet. */
  connectedAt: Timestamp.nullable(),
  updatedAt: Timestamp,
});
export type AppAccount = z.infer<typeof AppAccount>;

/** An App through Composio. `status`, `accountLabel` and the dates are the ones of the account that Bots use first. */
export const AppConnection = z.object({
  /** Composio toolkit slug, for example `gmail`. */
  toolkit: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  status: AppStatus,
  accountLabel: z.string().nullable().default(null),
  connectedAt: Timestamp.nullable().default(null),
  updatedAt: Timestamp,
  /** The oldest is first. Read them with `appAccounts`. */
  accounts: z.array(AppAccount).default([]),
});
export type AppConnection = z.infer<typeof AppConnection>;

/** All accounts of an App, also a sign-in that did not finish. A server from before #230 sends no list. */
export function allAppAccounts(app: AppConnection): AppAccount[] {
  if (app.accounts?.length) return app.accounts;
  const { status, accountLabel, connectedAt, updatedAt } = app;
  return [{ id: "", name: null, identity: accountLabel, status, onForBots: true, connectedAt, updatedAt }];
}

/** An account counts after its first sign-in, also when that sign-in expired. */
export const isAppAccount = (a: { status: AppConnection["status"] | null; connectedAt: unknown }) =>
  a.status === "connected" || a.connectedAt !== null;

/** The accounts that the User has. */
export const appAccounts = (app: AppConnection): AppAccount[] => allAppAccounts(app).filter(isAppAccount);

/** The name from the User, else the address. */
export const appAccountLabel = (account: Pick<AppAccount, "name" | "identity">, app: string): string =>
  account.name ?? account.identity ?? `${app} account`;

/** What the User selected for one Bot, by account ID. Without a value, the first account is on and each other one is off. */
export type AppAccountChoices = Readonly<Record<string, boolean>>;

/**
 * The key for each account and MCP server without its own value, also one that the User connects later. Only a copied or
 * ready-made Bot has it, with `false` (`NO_ACCOUNTS`). A client cannot send it (`UpdateBotSettingsInput`).
 */
const EACH_ACCOUNT = "*";

/** The start of a Bot with instructions from another person: all Apps and custom MCP servers are off. */
export const NO_ACCOUNTS: AppAccountChoices = { [EACH_ACCOUNT]: false };

/** The settings of a Bot know an account through MCP by its server. */
export const accountChoiceKey = (account: Pick<AppAccount, "id" | "server">): string => account.server ?? account.id;

export const isAccountOn = (
  account: Pick<AppAccount, "id" | "onForBots" | "server">,
  choices: AppAccountChoices = {},
): boolean => choices[accountChoiceKey(account)] ?? choices[EACH_ACCOUNT] ?? account.onForBots;

/** What the settings of a Bot say about Apps. */
export interface AppsOfBot {
  disabledApps: ReadonlyArray<string>;
  disabledMcpServers?: ReadonlyArray<string>;
  appAccountChoices?: AppAccountChoices | undefined;
}

/**
 * An MCP server is on for a Bot until the User turns it off. `onForBots`: false for each account of an App after the first
 * one. For a copy, each server is off until the User turns it on.
 */
export const isMcpServerOn = (
  { id, onForBots = true }: { id: string; onForBots?: boolean | undefined },
  bot: Pick<AppsOfBot, "appAccountChoices"> & { disabledMcpServers: ReadonlyArray<string> },
): boolean => !bot.disabledMcpServers.includes(id) && isAccountOn({ id, onForBots }, bot.appAccountChoices);

/**
 * The switch of an App turns off all its accounts, and their own choices stay for later. It is `disabledApps` for the
 * accounts through Composio, and `disabledMcpServers` for each account through MCP. Before #238 these were two switches,
 * so a Bot can still have only one of them off.
 */
const isSwitchedOff = (app: AppConnection, account: AppAccount, bot: AppsOfBot): boolean =>
  account.server === undefined
    ? bot.disabledApps.includes(app.toolkit)
    : (bot.disabledMcpServers?.includes(account.server) ?? false);

/** The accounts that this Bot can use, also one that needs a sign-in. */
export const accountsOnForBot = (app: AppConnection, bot: AppsOfBot): AppAccount[] =>
  appAccounts(app).filter((a) => isAccountOn(a, bot.appAccountChoices) && !isSwitchedOff(app, a, bot));

/** Did the User turn off the App for this Bot? Else it is on, but each account can be off. */
export function isAppOff(app: AppConnection, bot: AppsOfBot): boolean {
  const accounts = appAccounts(app);
  if (accounts.length === 0) return bot.disabledApps.includes(app.toolkit);
  return accountsOnForBot(app, bot).length === 0 && accounts.some((a) => isSwitchedOff(app, a, bot));
}

/** Can this Bot use this App now? `off`: the App, or each account that works, is off for the Bot. */
export function appStateOfBot(app: AppConnection, bot: AppsOfBot): "connected" | "off" | "not-connected" {
  const working = allAppAccounts(app).filter((a) => a.status === "connected");
  if (working.length === 0) return "not-connected";
  const on = accountsOnForBot(app, bot);
  if (on.some((a) => a.status === "connected")) return "connected";
  // An account that is on, but needs a sign-in: the other accounts do not replace it.
  return on.length > 0 ? "not-connected" : "off";
}

/** Did the User leave this App, and one of its accounts, on for the Bot? An account that needs a sign-in stays on. */
export const isAppOnForBot = (app: AppConnection, bot: AppsOfBot): boolean =>
  appAccounts(app).length === 0 ? !isAppOff(app, bot) : accountsOnForBot(app, bot).length > 0;

/** The one account that a call uses. The Approval stores it, so each change makes the Approval invalid. */
export const CallAppAccount = z.object({
  /** Name of the App, for example `Gmail`. */
  app: z.string(),
  /** From the User or the vendor: untrusted text and personal data. */
  name: z.string().nullable(),
  identity: z.string().nullable(),
  /** Only without an identity: the sign-in. A new one can be a different account, and nobody can compare the two. */
  signedInAt: z.number().optional(),
});
export type CallAppAccount = z.infer<typeof CallAppAccount>;

/** The input of `CHOOSE_ACCOUNT_TOOL`. The server makes it, never the Model. The User answers with the ID of one account. */
export const AccountQuestion = z.object({
  toolkit: z.string(),
  app: z.string(),
  accounts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        identity: z.string().nullable(),
        path: z.enum(["composio", "mcp"]),
      }),
    )
    .min(1)
    .max(MAX_APP_ACCOUNTS),
  /** The ID from the Model. It decides nothing: it only says if two calls ask the same. */
  proposed: z.string().optional(),
  /** The ID that the User selected. */
  account: z.string().optional(),
});
export type AccountQuestion = z.infer<typeof AccountQuestion>;

export function accountQuestion(approval: { toolName: string; input: unknown }): AccountQuestion | null {
  if (approval.toolName !== CHOOSE_ACCOUNT_TOOL) return null;
  return AccountQuestion.safeParse(approval.input).data ?? null;
}

/** The account of the call of an Approval, or null: the call has none, or the Approval is from before #233. */
export function approvalAccount(input: unknown): (CallAppAccount & { id: string }) | null {
  const found = z.object({ account: z.string(), accountOf: CallAppAccount }).safeParse(input).data;
  return found ? { id: found.account, ...found.accountOf } : null;
}

/**
 * The accounts that the text of the User names. It is strict, because a wrong `yes` uses a wrong account without a
 * question, and a wrong `no` only asks:
 *
 * - Only the full name counts, as the User wrote it in Settings. In other letters it counts only beside the name of
 *   the App: "my work Gmail", and not "my work".
 * - An address does not count. It can also be the person who gets the email.
 * - The longest name wins: "Work EU" does not name `Work`.
 */
export function namedAccounts(
  text: string,
  app: string,
  accounts: ReadonlyArray<Pick<AppAccount, "id" | "name">>,
): string[] {
  const plain = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let rest = plain(text);
  const found: string[] = [];
  const named = accounts.flatMap(({ id, name }) => (name && !name.includes("@") ? [{ id, name: plain(name) }] : []));
  for (const { id, name } of named.sort((a, b) => b.name.length - a.name.length)) {
    const whole = (pattern: string, flags: string) =>
      new RegExp(
        `(?<![\\p{L}\\p{N}_@+-]|[\\p{L}\\p{N}]\\.)(?:${pattern})(?![\\p{L}\\p{N}_@+-]|\\.[\\p{L}\\p{N}])`,
        flags,
      );
    const [n, a] = [escape(name), escape(app)];
    const matches = [whole(n, "gu"), whole(`${n} ${a}|${a} ${n}`, "giu")];
    if (!matches.some((m) => rest.search(m) >= 0)) continue;
    found.push(id);
    for (const m of matches) rest = rest.replace(m, "\n");
  }
  return found;
}

/** `Work · alex@example.com`, or null when nobody named the account. */
export const appAccountText = ({ name, identity }: Pick<AppAccount, "name" | "identity">): string | null =>
  [name, identity].filter(Boolean).join(" · ") || null;

export const appAccountLimitText = (app: string) =>
  `You have ${MAX_APP_ACCOUNTS} ${app} accounts. One App can have ${MAX_APP_ACCOUNTS}.`;

/** Without a value: the first sign-in of an App, or a new sign-in to its first account. */
export const ConnectAppInput = z.union([
  /** Another account. */
  z.strictObject({ add: z.literal(true) }),
  /** A new sign-in to this account. */
  z.strictObject({ account: z.string().min(1).max(64) }),
]);
export type ConnectAppInput = z.infer<typeof ConnectAppInput>;

/** One line of plain text. `null`: the address is the name again. */
export const RenameAppAccountInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u, "Use one line of plain text")
    .nullable(),
});
export type RenameAppAccountInput = z.infer<typeof RenameAppAccountInput>;

/** A Routine or a Trigger that pauses when its App Account goes. */
export const AccountPause = z.object({
  kind: z.enum(["routine", "trigger"]),
  id: Id,
  botId: Id,
  title: z.string().max(120),
});
export type AccountPause = z.infer<typeof AccountPause>;

/** `pauses`: what the User saw. Duck Bot pauses nothing else. When there is more, the User must see it first. */
export const DisconnectAppAccountInput = z.strictObject({ pauses: z.array(AccountPause).max(2000) });
export type DisconnectAppAccountInput = z.infer<typeof DisconnectAppAccountInput>;

export const isSamePause = (a: AccountPause, b: AccountPause): boolean =>
  a.kind === b.kind && a.id === b.id && a.botId === b.botId && a.title === b.title;

export const AppCatalogItem = z.object({
  toolkit: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  description: z.string().max(500).default(""),
  connected: z.boolean(),
  category: AppCategory.nullable().default(null),
  /** Position by usage, from 0. `null` when the catalog file has no usage order. */
  usageRank: z.number().int().min(0).nullable().default(null),
  /** Only `composio` needs a Composio Key. */
  connection: AppConnectionType.default("composio"),
});
export type AppCatalogItem = z.infer<typeof AppCatalogItem>;

/** Tools of one App with the same Action Class. */
export const AppToolGroup = z.object({
  /** `null`: the name does not say what the tool does. Duck Bot treats it as `destructive`. */
  actionClass: ActionClass.nullable(),
  count: z.number().int().min(1),
  /** Names of the first tools. */
  examples: z.array(z.string()).max(3),
});
export type AppToolGroup = z.infer<typeof AppToolGroup>;

/** What one App can do. It comes from a file, so it needs no Composio Key and no connection. */
export const AppDetails = z.object({
  toolkit: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  description: z.string().max(500),
  category: AppCategory.nullable(),
  /** `null`: the file does not have this App. */
  tools: z.array(AppToolGroup).nullable(),
  /** Day of the public Composio list. */
  toolsCheckedOn: z.string(),
  /** Only for an App that connects through the MCP server of its vendor. `tools` is then `null`: the server gives them. */
  mcp: z
    .object({
      developer: z.string(),
      website: z.string(),
      /** What the server can do, from the documentation of the vendor. */
      scope: z.array(z.object({ actionClass: ActionClass, text: z.string() })),
      /** The App connects with a key of the User. `page`: where they get it. `host`: the only place where it goes. */
      key: z.object({ page: z.url(), host: z.string() }).nullish(),
      /** Composio also has this App, for example for Triggers. */
      inComposio: z.boolean().optional(),
    })
    .nullish(),
});
export type AppDetails = z.infer<typeof AppDetails>;

/** App sign-in link. Composio sign-in links expire after 10 minutes (harness.md §1). */
export const AppConnectLink = z.object({
  toolkit: z.string(),
  redirectUrl: z.url(),
  expiresAt: Timestamp,
});
export type AppConnectLink = z.infer<typeof AppConnectLink>;

export const APP_LINK_TTL_MS = 10 * 60_000;

/** Composio BYOK Key binding (Vault). */
export const COMPOSIO_KEY_NAME = "COMPOSIO_API_KEY";
export const COMPOSIO_WEBHOOK_SECRET_NAME = "COMPOSIO_WEBHOOK_SECRET";

/** Composio trigger webhook payload (V3, `composio.trigger.message`). `data` is App content: never log it. */
export const ComposioTriggerEvent = z.object({
  id: z.string().min(1),
  type: z.string(),
  timestamp: z.string(),
  metadata: z
    .object({
      trigger_slug: z.string(),
      toolkit_slug: z.string().optional(),
      trigger_id: z.string().optional(),
      connected_account_id: z.string().optional(),
      user_id: z.string().nullable().optional(),
    })
    .loose(),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type ComposioTriggerEvent = z.infer<typeof ComposioTriggerEvent>;

/** What the Trigger seam receives (proactivity owns what happens next). */
export const TriggerEventInput = z.object({
  eventId: z.string(),
  source: z.literal("composio"),
  app: z.string(),
  event: z.string(),
  /** The App Account of the event. Null: Duck Bot does not know it, so the event wakes no Bot. */
  account: z.string().nullable(),
  receivedAt: Timestamp,
  data: z.record(z.string(), z.unknown()),
});
export type TriggerEventInput = z.infer<typeof TriggerEventInput>;

// ---------------------------------------------------------------------------------------------
// Custom HTTPS MCP
// ---------------------------------------------------------------------------------------------

export const McpToolReview = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(1000).default(""),
  /** Suggested from untrusted annotations (`suggestMcpActionClass`). */
  suggestedActionClass: ActionClass,
  /** Confirmed by the User. `null` = not confirmed: Bots cannot use the tool yet. */
  actionClass: ActionClass.nullable(),
  /** Changes with the definition of the tool. Send it back with the confirmation. */
  version: z.string().optional(),
});
export type McpToolReview = z.infer<typeof McpToolReview>;

export const McpServerInfo = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  url: z.string(),
  /** The App of the catalog that this server is. Without it, the User added the address. */
  app: z.string().nullish(),
  status: z.enum(["connected", "needs-sign-in", "error"]),
  /** Vault Secret name injected as the auth header (host-bound), or null. */
  authSecretName: z.string().nullable(),
  /** The User signed in on the page of the vendor (OAuth). */
  signedIn: z.boolean().optional(),
  /** The client ID from the User, for a vendor that needs one. Its secret never leaves `UserHub`. */
  clientId: z.string().nullish(),
  /** The vendor reported a limit. Duck Bot sends no call until it ends. `resetsAt`: null when the vendor gave no time. */
  limit: z.object({ resetsAt: Timestamp.nullable() }).nullish(),
  tools: z.array(McpToolReview),
  /** The App Account of a server with `app`. An App can have more than one (#238). */
  account: AppAccount.pick({ id: true, name: true, identity: true, onForBots: true, connectedAt: true }).nullish(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type McpServerInfo = z.infer<typeof McpServerInfo>;

const ClientValue = z
  .string()
  .max(2048)
  .regex(/^[\x21-\x7e]+$/, "Use only letters, numbers and symbols, without spaces.");

/** An OAuth client that the User made at a vendor. Duck Bot encrypts the secret and never sends it back. */
export const McpClientInput = z.strictObject({
  id: ClientValue,
  secret: ClientValue.optional(),
  /** `issuer` of the `McpClientRequest` that the User saw. The client works only there. */
  issuer: z.string().max(2048),
});
export type McpClientInput = z.infer<typeof McpClientInput>;

/** The vendor needs an OAuth client from the User. Nothing is saved. Send the same request again with `client`. */
export const McpClientRequest = z.object({
  needsClientId: z.literal(true),
  /** The User enters it at the vendor. */
  callbackUrl: z.url(),
  /** The authorization server. The client ID and its secret go only there. */
  issuer: z.string(),
  /** Page of the vendor for the client ID. Duck Bot knows it: it never comes from the server. */
  clientPage: z.url().nullable(),
});
export type McpClientRequest = z.infer<typeof McpClientRequest>;

export const AddMcpServerInput = z.object({
  name: z.string().min(1).max(80),
  url: z.url(),
  /** Optional Vault Secret name for `Authorization: Bearer`. The value never passes here. */
  authSecretName: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/)
    .max(64)
    .optional(),
  /**
   * The Surface can open a sign-in page, and how the User returns: `web` to the same browser, `app`
   * through `duckbot://`. Without it, a server that needs a sign-in is saved as `needs-sign-in`.
   */
  signIn: z.enum(["web", "app"]).optional(),
  client: McpClientInput.optional(),
});
export type AddMcpServerInput = z.infer<typeof AddMcpServerInput>;

/** The key of the User for an App: a new value, or a Secret in Vault that the User selected. */
export const McpAppKeyInput = z.union([
  z.strictObject({ value: ClientValue.min(8) }),
  z.strictObject({ secret: SecretName }),
]);
export type McpAppKeyInput = z.infer<typeof McpAppKeyInput>;

/** Connect an App of the catalog through the MCP server of its vendor. The address comes from the catalog. */
export const ConnectMcpAppInput = z.strictObject({
  app: z.string().regex(/^[a-z0-9_-]{1,64}$/),
  signIn: z.enum(["web", "app"]),
  client: McpClientInput.optional(),
  /** For an App that connects with a key. When the App has one account, it replaces the key of this account. */
  key: McpAppKeyInput.optional(),
  /** Another account of the App. */
  add: z.literal(true).optional(),
  /** The server of the account that gets the new key. */
  server: Id.optional(),
});
export type ConnectMcpAppInput = z.infer<typeof ConnectMcpAppInput>;

/** A new sign-in to a server that the User has. The server keeps its id and its confirmed tools. */
export const McpSignInAgainInput = z.object({
  signIn: z.enum(["web", "app"]),
  /** `change`: ask for a different client ID. Without `client`, Duck Bot uses the one that it has. */
  client: z.union([McpClientInput, z.literal("change")]).optional(),
});
export type McpSignInAgainInput = z.infer<typeof McpSignInAgainInput>;

/** The server needs a sign-in (OAuth). Nothing is saved. The connection gets the same `id` after the sign-in. */
export const McpSignIn = z.object({
  id: Id,
  /** Page of the vendor. Open it in the system browser. */
  authorizationUrl: z.url(),
  expiresAt: Timestamp,
});
export type McpSignIn = z.infer<typeof McpSignIn>;

export const McpSignInStatus = z.object({
  id: Id,
  status: z.enum(["waiting", "connected", "failed"]),
  /** Why it failed, in plain words. */
  problem: z.string().nullable(),
});
export type McpSignInStatus = z.infer<typeof McpSignInStatus>;

/** What the authorization server sends back. All of it is untrusted. Duck Bot never shows its text. */
export const McpSignInCallback = z.object({
  state: z.string().regex(/^(web|app)\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/),
  code: z.string().min(1).max(4096).optional(),
  iss: z.string().max(2048).optional(),
  error: z.string().max(256).optional(),
});
export type McpSignInCallback = z.infer<typeof McpSignInCallback>;

export const ConfirmMcpToolsInput = z.object({
  tools: z
    .array(
      z.object({
        name: z.string().min(1),
        actionClass: ActionClass.nullable(),
        /** The version that the User saw. Duck Bot refuses the confirmation when it changed. Older apps do not send it. */
        version: z.string().max(100).optional(),
      }),
    )
    .max(500),
});
export type ConfirmMcpToolsInput = z.infer<typeof ConfirmMcpToolsInput>;

// ---------------------------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------------------------

export const SkillRepository = z.object({
  repo: z.string(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  paths: z.array(z.string()),
});
export type SkillRepository = z.infer<typeof SkillRepository>;

export const SkillReviewInput = z.object({
  /** A selection must still match the commit of the repository list. */
  expectedCommit: SkillRepository.shape.commitSha.optional(),
  source: z.enum(["github", "skills.sh"]),
  /** `owner/repo` (GitHub) or `owner/repo` as listed on skills.sh. */
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "Use owner/repo"),
  /** Folder of the Skill inside the repository (holds SKILL.md). Empty = repository root. */
  path: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_./ -]*$/)
    .refine((path) => !path || path.split("/").every((part) => part && part !== "." && part !== ".."))
    .default(""),
  /** Branch, tag, or commit. Default: the default branch. */
  ref: z.string().max(200).optional(),
});
export type SkillReviewInput = z.infer<typeof SkillReviewInput>;

export const SkillUpload = z.union([
  z.strictObject({ source: z.literal("upload"), zip: z.string() }),
  z.strictObject({
    source: z.literal("upload"),
    files: z.array(z.strictObject({ path: z.string().max(512), data: z.string() })).max(50, "Choose up to 50 files."),
  }),
]);
export type SkillUpload = z.infer<typeof SkillUpload>;
export const SkillReviewRequest = z.union([
  z.strictObject({
    source: z.literal("catalog"),
    id: z.string().min(1).max(200),
    expectedCommit: SkillRepository.shape.commitSha,
  }),
  SkillReviewInput.extend({ copy: z.object({ bot: Slug, slug: Slug }).optional() }),
  SkillUpload,
  z.strictObject({ source: z.literal("bot"), bot: Slug, task: z.string().trim().min(1).max(4000) }),
]);
export type SkillReviewRequest = z.infer<typeof SkillReviewRequest>;

/** Where a Skill comes from. Updates come from the same place. */
export const SkillOrigin = z.object({
  source: z.enum(["github", "skills.sh", "upload"]),
  repo: z.string(),
  path: z.string(),
  /** Branch, tag, or commit. `null`: the default branch. */
  ref: z.string().nullable().default(null),
});
export type SkillOrigin = z.infer<typeof SkillOrigin>;

/** `skills.sh` lists GitHub repositories, and GitHub ignores the case of a repository name. */
export function sameSkillOrigin(a: SkillOrigin, b: SkillOrigin): boolean {
  if (a.source === "upload" || b.source === "upload") return a.source === b.source && a.repo === b.repo;
  return a.repo.toLowerCase() === b.repo.toLowerCase() && a.path === b.path && a.ref === b.ref;
}

export const SkillReviewFile = z.object({
  path: z.string(),
  size: z.number().int().min(0),
  isScript: z.boolean(),
  /** Full text for review (capped). Binary files show `null`. */
  content: z.string().nullable(),
});

/** One file that is different in a newer version of an installed Skill. */
export const SkillFileChange = z.object({ path: z.string(), kind: z.enum(["added", "changed", "removed"]) });
export type SkillFileChange = z.infer<typeof SkillFileChange>;

/** Shown before install or update: every file, every script, and the requested Action Classes. */
export const SkillReview = z.object({
  checks: z.array(CatalogCheck).optional(),
  catalog: CatalogSkill.optional(),
  reviewId: Id,
  slug: Slug,
  name: z.string(),
  description: z.string(),
  source: z.enum(["github", "skills.sh", "upload"]),
  repo: z.string(),
  path: z.string(),
  /** Branch, tag, or commit that the User gave. `null`: the default branch. */
  ref: z.string().nullable().default(null),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  files: z.array(SkillReviewFile),
  actionClasses: z.array(ActionClass),
  /** Set when this review updates an installed Skill. */
  updatesCommitSha: z.string().nullable(),
  /** The source of the installed Skill, only when this review has a different one. The User must confirm it. */
  replacesSource: SkillOrigin.nullable().default(null),
  /** The files that are different from the installed version. Null for a new Skill. */
  changes: z.array(SkillFileChange).nullable().default(null),
  expiresAt: Timestamp,
});
export type SkillReview = z.infer<typeof SkillReview>;

/** A newer version of an installed Skill. Nothing installs before the User reviews it. */
export const SkillUpdate = z.object({
  slug: Slug,
  /** The installed version that this update is for. */
  fromCommitSha: z.string(),
  commitSha: z.string(),
  /** From `SKILL.md`. Many Skills have none. */
  version: z.string().nullable(),
  /** A safe commit can have the same files as a stopped version. */
  changes: z.array(SkillFileChange),
});
export type SkillUpdate = z.infer<typeof SkillUpdate>;

/** The answer of the update check. */
export const SkillChecks = z.object({
  updates: z.array(SkillUpdate),
  /** Skills whose repository, branch, tag or folder is not on GitHub now. The installed files stay. */
  missing: z.array(SkillUpdate.pick({ slug: true, fromCommitSha: true })),
});
export type SkillChecks = z.infer<typeof SkillChecks>;

/** One file of an installed Skill, as plain text. */
export const SkillFileText = z.object({
  path: z.string(),
  /** `null` for a file that is not text. */
  content: z.string().nullable(),
  /** The file is longer than `content`. */
  truncated: z.boolean(),
});
export type SkillFileText = z.infer<typeof SkillFileText>;

export const InstallSkillInput = z.object({
  copyBot: Slug.optional(),
  reviewId: Id,
  /** The User confirmed `replacesSource` of the review. Without it, a different source does not install. */
  confirmSourceChange: z.boolean().optional(),
});

/** Skill scripts stay inert until M3 (Computer or Desktop only, Action Class `execute`). */
export const SKILL_SCRIPT_EXTENSIONS = [
  ".sh",
  ".bash",
  ".zsh",
  ".py",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".rb",
  ".ps1",
  ".pl",
];

export function isSkillScript(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.startsWith("scripts/") || SKILL_SCRIPT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Parse the YAML-like frontmatter of SKILL.md (flat `key: value` lines only). */
export function parseSkillFrontmatter(markdown: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  const out: Record<string, string> = {};
  if (!match?.[1]) return out;
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (m?.[1]) out[m[1]] = (m[2] ?? "").replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

/** The version that `SKILL.md` declares: `version` or `metadata.version` in its frontmatter. */
export function skillVersion(markdown: string): string | null {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] ?? "";
  const value = /^[ \t]*version:[ \t]*["']?([0-9A-Za-z][0-9A-Za-z.+-]{0,31})["']?[ \t]*\r?$/m.exec(head)?.[1];
  return value ? value.replace(/^v(?=\d)/, "") : null;
}

// ---------------------------------------------------------------------------------------------
// Composer suggestions (`@` Apps, `/` Skills)
// ---------------------------------------------------------------------------------------------

export const SuggestionTrigger = z.enum(["@", "/"]);
export type SuggestionTrigger = z.infer<typeof SuggestionTrigger>;

export const ComposerSuggestion = z.object({
  /** M5: `bot` mentions another Bot (`@research-bot`). */
  kind: z.enum(["app", "skill", "bot"]),
  /** Inserted after the trigger: toolkit slug (`gmail`) or Skill slug (`weekly-review`). */
  id: z.string(),
  label: z.string(),
  description: z.string().default(""),
  /** Apps: connected or not. Skills: always true. */
  available: z.boolean(),
  /** M5: Bot suggestions carry the `duckvatar` character. */
  character: z.enum(["chief-of-staff", "code-bot", "research-bot"]).optional(),
});
export type ComposerSuggestion = z.infer<typeof ComposerSuggestion>;

// ---------------------------------------------------------------------------------------------
// Model vendors (Settings `Models`)
// ---------------------------------------------------------------------------------------------

/** Why the last Model request to a provider failed. A code only: never the key or the text of the provider. */
export const ProviderProblemCode = z.enum(["key_refused", "limit_reached", "no_access", "unavailable"]);
export type ProviderProblemCode = z.infer<typeof ProviderProblemCode>;

export const ProviderProblem = z.object({ code: ProviderProblemCode, at: Timestamp });
export type ProviderProblem = z.infer<typeof ProviderProblem>;

export const VendorModel = z.object({
  id: z.string().min(1).max(200),
  enabled: z.boolean(),
  /** From the live list of the vendor. Absent when the vendor gives none. Read it with `modelType()`. */
  type: OptionalModelType,
  /** The levels that the User selected. Only for a Model of a custom provider. */
  effort: z.array(Effort).optional().catch(undefined),
  /** Token limits and release date from the live list of the vendor. */
  contextWindow: OptionalTokenLimit,
  maxInput: OptionalTokenLimit,
  maxOutput: OptionalTokenLimit,
  released: OptionalReleaseDate,
});
export type VendorModel = z.infer<typeof VendorModel>;

export const VendorEntry = z.object({
  vendor: ModelVendor,
  /** A custom provider. Then `label` is its name, and each Model ID starts with this ID. */
  provider: CustomProviderId.optional(),
  label: z.string(),
  /** For Workers AI and OpenAI-compatible providers: the HTTPS base URL. */
  baseUrl: z.string().nullable(),
  models: z.array(VendorModel),
  hasKey: z.boolean(),
  keyHint: z.string().nullable(),
  /** Slots that use this vendor: removing it is refused while any slot does. */
  usedBySlots: z.array(z.enum(["main", "background", "backup"])),
  /** Absent from an older server. An older app reads a code that it does not know as no problem. */
  problem: ProviderProblem.nullish().catch(null),
  createdAt: Timestamp,
});
export type VendorEntry = z.infer<typeof VendorEntry>;

export const AddVendorInput = z.object({
  vendor: ModelVendor,
  baseUrl: z.url().optional(),
  models: z.array(z.string().min(1).max(200)).max(50).default([]),
});
export type AddVendorInput = z.infer<typeof AddVendorInput>;

/** `failed` and `cancelled`: the server saved nothing. The three results are an answer, not an error of the request. */
export const CustomProviderResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), id: CustomProviderId, vendors: z.array(VendorEntry) }),
  CustomProviderFailure,
  z.object({ status: z.literal("cancelled") }),
]);
export type CustomProviderResult = z.infer<typeof CustomProviderResult>;

export const MAX_VENDOR_MODELS = 1000;

/**
 * The list with a Model that the User adds by its ID, or with its new levels. When the list is full, the last Model
 * that is off makes room: it comes from the list of the provider.
 */
export function withOwnModel(models: readonly VendorModel[], own: VendorModel): VendorModel[] {
  if (models.some((m) => m.id === own.id)) return models.map((m) => (m.id === own.id ? own : m));
  const off = models.length < MAX_VENDOR_MODELS ? -1 : models.map((m) => m.enabled).lastIndexOf(false);
  return [own, ...models.filter((_, i) => i !== off)];
}

export const UpdateVendorInput = z.object({
  refresh: z.boolean().optional(),
  baseUrl: z.url().optional(),
  models: z.array(VendorModel).max(MAX_VENDOR_MODELS).optional(),
});
export type UpdateVendorInput = z.infer<typeof UpdateVendorInput>;

export const VENDOR_LABELS: Record<z.infer<typeof ModelVendor>, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  openrouter: "OpenRouter",
  "workers-ai": "Workers AI",
  "vercel-ai-gateway": "Vercel AI Gateway",
  "openai-compatible": "OpenAI-compatible",
  elevenlabs: "ElevenLabs",
};

/**
 * Echo Model for development and E2E only (monorepo.md "Harness E2E"). Never available in
 * production. It needs no BYOK Key and answers from probes (`/tool`, `/send`, `/slowstep`, ...).
 */
export const ECHO_MODEL_ID = "duckbot-echo";
