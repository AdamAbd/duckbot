import { z } from "zod";

/** Risk category of a Bot action (harness.md §5). Every tool must register one. */
export const ActionClass = z.enum(["read", "write", "send", "execute", "spend", "destructive"]);
export type ActionClass = z.infer<typeof ActionClass>;

export const PolicyLevel = z.enum(["allow", "ask", "deny"]);
export type PolicyLevel = z.infer<typeof PolicyLevel>;

export const ACTION_CLASSES = ActionClass.options;

/** The one set of names for people (OD-10.8). No screen has its own copy. The internal names do not change. */
export const ACTION_CLASS_LABELS: Record<ActionClass, string> = {
  read: "Read",
  write: "Write",
  send: "Send",
  execute: "Run code",
  spend: "Spend",
  destructive: "Delete",
};

/** What `Delete` also contains. */
export const DELETE_DESCRIPTION = "Also a force-push, or the cancellation of a subscription.";

/** `spend` and `destructive` can never be permanent `Allow`. */
export const NEVER_PERMANENT_ALLOW: ReadonlySet<ActionClass> = new Set(["spend", "destructive"]);

export function canPermanentlyAllow(actionClass: ActionClass): boolean {
  return !NEVER_PERMANENT_ALLOW.has(actionClass);
}

/** From low to high risk. The order decides which Approvals still count, so it is not the order of the enum. */
const RISK_ORDER: readonly ActionClass[] = ["read", "write", "send", "execute", "spend", "destructive"];

/** True when `a` has a higher risk than `b`: an answer for `b` is not an answer for `a`. */
export function isStricterClass(a: ActionClass, b: ActionClass): boolean {
  return RISK_ORDER.indexOf(a) > RISK_ORDER.indexOf(b);
}

export type ActionClassPolicy = Record<ActionClass, PolicyLevel>;

export const DEFAULT_ACTION_CLASS_POLICY: ActionClassPolicy = {
  read: "allow",
  write: "ask",
  send: "ask",
  execute: "ask",
  spend: "ask",
  destructive: "ask",
};

export const PolicyPreset = z.enum(["ask-for-changes", "act-freely", "ask-everything", "read-only"]);
export type PolicyPreset = z.infer<typeof PolicyPreset>;

export const POLICY_PRESET_LABELS: Record<PolicyPreset, string> = {
  "ask-for-changes": "Ask for changes",
  "act-freely": "Act freely",
  "ask-everything": "Ask everything",
  "read-only": "Read-only first look",
};

const PRESETS: Record<PolicyPreset, ActionClassPolicy> = {
  "ask-for-changes": DEFAULT_ACTION_CLASS_POLICY,
  "act-freely": {
    read: "allow",
    write: "allow",
    send: "allow",
    execute: "allow",
    // Never permanent Allow, even under Act freely.
    spend: "ask",
    destructive: "ask",
  },
  "ask-everything": {
    read: "ask",
    write: "ask",
    send: "ask",
    execute: "ask",
    spend: "ask",
    destructive: "ask",
  },
  // Every new Bot starts here until the User connects an App or elevates Policy.
  "read-only": {
    read: "allow",
    write: "deny",
    send: "deny",
    execute: "deny",
    spend: "deny",
    destructive: "deny",
  },
};

/** Per-directory or per-Routine scope for a permanent `execute` Allow. */
export const ExecuteScope = z.object({
  kind: z.enum(["directory", "routine"]),
  value: z.string().min(1),
});
export type ExecuteScope = z.infer<typeof ExecuteScope>;

export const Policy = z
  .object({
    preset: PolicyPreset,
    levels: z.record(ActionClass, PolicyLevel),
    /** Optional Background Model check before risky calls; only valid under `act-freely`. */
    autoReview: z.boolean().default(false),
    executeScopes: z.array(ExecuteScope).default([]),
  })
  .superRefine((policy, ctx) => {
    for (const actionClass of NEVER_PERMANENT_ALLOW) {
      if (policy.levels[actionClass] === "allow") {
        ctx.addIssue({
          code: "custom",
          path: ["levels", actionClass],
          message: `${actionClass} can never be permanent Allow`,
        });
      }
    }
    if (policy.autoReview && policy.preset !== "act-freely") {
      ctx.addIssue({ code: "custom", path: ["autoReview"], message: "Auto-Review needs Act freely" });
    }
  });
