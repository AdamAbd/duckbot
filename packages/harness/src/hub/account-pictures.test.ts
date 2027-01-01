import { accountPictureKey, accountPictureRecord } from "@duckbot/domain";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The files that a failed change of the account picture leaves (#222), in the real `UserHub`. */
const alarms = vi.hoisted(() => [] as Array<{ after: number; callback: string }>);
vi.mock("../rpc", () => ({
  agentStub: async () => ({}),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
    async schedule(after: number, callback: string) {
      alarms.push({ after, callback });
      return { id: "1" };
    }
  },
}));
const { UserHub } = await import("./user-hub");

const [USED, OLD, NEW] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [string, string, string];
const files = new Map<string, number>();
const state = { image: null as string | null, failures: 0 };
const hub = new UserHub(
  {} as never,
  {
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ image: state.image }) }) }) },
    R2: {
      list: async ({ prefix }: { prefix: string }) => {
        if (state.failures-- > 0) throw new Error("R2 is not available");
        const objects = [...files].filter(([key]) => key.startsWith(prefix));
        return { objects: objects.map(([key, at]) => ({ key, uploaded: new Date(at) })), truncated: false };
      },
      delete: async (keys: string[]) => keys.forEach((key) => files.delete(key)),
    },
  } as never,
);
Object.assign(hub, { name: "user_1" });

const mine = (id: string) => accountPictureKey("user_1", id);
const other = accountPictureKey("user_10", OLD);
beforeEach(() => {
  alarms.length = 0;
  files.clear();
  Object.assign(state, { image: accountPictureRecord(USED), failures: 0 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const key of [mine(USED), mine(OLD), other]) files.set(key, 0);
});

it("deletes only the old files of this User that have no use", async () => {
  await hub.planPictureCleanup();
  expect(alarms).toEqual([{ after: 600, callback: "cleanAccountPictures" }]);
  await hub.cleanAccountPictures();
  expect([...files.keys()]).toEqual([mine(USED), other]);
  expect(alarms).toHaveLength(1);
});

it("waits for a file of a change that still runs", async () => {
  files.set(mine(NEW), Date.now());
  await hub.cleanAccountPictures();
  expect([...files.keys()]).toEqual([mine(USED), other, mine(NEW)]);
  expect(alarms).toHaveLength(1);
});

it("tries again after a failure, and deletes all files after a removal", async () => {
  Object.assign(state, { image: null, failures: 1 });
  await hub.cleanAccountPictures();
  expect(files.size).toBe(3);
  expect(alarms).toHaveLength(1);
  await hub.cleanAccountPictures();
  expect([...files.keys()]).toEqual([other]);
});
