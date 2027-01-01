import { registerHooks } from "node:module";
import { expect, it, vi } from "vite-plus/test";
import { fakeDoStorage } from "./testing/do-sqlite";

// The SDK lifecycle imports this runtime-only module for side effects.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers") return { shortCircuit: true, url: "data:text/javascript,export {}" };
    return next(specifier, context);
  },
});
const { Lifecycle } = await import("agents/lifecycle");
const { wrapCustomMethods } = await import("../node_modules/agents/dist/agent-invocation.js");
hooks.deregister();

function instance(name?: string, stored?: string, fail = false) {
  const events: string[] = [];
  const storage = {
    ...fakeDoStorage(),
    get: vi.fn(async (key: string) => (key === "__ps_name" ? stored : undefined)),
    getAlarm: async () => null,
    setAlarm: async () => {},
  };
  class Base {}
  class Host extends Base {
    ctx = { id: { name }, storage, blockConcurrencyWhile: (run: () => Promise<void>) => run() };
    lifecycle = new Lifecycle(this as unknown as ConstructorParameters<typeof Lifecycle>[0]);
    onStart() {
      events.push("start " + this.lifecycle.name);
      if (fail) throw new Error("start failed");
    }
    onAlarm() {
      events.push("alarm");
    }
    async read() {
      events.push("read");
    }
  }
  const host = new Host();
  wrapCustomMethods(host, Base.prototype, () => false);
  return { host, events, storage };
}

it("starts once before concurrent first RPCs and stays ready", async () => {
  const { host, events, storage } = instance("new");
  await Promise.all([host.read(), host.read()]);
  await host.read();
  expect(events).toEqual(["start new", "read", "read", "read"]);
  expect(storage.get).not.toHaveBeenCalled();
});

it("starts a sleeping object with its legacy name", async () => {
  const { host, events } = instance(undefined, "saved");
  await host.read();
  expect(events).toEqual(["start saved", "read"]);
});

it("refuses a nameless object and never enters the method after a start failure", async () => {
  const unnamed = instance();
  await expect(unnamed.host.read()).rejects.toThrow(/name/);
  expect(unnamed.events).toEqual([]);
  const failed = instance("new", undefined, true);
  await expect(failed.host.read()).rejects.toThrow("start failed");
  expect(failed.events).toEqual(["start new"]);
});

it("starts on alarm and WebSocket wakes", async () => {
  const alarm = instance("user");
  await alarm.host.lifecycle.alarm();
  expect(alarm.events).toEqual(["start user", "alarm"]);
  const socket = instance(undefined, "saved");
  await socket.host.lifecycle.webSocketMessage({} as WebSocket, "ping");
  expect(socket.events).toEqual(["start saved"]);
});
