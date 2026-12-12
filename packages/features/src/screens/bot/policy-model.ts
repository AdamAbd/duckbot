import {
  ACTION_CLASSES,
  POLICY_PRESET_LABELS,
  canPermanentlyAllow,
  type ActionClass,
  type Policy,
  type PolicyLevel,
  type PolicyPreset,
} from "@duckbot/domain";

/** Action Class names as people read them. */
export const ACTION_CLASS_LABELS: Record<ActionClass, string> = {
  read: "Read",
  write: "Write",
  send: "Send",
  execute: "Execute",
  spend: "Spend",
  destructive: "Destructive",
};

export const LEVEL_LABELS: Record<PolicyLevel, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

/** The three presets the Bot Panel offers (J2). `read-only` is a start state, never offered. */
export type OfferedPreset = Exclude<PolicyPreset, "read-only">;

export const PRESET_OPTIONS: { value: OfferedPreset; title: string; description: string }[] = [
  {
    value: "ask-for-changes",
    title: POLICY_PRESET_LABELS["ask-for-changes"],
    description: "Reads on its own. Asks before it writes, sends or runs.",
  },
  {
    value: "act-freely",
    title: POLICY_PRESET_LABELS["act-freely"],
    description: "Acts on its own. Always asks before it spends or deletes.",
  },
  {
    value: "ask-everything",
    title: POLICY_PRESET_LABELS["ask-everything"],
    description: "Asks before every action, even reading.",
  },
];

/**
 * Levels the UI may offer for one Action Class. `spend` and `destructive` can never be permanent
 * Allow, so `Allow` is never offered for them.
 */
export function levelOptions(actionClass: ActionClass): PolicyLevel[] {
  return canPermanentlyAllow(actionClass) ? ["allow", "ask", "deny"] : ["ask", "deny"];
}

export function policyRows(policy: Policy): { actionClass: ActionClass; level: PolicyLevel; options: PolicyLevel[] }[] {
  return ACTION_CLASSES.map((actionClass) => {
    const stored = policy.levels[actionClass] ?? "ask";
    // Corrupt data shows what the Policy Gate does: never Allow for spend/destructive.
    const level = stored === "allow" && !canPermanentlyAllow(actionClass) ? "ask" : stored;
    return { actionClass, level, options: levelOptions(actionClass) };
  });
}

/** One-line summary under the Bot name (`Asks before making changes`). */
export function policySummary(policy: Policy): string {
  switch (policy.preset) {
    case "ask-for-changes":
      return "Asks before making changes";
    case "act-freely":
      return "Acts on its own";
    case "ask-everything":
      return "Asks before every action";
    case "read-only":
      return "Read-only for now";
  }
}

/** The preset radio value. A read-only Bot has none picked yet. */
export function presetValue(policy: Policy): OfferedPreset | undefined {
  return policy.preset === "read-only" ? undefined : policy.preset;
}
