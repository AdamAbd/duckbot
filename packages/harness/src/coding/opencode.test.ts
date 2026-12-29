import { expect, it } from "vite-plus/test";
import { DEFAULT_VENDOR_POLICIES } from "@duckbot/domain";
import { vendorGate } from "./vendor-gate";
import { canChatOnDesktop } from "../turn/agent-chat";
import type { DesktopView } from "@duckbot/domain";

it("requires an explicit OpenCode policy and permits only direct chat with a BYOK Key", async () => {
  const policy = DEFAULT_VENDOR_POLICIES.opencode;
  const gate = (raw: unknown) => ({ get: async () => raw }) as unknown as KVNamespace;
  for (const bad of [null, {}, DEFAULT_VENDOR_POLICIES.codex, { ...policy, blocked: true }]) {
    expect((await vendorGate(gate(bad), "opencode", "interactive", "byok-api-key")).ok).toBe(false);
  }
  expect((await vendorGate(gate(policy), "opencode", "interactive", "byok-api-key")).ok).toBe(true);
  for (const kind of ["scheduled", "interactive"] as const)
    for (const auth of ["personal-access-token", "local-login", "byok-api-key"] as const) {
      if (kind === "interactive" && auth === "byok-api-key") continue;
      const permissive = { ...policy, [kind]: { ...policy[kind], [auth]: "allowed" } };
      expect((await vendorGate(gate(permissive), "opencode", kind, auth)).ok).toBe(false);
    }
});
it("uses only a tested OpenCode binary even if another version offers a key", () => {
  const desktop = (version: string) =>
    ({
      presence: "online",
      agents: [{ agent: "opencode", installed: true, version, login: "signed_out", authMethods: ["api_key"] }],
    }) as DesktopView;
  expect(canChatOnDesktop(desktop("2.7.0"), "opencode", null)).toBe(true);
  expect(canChatOnDesktop(desktop("2.7.1"), "opencode", null)).toBe(false);
});
