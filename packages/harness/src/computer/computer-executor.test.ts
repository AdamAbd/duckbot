import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { createFakeInstabox } from "../testing/m3/fake-instabox";
import { expect, it, vi } from "vite-plus/test";
import { ComputerExecutor, computerFolder, safeComputerDir } from "./computer-executor";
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

it("refuses a symlink before creating a folder outside the Bot directory", async () => {
  const fake = createFakeInstabox();
  const client = new InstaboxClient({ apiKey: "fake", fetch: fake.fetch });
  const { machineId } = await client.createMachine({ name: "test" });
  const home = fake.state.machines.get(machineId)!.home;
  try {
    mkdirSync(home + "/duckbot/bot_1", { recursive: true });
    symlinkSync(home, home + "/duckbot/bot_1/out");
    const executor = new ComputerExecutor({
      client,
      machineId,
      botId: "bot_1",
      folder: "out/new",
      sink: { done: async () => {}, output: async () => {}, permission: async () => {} },
    });
    await expect(
      executor.start({
        runId: "symlink",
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
      }),
    ).rejects.toMatchObject({ code: "folder_not_allowed" });
    expect(existsSync(home + "/new")).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

it("discards the final output of an unlinked Computer before the Bot receives the removal", async () => {
  const done = vi.fn(async () => {});
  const output = vi.fn(async () => {});
  let loop: Promise<void> | undefined;
  const client = new InstaboxClient({
    apiKey: "fake",
    fetch: async () =>
      Response.json({ exitCode: 0, stdout: "X:0\n" + btoa("late\n"), timedOut: false, truncated: false }),
  });
  const executor = new ComputerExecutor({
    client,
    machineId: "m_1",
    botId: "bot_1",
    linked: async () => false,
    sink: { done, output, permission: async () => {} },
    keepAlive: (fn) => {
      loop = fn();
    },
  });
  await executor.start({
    runId: "run_removed",
    kind: "terminal",
    agent: null,
    prompt: "echo late",
    mode: "interactive",
    projectDir: null,
    branch: null,
    budgetSeconds: 30,
    auth: "api_key",
    secretEnv: {},
    env: {},
  });
  await loop;
  expect(output).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledExactlyOnceWith("run_removed", expect.objectContaining({ status: "cancelled" }));
});

it("records the same folder for equivalent Computer project paths", () => {
  expect(computerFolder("bot", "work", "./app/./src")).toBe("~/duckbot/bot/work/app/src");
  expect(safeComputerDir("work/./app")).toBe("work/app");
  expect(() => safeComputerDir("./../app")).toThrow();
});
