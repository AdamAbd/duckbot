import { describe, expect, it } from "vite-plus/test";
import {
  ACTION_CLASSES,
  DEFAULT_ACTION_CLASS_POLICY,
  NEW_BOT_POLICY,
  Policy,
  PolicyRuleError,
  canPermanentlyAllow,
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

  it("allows Auto-Review only under Act freely", () => {
    expect(Policy.safeParse({ ...presetPolicy("act-freely"), autoReview: true }).success).toBe(true);
    expect(Policy.safeParse({ ...presetPolicy("ask-for-changes"), autoReview: true }).success).toBe(false);
  });
});
