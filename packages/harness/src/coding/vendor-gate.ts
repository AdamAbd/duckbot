import {
  checkVendorPolicy,
  DEFAULT_VENDOR_POLICIES,
  VendorPolicy,
  vendorPolicyKvKey,
  type AuthMode,
  type CodingAgent,
  type RunKind,
  type VendorGateResult,
} from "@duckbot/domain";
import { logEvent } from "../observability/log";

/**
 * Coding Agent vendor policy from Cloudflare KV (ADR 0005). Read on every Run, never cached, so
 * an operator can set `blocked: true` and stop new Runs without a deploy:
 *
 *   cf kv key put vendor-policy:claude-code '{"agent":"claude-code","blocked":true,...}'
 *
 * A missing key uses the launch defaults. An invalid value or a failed read blocks the Coding
 * Agent: the value can be a kill switch that Duck Bot cannot read, so the gate fails closed.
 */
export async function readVendorPolicy(kv: KVNamespace, agent: CodingAgent): Promise<VendorPolicy> {
  try {
    const raw = await kv.get(vendorPolicyKvKey(agent), "json");
    if (raw === null && agent !== "opencode") return DEFAULT_VENDOR_POLICIES[agent];
    const parsed = VendorPolicy.safeParse(raw);
    if (parsed.success && parsed.data.agent === agent) return parsed.data;
    logEvent("error", "vendor_policy.invalid", { kind: agent });
  } catch {
    logEvent("error", "vendor_policy.read_failed", { kind: agent });
  }
  return { ...DEFAULT_VENDOR_POLICIES[agent], blocked: true };
}

export async function vendorGate(
  kv: KVNamespace,
  agent: CodingAgent,
  kind: RunKind,
  authMode: AuthMode,
): Promise<VendorGateResult> {
  const policy = await readVendorPolicy(kv, agent);
  const result = checkVendorPolicy(policy, kind, authMode);
  if (!result.ok) logEvent("warn", "vendor_policy.blocked", { kind: agent, reason: result.reason });
  return result;
}

/** Only the `blocked` flag (scheduled Routine pre-check). */
export async function vendorBlocked(kv: KVNamespace, agent: CodingAgent): Promise<boolean> {
  return (await readVendorPolicy(kv, agent)).blocked;
}
