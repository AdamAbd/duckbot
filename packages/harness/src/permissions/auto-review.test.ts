import { describe, expect, it } from "vite-plus/test";
import { canAutoReview } from "./auto-review";

describe("canAutoReview (EG-01)", () => {
  it.each(["write", "send", "execute"] as const)("reviews a normal %s call", (actionClass) => {
    expect(canAutoReview({ actionClass, alwaysAsk: false })).toBe(true);
  });

  it.each(["write", "send", "execute"] as const)("leaves an alwaysAsk %s call to the User", (actionClass) => {
    expect(canAutoReview({ actionClass, alwaysAsk: true })).toBe(false);
  });

  it.each(["spend", "destructive"] as const)("never reviews %s", (actionClass) => {
    expect(canAutoReview({ actionClass, alwaysAsk: false })).toBe(false);
  });
});
