import { expect, it, vi } from "vite-plus/test";

const stubs: Record<string, () => Promise<{ stopped: number; unanswered: string[] }>> = {
  bot_1: async () => ({ stopped: 2, unanswered: ["Mac mini"] }),
  bot_2: async () => {
    throw new Error("The Bot did not answer");
  },
  bot_3: async () => ({ stopped: 1, unanswered: ["Mac mini", "Test box"] }),
};
vi.mock("./bots", () => ({
  listBots: async () => Object.keys(stubs).map((id) => ({ id, name: `Name of ${id}` })),
  botStub: async (_user: string, id: string) => ({ pauseAll: stubs[id] }),
}));
vi.mock("@duckbot/harness", () => ({ logEvent: () => undefined, errorFields: () => ({}) }));

const { pauseAllRuns } = await import("./pause-all");

it("stops the other Bots when one fails, and names who did not answer", async () => {
  expect(await pauseAllRuns("user_1")).toEqual({
    stopped: 3,
    computersNotAnswered: ["Mac mini", "Test box"],
    botsNotAnswered: ["Name of bot_2"],
  });
});
