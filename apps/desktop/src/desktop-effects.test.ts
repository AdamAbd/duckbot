import { describe, expect, it } from "vite-plus/test";
import { pauseAllMessage } from "./desktop-effects";
import { credentialStoreMessage } from "./recovery";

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

describe("credentialStoreMessage", () => {
  it("uses Keychain copy on macOS, Secret Service copy on Linux, and generic copy elsewhere", () => {
    expect(credentialStoreMessage("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")[0]).toBe("Allow Keychain access");
    expect(credentialStoreMessage("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15")[0]).toBe(
      "Allow Secret Service access",
    );
    expect(credentialStoreMessage("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")[0]).toBe(
      "Allow credential store access",
    );
  });
});
