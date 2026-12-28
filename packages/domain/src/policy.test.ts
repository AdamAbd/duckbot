import { describe, expect, it } from "vite-plus/test";
import {
  ACTION_CLASSES,
  DEFAULT_ACTION_CLASS_POLICY,
  NEW_BOT_POLICY,
  Policy,
  PolicyRuleError,
  ACTION_CLASS_LABELS,
  applyPolicyUpdate,
  canPermanentlyAllow,
  UpdatePolicyInput,
  decide,
  presetPolicy,
  setActionClassLevel,
} from "./policy";

describe("Action Class rules", () => {
  it("never allows permanent Allow for spend or destructive", () => {
    expect(canPermanentlyAllow("spend")).toBe(false);
    expect(canPermanentlyAllow("destructive")).toBe(false);
    const policy = presetPolicy("ask-for-changes");
    expect(() => setActionClassLevel(policy, "spend", "allow")).toThrow(PolicyRuleError);
    expect(() => setActionClassLevel(policy, "destructive", "allow")).toThrow(PolicyRuleError);
    expect(setActionClassLevel(policy, "send", "allow").levels.send).toBe("allow");
  });

  it("rejects a stored Policy with spend or destructive Allow", () => {
    const bad = { ...presetPolicy("act-freely"), levels: { ...presetPolicy("act-freely").levels, spend: "allow" } };
    expect(Policy.safeParse(bad).success).toBe(false);
    // Even corrupt data resolves to Ask at decision time.
    expect(decide(bad as Policy, "spend")).toBe("ask");
  });

  it("keeps spend and destructive at Ask in every preset that permits them", () => {
    for (const preset of ["ask-for-changes", "act-freely", "ask-everything"] as const) {
      const p = presetPolicy(preset);
      expect(p.levels.spend).toBe("ask");
      expect(p.levels.destructive).toBe("ask");
      expect(Policy.safeParse(p).success).toBe(true);
    }
  });

  it("uses the documented defaults", () => {
    expect(DEFAULT_ACTION_CLASS_POLICY).toEqual({
      read: "allow",
      write: "ask",
      send: "ask",
      execute: "ask",
      spend: "ask",
      destructive: "ask",
    });
    expect(ACTION_CLASSES).toHaveLength(6);
  });

  it("fails closed for unregistered tools", () => {
    expect(decide(presetPolicy("act-freely"), undefined)).toBe("deny");
  });

  it("starts new Bots in read-only first look", () => {
    expect(decide(NEW_BOT_POLICY, "read")).toBe("allow");
    expect(decide(NEW_BOT_POLICY, "write")).toBe("deny");
  });

  it("scopes permanent execute Allow per directory or Routine", () => {
    const p = {
      ...presetPolicy("act-freely"),
      executeScopes: [{ kind: "directory" as const, value: "~/code/duckbot" }],
    };
    expect(decide(p, "execute", { executeTarget: { kind: "directory", value: "~/code/duckbot" } })).toBe("allow");
    expect(decide(p, "execute", { executeTarget: { kind: "directory", value: "~/other" } })).toBe("ask");
    expect(decide(p, "execute")).toBe("ask");
  });

  it.each(["spend", "destructive"] as const)("refuses Allow for %s in each update, with or without a preset", (c) => {
    const current = presetPolicy("ask-for-changes");
    for (const preset of [undefined, "act-freely", "ask-everything"] as const) {
      const update = UpdatePolicyInput.parse({ ...(preset ? { preset } : {}), levels: { read: "deny", [c]: "allow" } });
      expect(() => applyPolicyUpdate(current, update)).toThrow(PolicyRuleError);
    }
    expect(current).toEqual(presetPolicy("ask-for-changes"));
    // Old settings that have Allow cannot be saved again with a different change.
    const old = { ...current, levels: { ...current.levels, [c]: "allow" as const } };
    expect(() => applyPolicyUpdate(old, { levels: { read: "ask" } })).toThrow(PolicyRuleError);
  });

  it("the same preset again keeps the double-check, and another preset removes it", () => {
    const freely = applyPolicyUpdate(presetPolicy("act-freely"), { autoReview: true, levels: { send: "ask" } });
    const again = applyPolicyUpdate(freely, { preset: "act-freely" });
    expect(again).toEqual({ ...presetPolicy("act-freely"), autoReview: true });
    expect(applyPolicyUpdate(freely, { preset: "ask-everything" }).autoReview).toBe(false);
  });

  it("has one name for each Action Class", () => {
    expect(Object.values(ACTION_CLASS_LABELS)).toEqual(["Read", "Write", "Send", "Run code", "Spend", "Delete"]);
  });

  it("allows Auto-Review only under Act freely", () => {
    expect(Policy.safeParse({ ...presetPolicy("act-freely"), autoReview: true }).success).toBe(true);
    expect(Policy.safeParse({ ...presetPolicy("ask-for-changes"), autoReview: true }).success).toBe(false);
  });
});
