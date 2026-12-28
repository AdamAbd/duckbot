import { applyPolicyUpdate, presetPolicy } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { resolveBotPanel } from "./bot-route";
import { levelOptions, policyRows, presetValue } from "./policy-model";

describe("Policy rules in the Bot Panel", () => {
  it("never offers permanent Allow for spend or destructive", () => {
    expect(levelOptions("spend")).not.toContain("allow");
    expect(levelOptions("destructive")).not.toContain("allow");
    expect(levelOptions("read")).toContain("allow");
    expect(levelOptions("execute")).toContain("allow");
  });

  it("shows corrupt Allow on spend/destructive as Ask, like the Policy Gate", () => {
    const policy = {
      ...presetPolicy("act-freely"),
      levels: { ...presetPolicy("act-freely").levels, spend: "allow" as const },
    };
    const spend = policyRows(policy).find((r) => r.actionClass === "spend");
    expect(spend?.level).toBe("ask");
    expect(spend?.options).toEqual(["ask", "deny"]);
  });

  it("has no picked preset while a Bot is read-only", () => {
    expect(presetValue(presetPolicy("read-only"))).toBeUndefined();
    expect(presetValue(presetPolicy("act-freely"))).toBe("act-freely");
    const own = applyPolicyUpdate(presetPolicy("act-freely"), { levels: { send: "deny" } });
    expect(presetValue(own)).toBeUndefined();
    expect(presetValue(applyPolicyUpdate(own, { levels: { send: "allow" } }))).toBe("act-freely");
  });
});

describe("Bot Panel address (routes.md)", () => {
  const at = (q: string) => resolveBotPanel(new URLSearchParams(q));
  it("resolves tabs and drill-ins", () => {
    expect(at("panel=profile")).toEqual({ tab: "profile", drill: null });
    expect(at("panel=profile&view=models")).toEqual({ tab: "profile", drill: "models" });
    expect(at("panel=policy&mode=advanced")).toEqual({ tab: "policy", drill: null, custom: true });
    expect(at("panel=policy&mode=custom")).toEqual({ tab: "policy", drill: null, custom: true });
    expect(at("panel=policy&view=runs")).toEqual({ tab: "policy", drill: "runs", custom: false });
    expect(at("panel=memory&export=memory")).toEqual({ tab: "memory", drill: "export" });
    expect(at("panel=memory&view=activity")).toEqual({ tab: "memory", drill: "activity" });
    expect(at("thread=t1")).toBeNull();
  });
});
