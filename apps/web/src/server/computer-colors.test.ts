import { ComputerColor, type DesktopView } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

/** The real statements and D1 migrations on `node:sqlite`. The relay and Instabox are fakes. */
const h = vi.hoisted(() => ({
  env: { DB: null as unknown, KV: { get: async () => null }, INSTABOX_API_URL: "https://instabox.test" } as Record<
    string,
    unknown
  >,
}));
vi.mock("./env", () => ({ env: h.env }));
vi.mock("./auth", () => ({ getSession: () => null }));
vi.mock("./bots", () => ({
  hubStub: async () => ({
    resolveSecretValue: async () => "fake",
    listSecrets: async () => [{ kind: "instabox-key", name: "INSTABOX_API_KEY_TWO" }],
  }),
}));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/computer/computer-color")),
  ...(await import("../../../../packages/harness/src/computer/agent-place")),
  ...(await import("../../../../packages/harness/src/computer/computer-service")),
  logEvent: () => {},
  newDesktopId: () => `dsk_${crypto.randomUUID()}`,
}));

const { d1, binding } = testD1();
h.env["DB"] = binding;
/** Each relay has only the devices of its User, and it does not know a color. */
const devices: Array<{
  user: string;
  id: string;
  name: string;
  capabilities?: DesktopView["capabilities"];
  agents?: DesktopView["agents"];
}> = [];
h.env["DesktopRelay"] = {
  idFromName: (user: string) => user,
  get: (user: string) => ({
    registerDevice: async (d: { desktopId: string; name: string }) =>
      void devices.push({ user, id: d.desktopId, name: d.name }),
    revoke: async (id: string) =>
      void devices.splice(
        devices.findIndex((d) => d.id === id),
        1,
      ),
    listDesktops: async (): Promise<DesktopView[]> =>
      devices
        .filter((d) => d.user === user)
        .map(({ id, name, agents = [], capabilities }) => ({
          id,
          name,
          platform: "linux",
          capabilities,
          appVersion: null,
          presence: "offline",
          pairedAt: "2026-12-29T09:00:00.000Z",
          lastSeenAt: null,
          folders: [],
          foldersUpdatedAt: null,
          agents,
          agentsCheckedAt: null,
          activeRuns: 0,
        })),
  }),
};
const { computerService, computersView, desktopView, registerDesktop, revokeDesktop } = await import("./desktops");

beforeEach(() => {
  devices.length = 0;
  d1.exec("DELETE FROM user; DELETE FROM desktops; DELETE FROM computers");
  for (const n of [1, 2])
    d1.exec(`INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('user_${n}', 'A', 'u${n}@example.com', 1, 1, 1)`);
  vi.stubGlobal("fetch", async () => Response.json({ id: "m_1", name: "box", state: "running" }));
});

let keys = 0;
const pair = async (user: string, name = "Mac") =>
  (await registerDesktop(user, { publicKey: `key_${(keys += 1)}`, name, platform: "linux", appVersion: "1" }))
    .desktopId;
const colorOf = async (user: string, id: string) => (await desktopView(user, id))?.color;

it("gives each new Desktop and Computer a color that no other computer of the User has", async () => {
  await pair("user_2");
  const first = await pair("user_1");
  const box = await computerService("user_1").attach("box");
  const second = await pair("user_1");
  expect([await colorOf("user_1", first), box.computer?.color, await colorOf("user_1", second)]).toEqual([
    "violet",
    "cyan",
    "orange",
  ]);
  const two = await computerService("user_1", "TWO").attach("box");
  expect(two.computer?.color).toBe("green");
  const view = await computersView("user_1");
  expect(view.desktops.map((d) => d.color)).toEqual(["violet", "orange"]);
  expect(view.sandboxes?.map((s) => [s.computer?.name, s.computer?.color])).toEqual([
    ["box", "cyan"],
    ["box", "green"],
  ]);
});

