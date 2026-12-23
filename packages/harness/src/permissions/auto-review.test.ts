import { presetPolicy, setActionClassLevel } from "@duckbot/domain";
import { fakeText, type FakeResponse } from "@tanstack/ai/testing";
import { describe, expect, it } from "vite-plus/test";
import { modelAutoReviewer, needsAutoReview } from "./auto-review";

const freely = presetPolicy("act-freely");
const checked = { ...freely, autoReview: true };

describe("needsAutoReview", () => {
  it.each(["write", "send", "execute"] as const)("checks a %s call that would run", (actionClass) => {
    expect(needsAutoReview(checked, actionClass)).toBe(true);
    expect(needsAutoReview(freely, actionClass)).toBe(false);
    expect(needsAutoReview(checked, actionClass, { userMessage: true })).toBe(false);
  });

  it.each(["write", "send", "execute"] as const)("leaves an alwaysAsk %s call to the User (EG-01)", (actionClass) => {
    expect(needsAutoReview(checked, actionClass, { alwaysAsk: true })).toBe(false);
  });

  it.each(["read", "spend", "destructive"] as const)("never checks %s", (actionClass) => {
    expect(needsAutoReview(checked, actionClass)).toBe(false);
  });

  it("never answers for the User when the Policy asks", () => {
    expect(needsAutoReview(setActionClassLevel(checked, "send", "ask"), "send")).toBe(false);
  });
});

describe("modelAutoReviewer", () => {
  const action = { toolName: "echo_send", actionClass: "send" as const, summary: "Send", input: { to: "bob" } };
  const reviewer = (response: FakeResponse) => {
    const adapter = fakeText();
    adapter.setResponses([response]);
    return { adapter, review: modelAutoReviewer(adapter) };
  };
  const answer = (text: string) => reviewer({ text }).review;

  it.each([
    ["ALLOW", true],
    [" ALLOW.\n", true],
    ["ASK", false],
    ["ALLOW is wrong here, so ASK", false],
    ["", false],
  ])("reads %j as %s", async (text, allowed) => {
    expect(await answer(text)(action, { userRequest: "Send it to bob" })).toBe(allowed);
  });

  it("asks the User when the Model fails", async () => {
    const { adapter, review } = reviewer({ error: "rate limit" });
    expect(await review(action, { userRequest: "Send it to bob" })).toBe(false);
    expect(adapter.state.callCount).toBe(1);
  });

  it("asks the User when the request is unknown, the input is too long, or the turn stopped", async () => {
    expect(await answer("ALLOW")(action, { userRequest: "" })).toBe(false);
    expect(await answer("ALLOW")({ ...action, input: "x".repeat(20_001) }, { userRequest: "Go" })).toBe(false);
    expect(await answer("ALLOW")(action, { userRequest: "Go", signal: AbortSignal.abort() })).toBe(false);
  });
});
