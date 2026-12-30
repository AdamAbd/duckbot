import { afterEach, expect, it, vi } from "vite-plus/test";
import { BotAgent } from "../bot/bot-agent";
import { ChannelDO } from "../channels/channel-do";
import { GroupDO } from "../groups/group-do";
import { UserHub } from "../hub/user-hub";
import { DesktopRelay } from "../relay/desktop-relay";

vi.mock("agents", () => ({ Agent: class {}, getAgentByName: vi.fn() }));
vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));

afterEach(() => vi.restoreAllMocks());

function fail(): never {
  const error = new Error("chat-sample", { cause: "memory-sample" });
  error.name = "secret-sample";
  error.stack = "at secret-sample (chat-sample.js:1:1)";
  throw error;
}

async function verify(call: () => unknown) {
  const sink = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure: unknown = await Promise.resolve()
    .then(call)
    .catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(Error);
  expect(failure).toHaveProperty("message", "Server operation failed");
  expect((failure as Error).stack).not.toContain("-sample");
  expect((failure as Error).cause).toBeUndefined();
  expect(JSON.stringify(sink.mock.calls)).not.toContain("-sample");
}

for (const Class of [BotAgent, ChannelDO, GroupDO, UserHub]) {
  it(`removes private text before the SDK receives a ${Class.name} startup exception`, () => {
    const object = Object.create(Class.prototype, { ctx: { get: fail } });
    return verify(() => object.onStart());
  });
  it(`does not let the default ${Class.name} error hook log private data`, () =>
    verify(() => Class.prototype.onError(new Error("chat-sample memory-sample secret-sample"))));
}

it("removes private text from a DesktopRelay socket failure", () => {
  const relay = Object.create(DesktopRelay.prototype, { core: { get: fail } });
  return verify(() => relay.webSocketMessage({}, "chat-sample"));
});
