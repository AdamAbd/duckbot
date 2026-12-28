import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

/** The real statements and D1 migrations on `node:sqlite`. The web E2E tests use the same code through Better Auth. */
const h = vi.hoisted(() => ({ env: { DB: null as unknown } }));
vi.mock("./env", () => ({ env: h.env }));

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");
const d1 = new DatabaseSync(":memory:");
for (const file of readdirSync(D1_MIGRATIONS).sort()) {
  if (file.endsWith(".sql")) d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
}
const statement = (query: string, values: unknown[] = []) => ({
  bind: (...next: unknown[]) => statement(query, next),
  run: async () => d1.prepare(query).run(...(values as string[])),
  all: async () => ({ results: d1.prepare(query).all(...(values as string[])) }),
  raw: async () => {
    const prepared = d1.prepare(query);
    prepared.setReturnArrays(true);
    return prepared.all(...(values as string[]));
  },
});
h.env.DB = {
  prepare: (query: string) => statement(query),
  batch: (list: Array<ReturnType<typeof statement>>) => Promise.all(list.map((s) => s.all())),
};

const { consentedClient, dropTokensOfRemovedAgent, removeAgentAccess } = await import("./agent-access");
const { removeSignInMethod } = await import("./sign-in-methods");

/** The User approved the agent at this second. */
const APPROVED = 1_798_000_000;
const count = (table: string, where = "1") =>
  (d1.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;

beforeEach(() => {
  for (const table of ["user", "oauth_client", "verification"]) d1.exec(`DELETE FROM ${table}`);
  for (const n of [1, 2])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1)`);
});

describe("removeSignInMethod", () => {
  const method = (id: string, provider: string, { user = "user_1", password = null as string | null } = {}) => {
    d1.prepare(
      "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)",
    ).run(id, id, provider, user, password);
    return { id, userId: user };
  };

  it("removes one of two methods, and keeps the last one", async () => {
    const google = method("a_google", "google");
    const password = method("a_password", "credential", { password: "hash" });
    expect(await removeSignInMethod(google, ["google"])).toBe(true);
    expect(await removeSignInMethod(password, ["google"])).toBe(false);
    expect(count("account")).toBe(1);
  });

  it("keeps one method when two requests remove both at the same time", async () => {
    const both = [method("a_google", "google"), method("a_password", "credential", { password: "hash" })];
    const results = await Promise.all(both.map((m) => removeSignInMethod(m, ["google"])));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(count("account")).toBe(1);
  });

  it("does not count a method that cannot sign in, or a method of another User", async () => {
    const google = method("a_google", "google");
    method("a_github", "github");
    method("a_empty", "credential");
    method("a_theirs", "credential", { user: "user_2", password: "hash" });
    // GitHub is not configured on this server.
    expect(await removeSignInMethod(google, ["google"])).toBe(false);
    expect(await removeSignInMethod(google, ["google", "github"])).toBe(true);
  });

  it("accepts a second request for a method that is gone", async () => {
    const google = method("a_google", "google");
    method("a_password", "credential", { password: "hash" });
    expect(await Promise.all([google, google].map((m) => removeSignInMethod(m, ["google"])))).toEqual([true, true]);
  });
});

describe("access of a Coding Agent", () => {
  const consent = (user: string, client: string, at = APPROVED) =>
    d1
      .prepare("INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at) VALUES (?, ?, ?, '[]', ?)")
      .run(`${user}-${client}`, client, user, at * 1000);
  const code = (id: string, user: string, client: string) =>
    d1
      .prepare(
        "INSERT INTO verification (id, identifier, value, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)",
      )
      .run(
        id,
        id,
        JSON.stringify({ type: "authorization_code", query: { client_id: client }, userId: user }),
        Date.now() + 600_000,
      );
  const refresh = (user: string, client: string) =>
    d1
      .prepare("INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes) VALUES (?, ?, ?, ?, '[]')")
      .run(`r-${user}-${client}`, `r-${user}-${client}`, client, user);
  const access = (user: string, client: string) =>
    d1
      .prepare("INSERT INTO oauth_access_token (id, token, client_id, user_id, scopes) VALUES (?, ?, ?, ?, '[]')")
      .run(`t-${user}-${client}`, `t-${user}-${client}`, client, user);
  const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

  beforeEach(() => {
    for (const client of ["agent", "other"]) {
      d1.prepare(
        "INSERT INTO oauth_client (id, client_id, name, redirect_uris) VALUES (?, ?, 'Release helper', '[]')",
      ).run(client, client);
      for (const user of ["user_1", "user_2"]) {
        consent(user, client);
        code(`c-${user}-${client}`, user, client);
        refresh(user, client);
        access(user, client);
      }
    }
    // Better Auth has other values in this table too.
    d1.exec(`INSERT INTO verification (id, identifier, value, expires_at, created_at, updated_at)
      VALUES ('plain', 'plain', 'not json', ${Date.now() + 600_000}, 1, 1)`);
  });

  it("removes the consent, the tokens and the unused codes of one agent of one User", async () => {
    expect(await removeAgentAccess("user_1", "agent")).toBe(true);
    expect(await consentedClient("user_1", "agent", APPROVED)).toBeNull();
    for (const table of ["oauth_consent", "oauth_refresh_token", "oauth_access_token"]) {
      expect(count(table, "user_id = 'user_1' AND client_id = 'agent'")).toBe(0);
      expect(count(table)).toBe(3);
    }
    expect(count("verification", "id = 'c-user_1-agent'")).toBe(0);
    expect(count("verification")).toBe(4);
  });

  it("does not find an agent without a consent", async () => {
    expect(await removeAgentAccess("user_1", "agent")).toBe(true);
    expect(await removeAgentAccess("user_1", "agent")).toBe(false);
    expect(await removeAgentAccess("user_3", "other")).toBe(false);
  });

  it("refuses an access token from before the User approved the agent again", async () => {
    await removeAgentAccess("user_1", "agent");
    consent("user_1", "agent", APPROVED + 60);
    expect(await consentedClient("user_1", "agent", APPROVED)).toBeNull();
    expect(await consentedClient("user_1", "agent", APPROVED + 60)).toEqual({ name: "Release helper" });
  });

  it("drops the tokens that Better Auth makes for an agent without a consent", async () => {
    const token = jwt({ sub: "user_1", azp: "agent", iat: APPROVED });
    expect(await dropTokensOfRemovedAgent(token)).toBe(false);
    expect(count("oauth_refresh_token")).toBe(4);
    await removeAgentAccess("user_1", "agent");
    // The exchange of a code wrote this token after the removal.
    refresh("user_1", "agent");
    expect(await dropTokensOfRemovedAgent(token)).toBe(true);
    expect(count("oauth_refresh_token", "user_id = 'user_1' AND client_id = 'agent'")).toBe(0);
    expect(count("oauth_refresh_token")).toBe(3);
  });
});