export type Policy = z.infer<typeof Policy>;

export function presetPolicy(preset: PolicyPreset): Policy {
  return { preset, levels: { ...PRESETS[preset] }, autoReview: false, executeScopes: [] };
}

/** True when each level is the level of the saved preset. False after a change in `Custom`. */
export function followsPreset(policy: Policy): boolean {
  return ACTION_CLASSES.every((c) => policy.levels[c] === PRESETS[policy.preset][c]);
}

export const NEW_BOT_POLICY: Policy = presetPolicy("read-only");

export class PolicyRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyRuleError";
  }
}

/** `Custom`: set one Action Class level. Rejects permanent Allow for `spend`/`destructive`. */
export function setActionClassLevel(policy: Policy, actionClass: ActionClass, level: PolicyLevel): Policy {
  if (level === "allow" && !canPermanentlyAllow(actionClass)) {
    throw new PolicyRuleError(`${actionClass} can never be permanent Allow`);
  }
  return { ...policy, levels: { ...policy.levels, [actionClass]: level } };
}

export interface PolicyDecisionContext {
  /** Directory or Routine the `execute` action targets, for scoped Allow. */
  executeTarget?: ExecuteScope;
}

/**
 * Policy Gate decision for one action. Unregistered tools (`actionClass` undefined) fail closed.
 * A level stored as `allow` for `spend`/`destructive` (corrupt data) still resolves to `ask`.
 */
export function decide(
  policy: Policy,
  actionClass: ActionClass | undefined,
  context: PolicyDecisionContext = {},
): PolicyLevel {
  if (!actionClass) return "deny";
  const level = policy.levels[actionClass] ?? "ask";
  if (level === "allow" && !canPermanentlyAllow(actionClass)) return "ask";
  if (actionClass === "execute" && level === "allow" && policy.executeScopes.length > 0) {
    const target = context.executeTarget;
    const inScope =
      target !== undefined && policy.executeScopes.some((s) => s.kind === target.kind && s.value === target.value);
    return inScope ? "allow" : "ask";
  }
  return level;
}

/**
 * Bot Panel `Policy` update. `preset` replaces all levels; `levels` changes single Action
 * Classes (`Custom`). The server rejects permanent Allow for `spend` and `destructive`.
 */
export const UpdatePolicyInput = z.object({
  preset: PolicyPreset.exclude(["read-only"]).optional(),
  levels: z.partialRecord(ActionClass, PolicyLevel).optional(),
  autoReview: z.boolean().optional(),
  executeScopes: z.array(ExecuteScope).max(50).optional(),
});
export type UpdatePolicyInput = z.infer<typeof UpdatePolicyInput>;

/** Apply an update with every rule enforced (throws `PolicyRuleError`). */
export function applyPolicyUpdate(current: Policy, update: UpdatePolicyInput): Policy {
  let next: Policy = update.preset ? presetPolicy(update.preset) : { ...current, levels: { ...current.levels } };
  for (const [actionClass, level] of Object.entries(update.levels ?? {}) as Array<[ActionClass, PolicyLevel]>) {
    next = setActionClassLevel(next, actionClass, level);
  }
  if (update.autoReview !== undefined) next = { ...next, autoReview: update.autoReview };
  // The same preset again only resets the levels. It must not remove a check that the User turned on.
  else if (update.preset === current.preset) next = { ...next, autoReview: current.autoReview };
  else if (update.preset && update.preset !== "act-freely") next = { ...next, autoReview: false };
  if (update.executeScopes) next = { ...next, executeScopes: update.executeScopes };
  if (next.autoReview && next.preset !== "act-freely") throw new PolicyRuleError("Auto-Review needs Act freely");
  const parsed = Policy.safeParse(next);
  if (!parsed.success) throw new PolicyRuleError(parsed.error.issues[0]?.message ?? "Invalid Policy");
  return parsed.data;
}
