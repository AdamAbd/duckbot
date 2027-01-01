import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

vi.mock("./env", () => ({ env: {} }));
vi.mock("./auth", () => ({ getSession: vi.fn() }));
vi.mock("./control-plane-config", () => ({ publicOrigin: vi.fn() }));
vi.mock("./skills", () => ({ readSkillForShare: vi.fn() }));
vi.mock("@duckbot/harness", () => ({}));
const erase = vi.fn();
vi.mock("./bots", () => ({
  botStub: async () => ({ configureCopy: async () => Date.now() + 60_000, eraseForAccount: erase }),
  leastUsedTint: () => "blue",
}));

it("discards a staged copy when Turn off commits just before the Add batch", async () => {
  const { d1, binding } = testD1();
  const { env } = await import("./env");
  const id = crypto.randomUUID();
  const publication = {
    description: "Find bugs",
    topic: "Code",
    place: 1,
    limits: ["Only reads"],
    apps: [],
    questions: ["Find bugs?"],
    changes: "First version",
    snapshot: { name: "Reports", character: "code-bot", instructions: "Check reports.", skills: [], routines: [] },
  };
  d1.exec("INSERT INTO user(id,name,email) VALUES('user','User','user@example.test')");
  d1.prepare("INSERT INTO ready_bots(id,revision,version,draft,publication) VALUES(?, ?,1,'{}',?)").run(
    id,
    crypto.randomUUID(),
    JSON.stringify(publication),
  );
  const batch = vi.fn((list: Parameters<typeof binding.batch>[0]) => {
    d1.exec("UPDATE ready_bots SET off=1");
    return binding.batch(list);
  });
  env.DB = { ...binding, batch } as unknown as D1Database;
  const { addReadyBot } = await import("./sharing");
  const result = await addReadyBot("user", { id, version: 1, name: "Reports" });
  expect(batch).toHaveBeenCalledOnce();
  expect(result.status).toBe(409);
  expect(erase).toHaveBeenCalledOnce();
  expect(d1.prepare("SELECT id FROM bots").all()).toEqual([]);
  expect(d1.prepare("SELECT added FROM admin_bot_counts").all()).toEqual([]);
});
