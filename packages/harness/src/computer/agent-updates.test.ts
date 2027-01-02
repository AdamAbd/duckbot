import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import { claimAgent } from "./agent-place";
import { InstaboxClient } from "./instabox";
import { CloudUpdate, updateInstalled, checkRelease, cloudAgents } from "./agent-updates";

it("blocks only this Computer and agent, waits for the Run and ignores a replay after failure", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(
    "CREATE TABLE computers(id TEXT,user_id TEXT,disabled_agents TEXT); INSERT INTO computers VALUES('cmp_1','u','{}')",
  );
  const db = {
    prepare: (query: string) => ({
      bind: (...values: SQLInputValue[]) => ({
        run: async () => ({ meta: sql.prepare(query).run(...values) }),
        first: async () => sql.prepare(query).get(...values),
      }),
    }),
  } as unknown as D1Database;
  let active = true;
  const exec = vi.fn(async () => null);
  const update = new CloudUpdate(db, "u", "cmp_1", "codex");
  expect(await update.queue(0)).toBe(true);
  expect(await claimAgent(db, "u", "cmp_1", "codex")).toBe(false);
  expect(await claimAgent(db, "u", "cmp_1", "claude-code")).toBe(true);
  await update.resume(async () => active, exec);
  expect(exec).not.toHaveBeenCalled();
  active = false;
  await Promise.all([update.resume(async () => active, exec), update.resume(async () => active, exec)]);
  expect(exec).toHaveBeenCalledOnce();
  expect(await claimAgent(db, "u", "cmp_1", "codex")).toBe(true);
  expect(await update.queue(0)).toBe(false);
  expect(await update.queue(1)).toBe(true);
  expect(await new CloudUpdate(db, "other", "cmp_1", "codex").queue(2)).toBe(false);
});

it("uses only fixed cloud commands and needs a newer version from the installed binary", async () => {
  const calls: string[] = [];
  const responses = [
    "codex-cli 0.9.0",
    "private",
    "codex-cli 0.10.0",
    "codex-cli 0.10.0",
    "private",
    "codex-cli 0.10.0",
  ];
  const client = new InstaboxClient({
    apiKey: "fake",
    fetch: async (_, init) => {
      if (typeof init?.body !== "string") throw new Error("Expected an Instabox JSON request");
      calls.push(JSON.parse(init.body).cmd);
      return Response.json({
        exitCode: 0,
        stdout: responses.shift(),
        stderr: "private",
        timedOut: false,
        truncated: false,
      });
    },
  });
  expect(await updateInstalled(client, "box", "codex")).toBe("0.10.0");
  expect(await updateInstalled(client, "box", "codex")).toBeNull();
  expect(await updateInstalled(client, "box", "agy")).toBeNull();
  expect(calls).toEqual(Array(2).fill(["codex --version", "codex update >/dev/null 2>&1", "codex --version"]).flat());
});

it("checks public release tags without forwarding the installed version", async () => {
  const item = {
    agent: "codex" as const,
    login: "unknown" as const,
    installed: true,
    authMethods: [],
    version: "codex-cli0.9.0",
  };
  const calls: string[] = [];
  await checkRelease(item, async (url) => {
    if (typeof url !== "string") throw new Error("Expected a release URL");
    calls.push(url);
    return Response.json({ tag_name: "rust-v0.10.0" });
  });
  expect(calls).toEqual(["https://api.github.com/repos/openai/codex/releases/latest"]);
  expect(item).toMatchObject({ version: "0.9.0", latestVersion: "0.10.0" });
});

it("uses the verified version only until a later Computer check", () => {
  const agents = [
    {
      agent: "codex" as const,
      login: "unknown" as const,
      installed: true,
      authMethods: [],
      version: "1.0.0",
      latestVersion: "1.1.0",
    },
  ];
  const state = JSON.stringify({ update_codex: { revision: 1, state: "done", version: "1.1.0", finished: 2000 } });
  expect(cloudAgents(agents, state, 1000)[0]?.version).toBe("1.1.0");
  expect(cloudAgents(agents, state, 3000)[0]?.version).toBe("1.0.0");
});
