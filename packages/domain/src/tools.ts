import { z } from "zod";
import { ModelVendor } from "./brain";
import { Id, Slug, Timestamp } from "./ids";
import { ActionClass } from "./policy";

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

/**
 * Action Class for an App (Composio) tool from its tags and slug. Tags are hints from the
 * vendor; the slug verb decides when tags are missing. Anything unknown is `destructive`,
 * so it always asks and can never become permanent Allow.
 *
 * A write verb wins over a read verb and over a read-only tag: `TRELLO_CREATE_LIST` changes data
 * although `LIST` is also a read verb. `SET`, `DRAFT`, and `LABEL` can be nouns (`GET_LABEL`), so
 * for these the first verb of the slug decides.
 */
export function classifyAppTool(slug: string, tags: ReadonlyArray<string> = []): ActionClass {
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if (t.has("destructivehint") || t.has("destructive")) return "destructive";
  const s = slug.toUpperCase();
  if (/(^|_)(DELETE|REMOVE|TRASH|DESTROY|PURGE|CANCEL|REVOKE|ARCHIVE)(_|$)/.test(s)) return "destructive";
  if (/(^|_)(PAY|PURCHASE|CHARGE|BUY|SUBSCRIBE|REFUND|TRANSFER)(_|$)/.test(s)) return "spend";
  if (/(^|_)(SEND|REPLY|FORWARD|POST|PUBLISH|SHARE|INVITE|NOTIFY)(_|$)/.test(s)) return "send";
  if (/(^|_)(CREATE|UPDATE|ADD|EDIT|PATCH|MOVE|INSERT|UPLOAD|MODIFY|RENAME|MARK)(_|$)/.test(s)) return "write";
  const read = s.search(/(^|_)(GET|LIST|FETCH|SEARCH|FIND|READ|QUERY|DESCRIBE|LOOKUP|CHECK)(_|$)/);
  const write = s.search(/(^|_)(SET|DRAFT|LABEL)(_|$)/);
  if (write >= 0 && (read < 0 || write < read)) return "write";
  if (read >= 0 || t.has("readonlyhint") || t.has("read_only")) return "read";
  return "destructive";
}

// ---------------------------------------------------------------------------------------------
// Apps (Composio)
// ---------------------------------------------------------------------------------------------

export const AppStatus = z.enum(["connected", "needs-sign-in", "error"]);

export const AppConnection = z.object({
  /** Composio toolkit slug, for example `gmail`. */
  toolkit: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  status: AppStatus,
  accountLabel: z.string().nullable().default(null),
  connectedAt: Timestamp.nullable().default(null),
  updatedAt: Timestamp,
});
export type AppConnection = z.infer<typeof AppConnection>;

export const AppCatalogItem = z.object({
  toolkit: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  description: z.string().max(500).default(""),
  connected: z.boolean(),
});
export type AppCatalogItem = z.infer<typeof AppCatalogItem>;

/** App sign-in link. Composio sign-in links expire after 10 minutes (harness.md §1). */
export const AppConnectLink = z.object({
  toolkit: z.string(),
  redirectUrl: z.url(),
  expiresAt: Timestamp,
});
export type AppConnectLink = z.infer<typeof AppConnectLink>;

export const APP_LINK_TTL_MS = 10 * 60_000;

/** A small built-in catalog so Settings `Apps` works before the first Composio search. */
export const DEFAULT_APP_CATALOG: ReadonlyArray<{ toolkit: string; name: string; description: string }> = [
  { toolkit: "gmail", name: "Gmail", description: "Read, draft, and send email." },
  { toolkit: "googlecalendar", name: "Google Calendar", description: "Read and change calendar events." },
  { toolkit: "googledrive", name: "Google Drive", description: "Find and read files." },
  { toolkit: "notion", name: "Notion", description: "Read and edit pages." },
  { toolkit: "github", name: "GitHub", description: "Issues, pull requests, and repositories." },
  { toolkit: "slack", name: "Slack", description: "Read and post messages." },
  { toolkit: "linear", name: "Linear", description: "Issues and projects." },
];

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
});
export type McpToolReview = z.infer<typeof McpToolReview>;

export const McpServerInfo = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  url: z.string(),
  status: z.enum(["connected", "needs-sign-in", "error"]),
  /** Vault Secret name injected as the auth header (host-bound), or null. */
  authSecretName: z.string().nullable(),
  tools: z.array(McpToolReview),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type McpServerInfo = z.infer<typeof McpServerInfo>;

export const AddMcpServerInput = z.object({
  name: z.string().min(1).max(80),
  url: z.url(),
  /** Optional Vault Secret name for `Authorization: Bearer`. The value never passes here. */
  authSecretName: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/)
    .max(64)
    .optional(),
});
export type AddMcpServerInput = z.infer<typeof AddMcpServerInput>;

export const ConfirmMcpToolsInput = z.object({
  tools: z.array(z.object({ name: z.string().min(1), actionClass: ActionClass.nullable() })).max(500),
});
export type ConfirmMcpToolsInput = z.infer<typeof ConfirmMcpToolsInput>;

// ---------------------------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------------------------

export const SkillReviewInput = z.object({
  source: z.enum(["github", "skills.sh"]),
  /** `owner/repo` (GitHub) or `owner/repo` as listed on skills.sh. */
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "Use owner/repo"),
  /** Folder of the Skill inside the repository (holds SKILL.md). Empty = repository root. */
  path: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_./-]*$/)
    .default(""),
  /** Branch, tag, or commit. Default: the default branch. */
  ref: z.string().max(200).optional(),
});
export type SkillReviewInput = z.infer<typeof SkillReviewInput>;

export const SkillReviewFile = z.object({
  path: z.string(),
  size: z.number().int().min(0),
  isScript: z.boolean(),
  /** Full text for review (capped). Binary files show `null`. */
  content: z.string().nullable(),
});

/** Shown before install or update: every file, every script, and the requested Action Classes. */
export const SkillReview = z.object({
  reviewId: Id,
  slug: Slug,
  name: z.string(),
  description: z.string(),
  source: z.enum(["github", "skills.sh"]),
  repo: z.string(),
  path: z.string(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  files: z.array(SkillReviewFile),
  actionClasses: z.array(ActionClass),
  /** Set when this review updates an installed Skill. */
  updatesCommitSha: z.string().nullable(),
  expiresAt: Timestamp,
});
export type SkillReview = z.infer<typeof SkillReview>;

export const InstallSkillInput = z.object({ reviewId: Id });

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

export const VendorModel = z.object({ id: z.string().min(1).max(200), enabled: z.boolean() });

export const VendorEntry = z.object({
  vendor: ModelVendor,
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

export const UpdateVendorInput = z.object({
  refresh: z.boolean().optional(),
  baseUrl: z.url().optional(),
  models: z.array(VendorModel).max(1000).optional(),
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
};

/**
 * Echo Model for development and E2E only (monorepo.md "Harness E2E"). Never available in
 * production. It needs no BYOK Key and answers from probes (`/tool`, `/send`, `/slowstep`, ...).
 */
export const ECHO_MODEL_ID = "duckbot-echo";
