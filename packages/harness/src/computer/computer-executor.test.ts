import { rmSync } from "node:fs";
import { createFakeInstabox } from "../testing/m3/fake-instabox";
import { expect, it, vi } from "vite-plus/test";
import { ComputerExecutor } from "./computer-executor";
import { InstaboxClient } from "./instabox";

it.each([1, 3])("handles %i Computer polling failures without leaving a Run active", async (failures) => {
  const done = vi.fn(async () => {});
  let calls = 0;
  let loop: Promise<void> | undefined;
  const client = new InstaboxClient({
    apiKey: "fake",
    fetch: async () => {
      calls++;
      if (calls > 1 && calls <= failures + 1) throw new Error("Network unavailable");
      return Response.json({ exitCode: 0, stdout: calls === 1 ? "/work" : "X:0\n", timedOut: false, truncated: false });
    },
  });
  const executor = new ComputerExecutor({
    client,
    machineId: "m_1",
    botId: "bot_1",
    sink: { done, output: async () => {}, permission: async () => {} },
    sleep: async () => {},
    keepAlive: (fn) => {
      loop = fn();
    },
  });
  await executor.start({
    runId: "run_1",
    kind: "terminal",
    agent: null,
    prompt: "echo ready",
    mode: "interactive",
    projectDir: null,
    branch: null,
    budgetSeconds: 30,
    auth: "api_key",
    secretEnv: {},
    env: {},
  });
  await loop;
  expect(done).toHaveBeenCalledExactlyOnceWith(
    "run_1",
    expect.objectContaining({ status: failures === 1 ? "succeeded" : "failed" }),
  );
  expect(calls).toBe(failures + 2);
});

it.each([
  ["cat <<'PY'\nready\nPY", "succeeded"],
  ["exit 7", "failed"],
])("collects terminal status after %s", async (prompt, status) => {
  const fake = createFakeInstabox();
  const client = new InstaboxClient({ apiKey: "fake", fetch: fake.fetch });
  const { machineId } = await client.createMachine({ name: "test" });
  const done = vi.fn(async () => {});
  let loop: Promise<void> | undefined;
  const executor = new ComputerExecutor({
    client,
    machineId,
    botId: "bot_1",
    pollMs: 10,
    sink: { done, output: async () => {}, permission: async () => {} },
    keepAlive: (fn) => {
      loop = fn();
    },
  });
  try {
    await executor.start({
      runId: "terminal_test",
      kind: "terminal",
      agent: null,
      prompt,
      mode: "interactive",
      projectDir: null,
      branch: null,
      budgetSeconds: 30,
      auth: "api_key",
      secretEnv: {},
      env: {},
    });
    await loop;
    expect(done).toHaveBeenCalledExactlyOnceWith("terminal_test", expect.objectContaining({ status }));
  } finally {
    rmSync(fake.state.machines.get(machineId)!.home, { recursive: true, force: true });
  }
});
