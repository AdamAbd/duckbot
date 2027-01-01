import { expect, it, vi } from "vite-plus/test";

const h = vi.hoisted(() => ({ activity: vi.fn(), post: vi.fn(), later: vi.fn() }));
vi.mock("cloudflare:workers", () => ({ env: { DB: {}, UserHub: {} }, waitUntil: h.later }));
vi.mock("@duckbot/harness/rpc", () => ({ agentStub: async () => ({ userActivity: h.activity }) }));
vi.mock("./auth", () => ({ getSession: async () => ({ userId: "user_1" }) }));
vi.mock("./chat-files", () => ({ requireChatFiles: async () => undefined }));
vi.mock("./surfaces", () => ({
  findGroup: async () => ({ id: "grp_1" }),
  groupStub: async () => ({ postMessage: h.post }),
}));
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/hub/errors")),
  ...(await import("../../../../packages/harness/src/observability/log")),
  ModelKeyMissingError: class extends Error {},
  SkillSourceError: class extends Error {},
}));

it("posts once while the Hub still waits for a Bot and ignores a later failure", async () => {
  const { Route } = await import("../routes/api/groups.$group.messages");
  type Handler = (context: { request: Request; params: { group: string } }) => Promise<Response>;
  const { POST } = (Route.options as unknown as { server: { handlers: { POST: Handler } } }).server.handlers;
  let fail!: () => void;
  h.activity.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error("offline"));
      }),
  );
  h.post.mockResolvedValue({ id: "msg_1" });
  const response = POST({
    request: new Request("https://duckbot.test/api/groups/team/messages", {
      method: "POST",
      body: JSON.stringify({ text: "Hello" }),
      headers: { "content-type": "application/json" },
    }),
    params: { group: "team" },
  });
  await vi.waitFor(() => expect(h.activity).toHaveBeenCalledTimes(1));
  try {
    await vi.waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    expect(await (await response).json()).toEqual({ id: "msg_1" });
  } finally {
    fail();
  }
  await h.later.mock.calls[0]![0];
  expect(h.post).toHaveBeenCalledTimes(1);
});
