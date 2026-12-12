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
