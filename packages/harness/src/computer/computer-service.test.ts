import { describe, expect, it } from "vite-plus/test";
import { ComputerService } from "./computer-service";

function fixture(responses: Response[], exists = true) {
  const row = {
    id: "cmp_1",
    external_id: "m_1",
    name: "test",
    status: "running",
    auto_pause_minutes: 30,
    created_at: 1,
  };
  const calls: string[] = [];
  const service = new ComputerService({
    userId: "user_1",
    baseUrl: "https://instabox.test",
    apiKey: async () => "fake",
    db: {
      prepare: () => ({
        bind: (value: string) => ({
          first: async () => (exists ? { ...row } : null),
          run: async () => {
            row.status = value;
          },
        }),
      }),
    } as unknown as D1Database,
    kv: { get: async () => null } as unknown as KVNamespace,
    fetch: async (input) => {
      calls.push(new URL(input instanceof Request ? input.url : input).pathname);
      const res = responses.shift();
      if (!res) throw new Error("Network unavailable");
      return res;
    },
  });
  return { service, row, calls };
}

const machine = (state: string) => Response.json({ state, id: "m_1" });
const operation = (state: string) => Response.json({ state, id: "op_1", machineId: "m_1" });

describe("Computer lifecycle", () => {
  it("reports all unreleased capabilities as unavailable on a running Computer", async () => {
    const { service } = fixture([machine("running")]);
    await expect(service.view()).resolves.toMatchObject({
      status: "running",
      capabilities: { screenView: false, screenInput: false, terminal: false, runOutput: false },
    });
  });

  it.each(["creating", "starting", "resuming", "suspending", "error"])("blocks detection while %s", async (state) => {
    const { service, calls } = fixture([machine(state)]);
    await expect(service.detect()).rejects.toThrow();
    expect(calls).toEqual(["/v1/machines/m_1"]);
  });

  it("does not wake a machine for a check without `wake`, also when D1 has an old state", async () => {
    const { service, row, calls } = fixture([machine("suspended")]);
    row.status = "running";
    await expect(service.detect(false)).resolves.toMatchObject({ status: "paused" });
    expect(calls).toEqual(["/v1/machines/m_1"]);
  });

  it("checks the machine after resume even when the operation succeeds", async () => {
    const { service, row, calls } = fixture([machine("suspended"), operation("succeeded"), machine("starting")]);
    await expect(service.ensureRunning()).resolves.toBeNull();
    expect(row.status).toBe("creating");
    expect(calls).toEqual(["/v1/machines/m_1", "/v1/machines/m_1/resume", "/v1/machines/m_1"]);
  });

  it("starts a stopped machine and waits across phase changes", async () => {
    const { service, calls } = fixture([
      machine("stopped"),
      operation("queued"),
      operation("running"),
      operation("succeeded"),
      machine("running"),
    ]);
    await expect(service.ensureRunning()).resolves.toMatchObject({ machineId: "m_1" });
    expect(calls).toEqual([
      "/v1/machines/m_1",
      "/v1/machines/m_1/start",
      "/v1/operations/op_1",
      "/v1/operations/op_1",
      "/v1/machines/m_1",
    ]);
  });

  it("does not execute after a failed or stalled resume", async () => {
    for (const outcome of ["failed", "running"]) {
      const { service, calls } = fixture([
        machine("suspended"),
        operation("queued"),
        operation(outcome),
        operation(outcome),
        operation(outcome),
      ]);
      await expect(service.detect()).rejects.toMatchObject({ status: 409 });
      expect(calls).not.toContain("/v1/machines/m_1/exec");
    }
  });

  it("rejects a failed pause", async () => {
    const { service } = fixture([machine("running"), operation("queued"), operation("failed")]);
    await expect(service.pause()).rejects.toMatchObject({ status: 409 });
  });

  it("shows a refresh failure without disabling later Runs", async () => {
    const { service, row } = fixture([]);
    await expect(service.view()).resolves.toMatchObject({ status: "error", problem: "unreachable" });
    expect(row.status).toBe("running");
  });

  it("checks the same machine again after a failure, and creates none", async () => {
    const { service, calls } = fixture([
      Response.json({}, { status: 503 }),
      Response.json({}, { status: 401 }),
      machine("running"),
    ]);
    await expect(service.view()).resolves.toMatchObject({ status: "error", problem: "unreachable" });
    await expect(service.view()).resolves.toMatchObject({ status: "error", problem: "key_rejected" });
    const again = await service.view();
    expect(again).toMatchObject({ status: "running", computer: { id: "cmp_1" } });
    expect(again.problem).toBeUndefined();
    expect(calls).toEqual(["/v1/machines/m_1", "/v1/machines/m_1", "/v1/machines/m_1"]);
  });

  it.each([401, 403, 429])("preserves HTTP %i without a template retry", async (status) => {
    const { service, calls } = fixture([Response.json({ error: { code: "denied" } }, { status })], false);
    await expect(service.create()).rejects.toMatchObject({ status });
    expect(calls).toEqual(["/v1/machines"]);
  });

  it("tries a second template only when the plan excludes the first", async () => {
    const { service, calls } = fixture(
      [Response.json({ error: { code: "template_not_allowed" } }, { status: 403 }), Response.json({}, { status: 429 })],
      false,
    );
    await expect(service.create()).rejects.toMatchObject({ status: 429 });
    expect(calls).toEqual(["/v1/machines", "/v1/machines"]);
  });
});
