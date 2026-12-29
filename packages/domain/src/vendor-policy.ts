import { z } from "zod";

/**
 * Coding Agent vendor policy (ADR 0005). Stored as data in Cloudflare KV so operators can change
 * eligibility without a deploy. Checked by the Policy Gate before every scheduled Run.
 */

export const CodingAgent = z.enum(["claude-code", "codex", "agy", "opencode"]);
export type CodingAgent = z.infer<typeof CodingAgent>;

export const CODING_AGENT_LABELS: Record<CodingAgent, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  agy: "Antigravity",
  opencode: "OpenCode",
};

export const AuthMode = z.enum(["byok-api-key", "personal-access-token", "local-login"]);
export type AuthMode = z.infer<typeof AuthMode>;

export const Eligibility = z.enum(["allowed", "discouraged", "blocked"]);
export type Eligibility = z.infer<typeof Eligibility>;

export const RunKind = z.enum(["interactive", "scheduled"]);
export type RunKind = z.infer<typeof RunKind>;

export const VendorPolicy = z.object({
  agent: CodingAgent,
  /** Kill switch: `true` stops all new Runs of this Coding Agent immediately. */
  blocked: z.boolean().default(false),
  scheduled: z.record(AuthMode, Eligibility),
  interactive: z.record(AuthMode, Eligibility),
  updatedAt: z.string(),
});
export type VendorPolicy = z.infer<typeof VendorPolicy>;

/** KV key for one Coding Agent's policy. */
export function vendorPolicyKvKey(agent: CodingAgent): string {
  return `vendor-policy:${agent}`;
}

/** Launch defaults (ADR 0005, December 2026). */
export const DEFAULT_VENDOR_POLICIES: Record<CodingAgent, VendorPolicy> = {
  "claude-code": {
    agent: "claude-code",
    blocked: false,
    scheduled: { "byok-api-key": "allowed", "personal-access-token": "blocked", "local-login": "discouraged" },
    interactive: { "byok-api-key": "allowed", "personal-access-token": "blocked", "local-login": "allowed" },
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  codex: {
    agent: "codex",
    blocked: false,
    // Personal access tokens: eligible Business and Enterprise accounts only.
    scheduled: { "byok-api-key": "allowed", "personal-access-token": "allowed", "local-login": "blocked" },
    interactive: { "byok-api-key": "allowed", "personal-access-token": "allowed", "local-login": "allowed" },
    updatedAt: "2026-12-06T00:00:00.000Z",
  },

  opencode: {
    agent: "opencode",
    blocked: false,
    scheduled: { "byok-api-key": "blocked", "personal-access-token": "blocked", "local-login": "blocked" },
    interactive: { "byok-api-key": "allowed", "personal-access-token": "blocked", "local-login": "blocked" },
    updatedAt: "2026-12-29T00:00:00.000Z",
  },
  agy: {
    agent: "agy",
    blocked: false,
    scheduled: { "byok-api-key": "blocked", "personal-access-token": "blocked", "local-login": "allowed" },
    interactive: { "byok-api-key": "blocked", "personal-access-token": "blocked", "local-login": "allowed" },
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
};

export type VendorGateResult =
  | { ok: true }
  | { ok: false; reason: "vendor-blocked" | "auth-mode-blocked" | "auth-mode-discouraged" };

/**
 * Vendor part of the Policy Gate. `discouraged` modes run only when the User opted in
 * explicitly (`allowDiscouraged`), and never for unattended scheduled Runs by default.
 */
export function checkVendorPolicy(
  policy: VendorPolicy,
  kind: RunKind,
  authMode: AuthMode,
  options: { allowDiscouraged?: boolean } = {},
): VendorGateResult {
  if (policy.blocked) return { ok: false, reason: "vendor-blocked" };
  if (policy.agent === "opencode" && (kind !== "interactive" || authMode !== "byok-api-key"))
    return { ok: false, reason: "auth-mode-blocked" };
  const eligibility = policy[kind][authMode] ?? "blocked";
  if (eligibility === "blocked") return { ok: false, reason: "auth-mode-blocked" };
  if (eligibility === "discouraged" && !options.allowDiscouraged) {
    return { ok: false, reason: "auth-mode-discouraged" };
  }
  return { ok: true };
}
