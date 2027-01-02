import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installations } from "./installation.cjs";
import { beforeEach, afterEach, expect, it } from "vite-plus/test";
import { PassThrough } from "node:stream";
import { startCheck } from "./terminal.cjs";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "duckbot-check-"));
});
afterEach(() => rmSync(home, { recursive: true }));

const token = "synthetic-authorization";
const account = { id: "a".repeat(32), name: "Alex" };

function fake(answers: (string | null)[], overrides: Record<string, unknown> = {}) {
  const paths: string[] = [];
  const unsafe: string[] = [];

  const responses: Record<string, unknown> = {
    "/user/tokens/verify": { status: "active", expires_on: new Date(Date.now() + 60000).toISOString() },
    "/accounts?page=1&per_page=50": [account],
    "/workers/subdomain": { subdomain: "example" },
    "/workers/scripts": [],
    "/d1/database": [],
    "/storage/kv/namespaces": [],
    "/r2/buckets": { buckets: [] },
    "/vectorize/v2/indexes": [],
    "/workers/durable_objects/namespaces": [],
    ...overrides,
  };
  async function run() {
    let output = "";
    let raw = false;
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode(enabled: boolean) {
        raw = enabled;
      },
    });
    const result = await startCheck("signature is good", {
      input,
      ci: false,
      home,
      output: {
        isTTY: true,
        write(line: string) {
          output += line;
          if (!line.endsWith(": ") && !line.endsWith("(y/N) ")) return;
          const answer = answers.shift();
          if (!raw) unsafe.push("terminal echo");
          queueMicrotask(() => {
            if (answer == null) input.end();
            else input.write(answer + "\r");
          });
        },
      },
      request: async (url: string, init: RequestInit) => {
        if (
          init.method !== "GET" ||
          init.body ||
          init.redirect !== "error" ||
          !url.startsWith("https://api.cloudflare.com/client/v4/") ||
          new Headers(init.headers).get("authorization") !== "Bearer " + token
        )
          unsafe.push("unsafe request");
        const path = url.slice("https://api.cloudflare.com/client/v4".length);
        paths.push(path);
        const value = responses[path.replace(/^\/accounts\/[a-f0-9]{32}/, "")];
        if (value === undefined) throw new Error(token);
        if (value instanceof Response) return value;
        if (typeof value === "number")
          return Response.json({ success: false, errors: [{ message: token }] }, { status: value });
        return Response.json({ success: true, result: value });
      },
    });
    output += "error" in result ? result.error : result.output;
    expect(raw).toBe(false);
    expect(unsafe).toEqual([]);
    expect(output).not.toContain(token);
    return output;
  }
  return { run, paths };
}

it("shows the complete read-only plan before the default No on three checks", async () => {
  const api = fake([token, "n", token, "", token, null]);
  for (let i = 1; i <= 3; i++) {
    const output = await api.run();
    const [plan, answer] = output.split("? Install to this account? (y/N)");
    expect(answer).toContain("Nothing was changed.");
    expect(api.paths).toHaveLength(i * 9);
    for (const text of [
      "Alex",
      "-web.example.workers.dev",
      "Workers",
      "D1",
      "KV",
      "-web-r2",
      "-memory",
      "BotAgent",
      "UserHub",
      "DesktopRelay",
      "GroupDO",
      "ChannelDO",
      "limits",
      "Model",
      "Composio",
      "Instabox",
      "Infisical",
      "https://dash.cloudflare.com/billing",
      "unverified",
    ])
      expect(plan).toContain(text);
  }
});

it("names every missing read permission, including Vectorize, before recovery", async () => {
  const output = await fake([token], {
    "/workers/scripts": 403,
    "/d1/database": 403,
    "/storage/kv/namespaces": 403,
    "/r2/buckets": 403,
    "/vectorize/v2/indexes": 403,
    "/workers/durable_objects/namespaces": 403,
  }).run();
  for (const service of [
    "Workers Scripts",
    "D1",
    "Workers KV Storage",
    "Workers R2 Storage",
    "Vectorize",
    "Workers Scripts (Durable Objects)",
  ])
    expect(output).toContain("Missing permission: " + service + " Read");
  expect(output).toMatch(/Nothing was changed.*Add .*npx duckbot deploy/s);
  expect(output).not.toContain("Install to this account");
});

it.each(["\x03", "\x04"])("cancels at the question on %j", async (key) => {
  const api = fake([token, key]);
  expect(await api.run()).toContain("Nothing was changed.");
  expect(api.paths).toHaveLength(9);
});

it("stops after an expired authorization without printing it", async () => {
  const api = fake([token], { "/user/tokens/verify": { status: "expired" } });
  expect(await api.run()).toContain("expired");
  expect(api.paths).toEqual(["/user/tokens/verify"]);
});

