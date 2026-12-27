import { describe, expect, it } from "vite-plus/test";
import { credentialStoreMessage } from "./recovery";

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
