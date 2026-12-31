import { z } from "zod";
import { CatalogCheck } from "./skill-catalog";
import { MINUTE_MS } from "./clock";
import { Id, Slug, Timestamp } from "./ids";
import { ActionClass } from "./policy";
import { CodingAgent } from "./vendor-policy";

// ---------------------------------------------------------------------------------------------
// Skill
// ---------------------------------------------------------------------------------------------

export const SkillSource = z.enum(["github", "skills.sh", "upload"]);

export const Skill = z.object({
  id: Id,
  slug: Slug,
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(""),
  source: SkillSource,
  /** `owner/repo` or the fixed label `Upload`. */
  repo: z.string().min(1),
  path: z.string().default(""),
  /** Branch, tag, or commit for updates. `null`: the default branch. */
  ref: z.string().nullable().default(null),
  /** The full commit SHA or a fixed version from the uploaded files. */
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  files: z.array(z.object({ path: z.string(), size: z.number().int().min(0), isScript: z.boolean() })),
  /** Requested Action Classes, reviewed before install. Scripts always request `execute`. */
  actionClasses: z.array(ActionClass),
  stopReason: z.string().optional(),
  checks: z.array(CatalogCheck).optional(),
  installedAt: Timestamp,
});
export type Skill = z.infer<typeof Skill>;

/** Skill scripts always use Action Class `execute` and run only on a Computer or Desktop. */
export function skillActionClasses(
  files: ReadonlyArray<{ isScript: boolean }>,
  declared: ActionClass[],
): ActionClass[] {
  const set = new Set<ActionClass>(declared);
  if (files.some((f) => f.isScript)) set.add("execute");
  return [...set];
}

// ---------------------------------------------------------------------------------------------
// App (Composio) and custom MCP
// ---------------------------------------------------------------------------------------------

export const App = z.object({
  id: Id,
  /** Composio toolkit slug, for example `gmail`. */
  toolkit: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(["connected", "needs-sign-in", "error"]),
  accountLabel: z.string().nullable().default(null),
  connectedAt: Timestamp.nullable(),
});
export type App = z.infer<typeof App>;

export const CustomMcpServer = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  url: z.url().refine((u) => u.startsWith("https://"), "Custom MCP servers must use HTTPS"),
  status: z.enum(["connected", "needs-sign-in", "error"]),
  /** User-confirmed Action Class per tool. MCP annotations are untrusted hints. */
  tools: z.array(z.object({ name: z.string(), actionClass: ActionClass.nullable() })),
  createdAt: Timestamp,
});
export type CustomMcpServer = z.infer<typeof CustomMcpServer>;

/**
 * Initial Action Class guess from untrusted MCP annotations. `destructiveHint` defaults to
 * `true` per the MCP spec, so a tool without `readOnlyHint` is treated as destructive.
 * The User must still confirm before Bots use the tool.
 */
export function suggestMcpActionClass(
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean } = {},
): ActionClass {
  if (annotations.readOnlyHint) return "read";
  if (annotations.destructiveHint === false) return "write";
  return "destructive";
}

// ---------------------------------------------------------------------------------------------
// Computer (Instabox) and Desktop
// ---------------------------------------------------------------------------------------------

export const DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES = 30;

export const DesktopPlatform = z.enum(["macos", "windows", "linux"]);

/** Missing fields mean that this connection has no support for the function. */
export const ComputerCapabilities = z.object({
  screenView: z.boolean().optional(),
  screenInput: z.boolean().optional(),
  terminal: z.boolean().optional(),
  runOutput: z.boolean().optional(),
});
export type ComputerCapabilities = z.infer<typeof ComputerCapabilities>;

export function availableCapabilities(report: ComputerCapabilities = {}, disabled = "") {
  const off = new Set(disabled.split(",").map((item) => item.trim()));
  return {
    screenView: report.screenView === true && !off.has("screenView"),
    screenInput: report.screenInput === true && !off.has("screenInput"),
    terminal: report.terminal === true && !off.has("terminal"),
    runOutput: report.runOutput === true && !off.has("runOutput"),
  };
}

export const Computer = z.object({
  id: Id,
  provider: z.literal("instabox"),
  name: z.string(),
  status: z.enum(["running", "paused", "creating", "error"]),
  autoPauseMinutes: z
    .number()
    .int()
    .min(5)
    .max(24 * 60)
    .default(DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES),
  createdAt: Timestamp,
});
export type Computer = z.infer<typeof Computer>;

export const Desktop = z.object({
  id: Id,
  /** Device name, for example `MacBook Pro`. */
  name: z.string().min(1).max(80),
  platform: DesktopPlatform,
  /** Hash of the Ed25519 public key; D1 stores hashes only. */
  publicKeyHash: z.string(),
  online: z.boolean().default(false),
  pairedAt: Timestamp,
  revokedAt: Timestamp.nullable(),
});
export type Desktop = z.infer<typeof Desktop>;

export const PAIRING_CODE_LENGTH = 8;
export const PAIRING_CODE_TTL_MS = 10 * MINUTE_MS;
/** Crockford-style alphabet without look-alike characters (0/O, 1/I/L). */
export const PAIRING_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export const PairingCode = z
  .string()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ""))
  .pipe(
    z
      .string()
      .length(PAIRING_CODE_LENGTH)
      .regex(new RegExp(`^[${PAIRING_ALPHABET}]+$`)),
  );

/** Generate a single-use 8-character Pairing code from random bytes (inject for tests). */
export function generatePairingCode(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH * 2);
  let out = "";
  for (let i = 0; out.length < PAIRING_CODE_LENGTH && i < bytes.length; i += 1) {
    const b = bytes[i]!;
    // Rejection sampling keeps the distribution uniform.
    if (b < 256 - (256 % PAIRING_ALPHABET.length)) out += PAIRING_ALPHABET[b % PAIRING_ALPHABET.length];
  }
  if (out.length < PAIRING_CODE_LENGTH) return generatePairingCode(randomBytes);
  return out;
}

/** Closed Bridge command allowlist (bridge.md "Closed Command Protocol"). No arbitrary shell. */
export const BridgeCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("agents.detect") }),
  z.object({
    type: z.literal("session.start"),
    agent: CodingAgent,
    projectDir: z.string().min(1),
    prompt: z.string().min(1),
    mode: z.enum(["interactive", "scheduled"]),
    runId: Id,
    budget: z.object({ minutes: z.number().int().min(1).max(240) }),
  }),
  z.object({ type: z.literal("session.input"), runId: Id, input: z.string() }),
  z.object({ type: z.literal("session.cancel"), runId: Id }),
  z.object({ type: z.literal("projects.list") }),
]);
export type BridgeCommand = z.infer<typeof BridgeCommand>;

export const BridgeEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("session.event"), runId: Id, event: z.unknown() }),
  z.object({ type: z.literal("session.permission"), runId: Id, requestId: Id, summary: z.string() }),
  z.object({
    type: z.literal("session.done"),
    runId: Id,
    result: z.object({ branch: z.string().nullable(), pullRequestUrl: z.string().nullable(), summary: z.string() }),
  }),
]);
export type BridgeEvent = z.infer<typeof BridgeEvent>;