it.each([
  ["/vectorize/v2/indexes", 403, "Missing permission: Vectorize Read"],
  ["/accounts?page=1&per_page=50", 403, "Account Settings Read"],
  ["/workers/subdomain", 403, "Workers Scripts Read (workers.dev)"],
  ["/d1/database", 401, "expired"],
  ["/user/tokens/verify", 400, "expired or invalid"],
  ["/d1/database", 400, "Check your connection"],
  ["/workers/scripts", 429, "limit reached"],
  [
    "/workers/durable_objects/namespaces",
    Array.from({ length: 496 }, (_, i) => ({ script: "other-" + i, class: "Other", id: String(i) })),
    "Default limit reached",
  ],
  ["/user/tokens/verify", { status: "active" }, "within 24 hours"],
  ["/user/tokens/verify", { status: "active", expires_on: "2050-01-01T00:00:00Z" }, "within 24 hours"],
  ["/workers/subdomain", { subdomain: "invalid\nname" }, "workers.dev"],
  ["/workers/scripts", 302, "Check your connection"],
  ["/accounts?page=1&per_page=50", [{ ...account, id: "../wrong" }], "Check your connection"],
] as const)("stops safely for %s (case %#)", async (path, value, message) => {
  const output = await fake([token], { [path]: value }).run();
  expect(output).toContain(message);
  expect(output).toContain("Nothing was changed.");
  expect(output).not.toContain("Install to this account");
});

it("uses only the chosen account and strips terminal commands and reflected credentials", async () => {
  const second = { id: "b".repeat(32), name: "Team\x1b\n\r\u202e" + token };
  const api = fake([token, "2", "y"], { "/accounts?page=1&per_page=50": [account, second] });
  const output = await api.run();
  expect(output).toContain("Choose an account");
  expect(output).toContain("Account     Team[hidden]");
  expect(output).not.toContain("\x1b");
  expect(output).not.toContain("\u202e");
  expect(api.paths.slice(2).every((path) => path.startsWith("/accounts/" + second.id + "/"))).toBe(true);
  expect(output).toContain("Installation is not available yet.");
  expect(output).toContain("Nothing was changed.");
});

it("does not select an account after an invalid choice", async () => {
  const api = fake([token, "3"], { "/accounts?page=1&per_page=50": [account, { ...account, id: "b".repeat(32) }] });
  expect(await api.run()).toContain("Choose a listed account");
  expect(api.paths).toHaveLength(2);
});

it("offers accounts from later pages before it checks a resource", async () => {
  const second = { ...account, id: "b".repeat(32), name: "Second" };
  const api = fake([token, "2", ""], {
    "/accounts?page=1&per_page=50": Response.json({
      success: true,
      result: [account],
      result_info: { total_pages: 2 },
    }),
    "/accounts?page=2&per_page=50": [second],
  });
  expect(await api.run()).toContain("Account     Second");
  expect(api.paths[3]).toBe("/accounts/" + second.id + "/workers/subdomain");
});

it("does not show a transport error that contains the token", async () => {
  const output = await fake([token], { "/r2/buckets": undefined }).run();
  expect(output).toContain("Check your connection");
  expect(output).not.toContain("Install to this account");
});

it("stops before a request on a cancelled token prompt", async () => {
  const api = fake([token + "\x03"]);
  expect(await api.run()).toContain("Nothing was changed.");
  expect(api.paths).toEqual([]);
});

const installationId = "duckbot-123456abcdef";
const input = { installationId, accountId: account.id, releaseDigest: "b".repeat(64) };
it("refuses the wrong account before reading resources and names both accounts", async () => {
  installations(home).create(input);
  const second = { id: "c".repeat(32), name: "Else\x1b\n\u202e" + token };
  const api = fake([token], { "/accounts?page=1&per_page=50": [second] });
  const output = await api.run();
  expect(output).toContain(account.id);
  expect(output).toContain(second.id);
  expect(output).not.toContain("\x1b");
  expect(output).not.toContain("\u202e");
  expect(output).not.toContain("Install to");
  expect(api.paths).toHaveLength(2);
});
it("selects a saved installation and reuses its name on each check", async () => {
  installations(home).create(input);
  installations(home).create({ ...input, installationId: "duckbot-ffffffffffff" });
  const api = fake([token, "1", "", token, "1", ""]);
  for (let i = 0; i < 2; i++)
    expect(await api.run()).toContain("https://" + installationId + "-web.example.workers.dev");
});
it("refuses damaged records before the token prompt", async () => {
  installations(home).create(input);
  writeFileSync(join(home, ".duckbot-installations", installationId + ".json"), "{" + token);
  const api = fake([token]);
  expect(await api.run()).toContain("Restore");
  expect(api.paths).toEqual([]);
});