it("gives computers that come at the same time different colors", async () => {
  const ids = await Promise.all(Array.from({ length: 8 }, () => pair("user_1")));
  expect(new Set(await Promise.all(ids.map((id) => colorOf("user_1", id)))).size).toBe(8);
});

it("repeats the colors in their order when none is free, and frees the color of a removed Desktop", async () => {
  const ids: string[] = [];
  for (let n = 0; n < 10; n += 1) ids.push(await pair("user_1"));
  const colors = (await computersView("user_1")).desktops.map((d) => d.color);
  expect(colors).toEqual([...ComputerColor.options, "violet", "cyan"]);
  await revokeDesktop("user_1", ids[4]!);
  expect(await colorOf("user_1", await pair("user_1"))).toBe("pink");
});

it("gives computers from an earlier version a color, one time", async () => {
  d1.exec(`INSERT INTO desktops (id, user_id, name, platform, public_key_hash, paired_at, revoked_at) VALUES
    ('d_old', 'user_1', 'Old', 'linux', 'h', 1, NULL), ('d_gone', 'user_1', 'Gone', 'linux', 'h', 2, 3)`);
  d1.exec(`INSERT INTO computers (id, user_id, provider, external_id, name, status, created_at)
    VALUES ('cmp_old', 'user_1', 'instabox', 'm', 'box', 'running', 4)`);
  devices.push({ user: "user_1", id: "d_old", name: "Old" });
  const read = async () => {
    const view = await computersView("user_1");
    return [view.desktops[0]?.color, view.computer.computer?.color];
  };
  expect(await Promise.all([read(), read()])).toEqual([
    ["violet", "cyan"],
    ["violet", "cyan"],
  ]);
  expect(d1.prepare("SELECT color FROM desktops WHERE id = 'd_gone'").get()).toEqual({ color: null });
  // A computer that comes later does not change them.
  await pair("user_1");
  expect(await read()).toEqual(["violet", "cyan"]);
});

it("hides a color of a newer version, and does not change it", async () => {
  const id = await pair("user_1");
  d1.exec("UPDATE desktops SET color = 'silver'");
  expect(await colorOf("user_1", id)).toBeUndefined();
  expect(d1.prepare("SELECT color FROM desktops").get()).toEqual({ color: "silver" });
});

it("adds the same Desktop one time when it comes two times at once", async () => {
  const input = { publicKey: "same", name: "Mac", platform: "linux", appVersion: "1" } as const;
  const [a, b] = await Promise.all([registerDesktop("user_1", input), registerDesktop("user_1", input)]);
  expect(a.desktopId).toBe(b.desktopId);
  expect(d1.prepare("SELECT count(*) AS n FROM desktops").get()).toEqual({ n: 1 });
});

it("does not show a removed Desktop that the relay still has, and shows the name of the account", async () => {
  const gone = await pair("user_1");
  const kept = await pair("user_1", "Old name");
  d1.exec(`UPDATE desktops SET revoked_at = 1 WHERE id = '${gone}'`);
  d1.exec(`UPDATE desktops SET name = 'New name' WHERE id = '${kept}'`);
  const { desktops } = await computersView("user_1");
  expect(desktops.map((d) => [d.id, d.name])).toEqual([[kept, "New name"]]);
  expect(await desktopView("user_1", gone)).toBeUndefined();
  expect(await desktopView("user_2", kept)).toBeUndefined();
});

it("keeps the User name on reconnection and permits a shared color only on owned devices", async () => {
  const { editComputer, saveReportedDevice } = await import("@duckbot/harness");
  const db = binding as unknown as D1Database;
  const id = await pair("user_1");
  const box = await computerService("user_1", "TWO").attach("box");
  const edit = { kind: "desktop", id, name: "Studio", color: "pink" } as const;
  await saveReportedDevice(db, id, "New hostname", "linux");
  expect((await desktopView("user_1", id))?.name).toBe("New hostname");
  expect(await editComputer(db, "user_1", edit)).toBe(true);
  await saveReportedDevice(db, id, "Other hostname", "windows");
  expect(await editComputer(db, "user_2", edit)).toBe(false);
  expect(await desktopView("user_1", id)).toMatchObject({ name: "Studio", color: "pink" });
  const cloud = { ...edit, kind: "computer", id: box.computer!.id, name: "Build" } as const;
  expect(await editComputer(db, "user_2", cloud)).toBe(false);
  expect(await editComputer(db, "user_1", cloud)).toBe(true);
  expect((await computersView("user_1")).sandboxes?.[1]?.computer).toMatchObject({ name: "Build", color: "pink" });
  await revokeDesktop("user_1", id);
  expect(await editComputer(db, "user_1", edit)).toBe(false);
});

