import { expect, it } from "vite-plus/test";
import { BridgeCommandPayloads } from "./bridge";

it("allows only a known Coding Agent ID in an update", () => {
  const schema = BridgeCommandPayloads["agents.update"];
  expect(schema.parse({ agent: "codex" })).toEqual({ agent: "codex" });
  for (const payload of [
    { agent: "other" },
    ...["command", "url", "version", "path"].map((key) => ({ agent: "agy", [key]: "x" })),
  ]) {
    expect(schema.safeParse(payload).success).toBe(false);
  }
});
