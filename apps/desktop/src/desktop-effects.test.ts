import { describe, expect, it } from "vite-plus/test";
import { pauseAllMessage } from "./desktop-effects";

describe("pauseAllMessage", () => {
  it("reports local and server results with fixed copy", () => {
    expect(pauseAllMessage({ status: "paused", stoppedRuns: [], server: "ok" })).toBe(
      "All Runs paused. No Runs on this Desktop.",
    );
    expect(pauseAllMessage({ status: "paused", stoppedRuns: ["run_1"], server: "ok" })).toBe(
      "All Runs paused. 1 Run stopped.",
    );
    expect(pauseAllMessage({ status: "paused", stoppedRuns: ["a", "b"], server: "signed_out" })).toBe(
      "2 Runs stopped. Sign in to pause cloud Runs.",
    );
    expect(pauseAllMessage({ status: "paused", stoppedRuns: [], server: "unreachable" })).toBe(
      "No Runs on this Desktop. Could not reach Duck Bot to pause cloud Runs.",
    );
    expect(pauseAllMessage(undefined)).toBe("All Runs paused.");
  });
});