it("unlinks only the selected Computer without contacting Instabox or unlinking its replacement", async () => {
  const service = computerService("user_1");
  const id = (await service.attach("box")).computer!.id;
  const network = vi.fn(async () => Response.error());
  vi.stubGlobal("fetch", network);
  expect(await computerService("user_2").remove(id)).toBe(false);
  expect(await computerService("user_1", "TWO").remove(id)).toBe(false);
  expect(await service.remove(id)).toBe(true);
  expect(await service.view(false)).toMatchObject({ computer: null, hasKey: true });
  expect(network).not.toHaveBeenCalled();
  vi.stubGlobal("fetch", async () => Response.json({ id: "m_2", name: "box", state: "running" }));
  const next = (await service.attach("box")).computer!;
  expect(await service.remove(id)).toBe(false);
  expect((await service.view(false)).computer?.id).toBe(next.id);
});

it("removes an offline Desktop without changing a second account", async () => {
  const lost = await pair("user_1", "Lost");
  const other = await pair("user_2", "Studio");
  expect(await desktopView("user_1", lost)).toMatchObject({ name: "Lost", presence: "offline" });
  await revokeDesktop("user_1", lost);
  expect((await computersView("user_1")).desktops).toEqual([]);
  expect((await computersView("user_2")).desktops).toMatchObject([{ id: other, name: "Studio" }]);
});

it("keeps installed Coding Agents from before the removal setting, including one that was off", async () => {
  const id = await pair("user_1", "Studio");
  devices[0]!.agents = [
    { agent: "codex", installed: true, login: "signed_in", authMethods: ["local_login"] },
    { agent: "claude-code", installed: true, login: "signed_out", authMethods: ["api_key"] },
  ];
  d1.prepare("UPDATE desktops SET disabled_agents = ? WHERE id = ?").run(JSON.stringify({ codex: 1 }), id);
  const before = await desktopView("user_1", id);
  expect(before?.agents.map((item) => item.agent)).toEqual(["codex", "claude-code"]);
  expect(before?.disabledAgents).toEqual(["codex"]);
  expect(before?.availableAgents).toEqual([]);
});

it("masks each operator-disabled function without changing the paired Desktop", async () => {
  const id = await pair("user_1", "Office Linux");
  const capabilities = { screenInput: true, screenView: true, terminal: true, runOutput: true };
  devices[0]!.capabilities = capabilities;
  const initial = await desktopView("user_1", id);
  expect(initial).toMatchObject({ id, name: "Office Linux", capabilities });
  for (const key of Object.keys(capabilities)) {
    h.env["DISABLED_COMPUTER_CAPABILITIES"] = key;
    try {
      expect(await desktopView("user_1", id)).toEqual({
        ...initial,
        capabilities: { ...capabilities, [key]: false },
      });
    } finally {
      delete h.env["DISABLED_COMPUTER_CAPABILITIES"];
    }
    expect(await desktopView("user_1", id)).toEqual(initial);
  }
});

it("requires an explicit release before advertising the CLI to clients", async () => {
  try {
    for (const value of [undefined, "off", "false", "on"]) {
      h.env["DUCKBOT_CLI_RELEASED"] = value;
      expect((await computersView("user_1")).cliReleased).toBe(value === "on");
    }
  } finally {
    delete h.env["DUCKBOT_CLI_RELEASED"];
  }
});
