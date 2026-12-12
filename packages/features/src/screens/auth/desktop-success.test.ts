import { describe, expect, it } from "vite-plus/test";
import { desktopCallback } from "./desktop-success";

describe("Desktop sign-in return", () => {
  const code = "a".repeat(43);
  it("opens only Duck Bot and drops unrelated parameters", () => {
    expect(desktopCallback(`#state=abcdefgh&code=${code}&redirect=https://example.test`)).toBe(
      `duckbot://auth/callback?code=${code}&state=abcdefgh`,
    );
  });
  it("rejects missing, truncated, and invalid callback fields", () => {
    for (const fragment of ["", "#code=short&state=abcdefgh", `#code=${code}`, `#code=${code}&state=bad%20state`]) {
      expect(desktopCallback(fragment)).toBeNull();
    }
  });
});
