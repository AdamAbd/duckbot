import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The real routes, queries and D1 migrations on `node:sqlite`. The session and the Durable Objects are fakes. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, BotAgent: "bot", UserHub: "hub" },
  calls: [] as string[],
  user: null as string | null,
  status: "deleted",
}));

vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: async () => (h.user ? { userId: h.user } : null) }));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
  errorFields: () => ({}),
  logEvent: () => {},
}));
vi.mock("@duckbot/harness/rpc", () => ({
  agentStub: async (namespace: string, name: string) => ({
    deleteBot: async (id: string) => {
      h.calls.push(`${namespace} ${name} deleteBot ${id}`);
      return { status: h.status };
    },
    exportBot: async (slug: string) => {
      h.calls.push(`${namespace} ${name} exportBot`);
      return { filename: `${slug}.md`, mimeType: "text/markdown", content: "" };
    },
  }),
}));

const D1_MIGRATIONS = join(import.meta.dirname, "../../../../packages/db/migrations/d1");
const d1 = new DatabaseSync(":memory:");
for (const file of readdirSync(D1_MIGRATIONS).sort()) {
  if (file.endsWith(".sql")) d1.exec(readFileSync(join(D1_MIGRATIONS, file), "utf8"));
}
const statement = (query: string, values: unknown[] = []) => ({
  bind: (...next: unknown[]) => statement(query, next),
  all: async () => ({ results: d1.prepare(query).all(...(values as string[])) }),
  raw: async () => {
    const prepared = d1.prepare(query);
    prepared.setReturnArrays(true);
    return prepared.all(...(values as string[]));
  },
});
h.env.DB = { prepare: (query: string) => statement(query) };

type Handler = (input: { request: Request; params: { bot: string } }) => Promise<Response>;
const handlers = (route: unknown) =>
  (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers;
const remove = handlers((await import("../routes/api/bots.$bot")).Route)["DELETE"]!;
const download = handlers((await import("../routes/api/bots.$bot.export")).Route)["GET"]!;

const send = async (handler: Handler, bot: string, id?: string) => {
  const query = id === undefined ? "" : `?id=${id}`;
  const response = await handler({
    request: new Request(`https://duckbot.test/api/bots/${bot}${query}`),
    params: { bot },
  });
  return [response.status, ((await response.json()) as { status?: string }).status];
};

beforeEach(() => {
  h.calls = [];
  h.user = "user_1";
  h.status = "deleted";
  d1.exec("DELETE FROM user");
  for (const n of [1, 2])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1)`);
  for (const [id, user, slug, role] of [
    ["bot_cos", "user_1", "chief-of-staff", "chief-of-staff"],
    ["bot_boss", "user_1", "boss", "chief-of-staff"],
    ["bot_code", "user_1", "code-bot", "specialist"],
    ["bot_theirs", "user_2", "their-bot", "specialist"],
    ["bot_code2", "user_2", "code-bot", "specialist"],
  ])
    d1.exec(`INSERT INTO bots (id, user_id, slug, name, role, created_at)
      VALUES ('${id}', '${user}', '${slug}', '${slug}', '${role}', 1)`);
});

it("deletes a Bot of the signed-in User, and reports a deletion that is not complete as 202", async () => {
  expect(await send(remove, "code-bot", "bot_code")).toEqual([200, "deleted"]);
  h.status = "deleting";
  expect(await send(remove, "code-bot")).toEqual([202, "deleting"]);
  expect(h.calls).toEqual(["hub user_1 deleteBot bot_code", "hub user_1 deleteBot bot_code"]);
});

it("refuses a request without a session", async () => {
  h.user = null;
  expect((await send(remove, "code-bot"))[0]).toBe(401);
  expect((await send(download, "code-bot"))[0]).toBe(401);
  expect(h.calls).toEqual([]);
});

it("does not find a Bot of another User, by its address or by its ID", async () => {
  for (const bot of ["their-bot", "bot_theirs"]) {
    expect((await send(remove, bot))[0]).toBe(404);
    expect((await send(download, bot))[0]).toBe(404);
  }
  // The address of an own Bot with the ID of the other User's Bot.
  expect((await send(remove, "code-bot", "bot_theirs"))[0]).toBe(404);
  expect((await send(remove, "code-bot", "bot_code2"))[0]).toBe(404);
  expect(h.calls).toEqual([]);
});

it("does not delete a new Bot that has the address of the deleted one", async () => {
  expect((await send(remove, "code-bot", "bot_old"))[0]).toBe(404);
  expect(h.calls).toEqual([]);
});

it("refuses the Chief of Staff, also with another address", async () => {
  for (const bot of ["chief-of-staff", "boss"]) expect((await send(remove, bot))[0]).toBe(409);
  expect(h.calls).toEqual([]);
});

it("downloads only from the Durable Object of the User", async () => {
  expect((await send(download, "code-bot"))[0]).toBe(200);
  expect(h.calls).toEqual(["bot user_1:bot_code exportBot"]);
});