it.each([
  ["/workers/scripts", { id: installationId + "-web", tag: account.id }, "-web"],
  ["/d1/database", { name: installationId, uuid: "other" }, installationId],
  ["/storage/kv/namespaces", { title: installationId + "-web-kv", id: account.id }, "-web-kv"],
  ["/r2/buckets", { buckets: [{ name: installationId + "-web-r2" }] }, "-web-r2"],
  ["/vectorize/v2/indexes", { name: installationId + "-memory" }, "-memory"],
  [
    "/workers/durable_objects/namespaces",
    { script: installationId + "-web", class: "BotAgent", id: account.id },
    "BotAgent",
  ],
] as const)("names unrecorded resources in %s and stops", async (path, item, suffix) => {
  installations(home).create(input);
  const output = await fake([token], { [path]: path === "/r2/buckets" ? item : [item] }).run();
  expect(output).toContain("Cannot verify");
  expect(output).toContain(suffix);
  expect(output).not.toContain("Install to");
});

it("requires the saved ID even when the name matches", async () => {
  const store = installations(home);
  const uuid = "12345678-1234-1234-1234-123456789abc";
  store.complete(store.create(input), "database", uuid);
  for (const rows of [[], [{ name: installationId, uuid: "other" }], [{ name: installationId, uuid }]]) {
    const output = await fake([token, ""], { "/d1/database": rows }).run();
    if (rows[0]?.uuid === uuid) expect(output).toContain("Install to");
    else expect(output).toContain("Cannot verify " + installationId);
  }
});

it("requires recovery for a lost record on a later page", async () => {
  const output = await fake([token], {
    "/d1/database": Response.json({
      success: true,
      result: [{ name: "other" }],
      result_info: { page: 1, total_pages: 2 },
    }),
    "/d1/database?page=2": [{ name: "duckbot" }],
  }).run();
  expect(output).toMatch(/Found duckbot.*Restore/s);
  expect(output).not.toContain(".workers.dev");
  expect(output).not.toContain("Install to");
});

it("reads each page of a list that gives a total but no number of pages", async () => {
  const page = (number: number, name: string) =>
    Response.json({
      success: true,
      result: [{ name }],
      result_info: { page: number, per_page: 1, count: 1, total_count: 2 },
    });
  const first = { "/d1/database": page(1, "other") };
  const clear = await fake([token, ""], { ...first, "/d1/database?page=2": page(2, "another") }).run();
  expect(clear).toContain("D1 Read: 2 visible");
  expect(clear).toContain("Install to");
  const lost = { "/d1/database": page(1, "other"), "/d1/database?page=2": page(2, "duckbot-old") };
  expect(await fake([token], lost).run()).toContain("Found duckbot-old without a record");
});

it("stops for incomplete bucket lists", async () => {
  const output = await fake([token], {
    "/r2/buckets": Response.json({ success: true, result: { buckets: [] }, result_info: { cursor: "more" } }),
  }).run();
  expect(output).toContain("incomplete");
  expect(output).not.toContain("Install to");
});

it("does not offer an installation with an incomplete account list", async () => {
  const output = await fake([token], {
    "/accounts?page=1&per_page=50": Response.json({
      success: true,
      result: [account],
      result_info: { cursor: "next" },
    }),
  }).run();
  expect(output).toContain("incomplete");
  expect(output).not.toContain("Install to");
});

it("does not echo a credential or terminal control in a lost resource name", async () => {
  const output = await fake([token], { "/workers/scripts": [{ id: "duckbot-\x1b" + token + "-web" }] }).run();
  expect(output).toContain("duckbot-[hidden]-web");
  expect(output).not.toContain("\x1b");
  expect(output).not.toContain("Install to");
});

it("refuses truncated results and repeated pages", async () => {
  for (const info of [{ total_count: 3 }, { total_pages: 2, page: 1 }]) {
    const page = () => Response.json({ success: true, result: [{ name: "other" }], result_info: info });
    const output = await fake([token], { "/d1/database": page(), "/d1/database?page=2": page() }).run();
    expect(output).toContain("incomplete");
    expect(output).not.toContain("Install to");
  }
});

it("names the conflicting resource even when the account is full", async () => {
  installations(home).create(input);
  const workers = Array.from({ length: 499 }, (_, i) => ({ id: "other-" + i }));
  workers.push({ id: installationId + "-web" });
  const output = await fake([token], { "/workers/scripts": workers }).run();
  expect(output).toContain("Cannot verify " + installationId + "-web");
  expect(output).not.toContain("Install to");
});

it("refuses a repeated page even if the provider omits its page number", async () => {
  const response = () =>
    Response.json({ success: true, result: [{ name: "unrelated" }], result_info: { total_pages: 2 } });
  const output = await fake([token], { "/d1/database": response(), "/d1/database?page=2": response() }).run();
  expect(output).toContain("incomplete");
  expect(output).not.toContain("Install to");
});
