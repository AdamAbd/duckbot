import { createApiClient, type ApiClient } from "@duckbot/data";
import { customModelRef, MODEL_KEY_BINDINGS, type VendorEntry } from "@duckbot/domain";
import { strictVendors } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Two custom providers (M36-5) in a real browser. Two local servers take the place of the providers, and each one has a
 * key of its own. `MODEL_BASE_URL` is empty, so each Model request goes to the address that the User typed.
 */

const BOT = "chief-of-staff";
const email = `custom-provider-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const KEYS = ["sample-custom-key-first-0001", "sample-custom-key-second-0002"] as const;
const PORTS = [4491, 4492] as const;
const ADDRESSES = PORTS.map((port) => `http://localhost:${port}/v1`);

/** The answer for a Model that starts with `gone-`. No User sees it. */
const VENDOR_TEXT = "The model does not exist. sample-vendor-text";

/** Refuses a wrong key, gives a list of Models, and answers a chat request with the rules of `strictVendors`. */
function localProvider(key: string) {
  const chat = strictVendors();
  const keys: string[] = [];
  const handle = async (request: Request): Promise<Response> => {
    const sent = request.headers.get("authorization")?.replace("Bearer ", "") ?? "";
    keys.push(sent);
    if (sent !== key) return Response.json({ error: { message: `Wrong key ${sent}` } }, { status: 401 });
    if (request.method === "GET") return Response.json({ data: [{ id: "llama" }, { id: "other" }] });
    const body = await request.clone().text();
    if (body === "{}") return Response.json({ error: { message: "model is required" } }, { status: 400 });
    if (/"model":"gone-/.test(body))
      return Response.json({ error: { code: "model_not_found", message: VENDOR_TEXT } }, { status: 404 });
    return chat.handle(request);
  };
  return { chat, keys, handle };
}
const local = KEYS.map(localProvider);

let servers: Servers;
let b: Browser;
let api: ApiClient;
/** Each answer that the client got. */
const answers: string[] = [];

beforeAll(async () => {
  servers = await startServers({
    webPort: 3192,
    emulatePort: 4192,
    fakePort: 4292,
    env: { MODEL_BASE_URL: "" },
    extraServers: local.map(({ handle }, i) => ({ port: PORTS[i]!, handle })),
  });
  b = openBrowser(`custom-provider-${process.pid}`);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      const res = await fetch(input, { ...init, headers });
      answers.push(await res.clone().text());
      return res;
    },
  });
  await api.signUpEmail({ name: "Alex Adams", email, password });
  // The first run needs a Main Model. No request goes to this vendor.
  await api.addVendor({ vendor: "openai", models: ["gpt-5.5"] });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: "sample-openai-key-0001",
  });
  await api.setModelSlots({
    main: { model: { vendor: "openai", model: "gpt-5.5" }, effort: "high" },
    background: null,
    backup: null,
  });
  await api.applyOnboarding({ action: "skip" });
  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Sign in to Duck Bot", 90_000);
  b.fill("input[type=email]", email);
  b.fill("input[type=password]", password);
  b.clickButton("Sign in");
  b.waitFor(`!location.pathname.startsWith("/sign-in")`, 60_000);
}, 240_000);

afterAll(() => {
  b?.close();
  servers?.stop();
});

const custom = async () =>
  (await api.listVendors()).filter((v): v is VendorEntry & { provider: string } => !!v.provider);
const page = (params: string) => `${servers.webUrl}/chat/${BOT}?settings=models${params}`;
const connect = (name: string, address: string, key: string) => {
  b.fill("#provider-name", name);
  b.fill("#provider-address", address);
  b.fill("#provider-key", key);
  b.clickButton("Connect");
};
/** `b.waitFor` blocks this process, and then the local providers cannot answer. This one gives them time. */
const answered = (expression: string) =>
  expect.poll(() => b.js<boolean>(expression), { timeout: 30_000, interval: 500 }).toBe(true);
const errorOf = (id: string) => `document.getElementById("${id}-error")?.textContent`;

it("saves nothing after a wrong address or key, and then connects without new text", async () => {
  b.open(page("&add=provider"));
  b.waitText("Custom provider", 60_000);
  b.clickButton("Add Custom provider");
  b.waitText("Works with any OpenAI-compatible server.");
  connect("First", "http://localhost:4499/v1", KEYS[1]);
  b.waitFor(`${errorOf("provider-address")}?.includes("reach this address")`);
  b.fill("#provider-address", ADDRESSES[0]!);
  b.clickButton("Connect");
  await answered(`${errorOf("provider-key")} === "This key was refused. Check it and try again."`);
  expect(b.js<string>(`document.getElementById("provider-key").value`)).toBe(KEYS[1]);
  expect(await custom()).toEqual([]);
  expect((await api.listSecrets()).map((s) => s.name)).toEqual(["OPENAI_API_KEY"]);

  b.fill("#provider-key", KEYS[0]);
  b.clickButton("Connect");
  await answered(`/provider=custom_/.test(location.search)`);
  b.waitText("Your own provider");
  expect(await custom()).toMatchObject([{ label: "First", baseUrl: ADDRESSES[0], hasKey: true }]);
});

it("adds a Model with its levels, and connects a second provider on a phone", async () => {
  b.clickButton("Can’t find a model? Add it by its ID.");
  b.waitText("Copy the ID from your provider.");
  b.fill("#model-id", "openai/gpt-5.1");
  b.clickButton("Low");
  b.clickButton("High");
  b.clickButton("Add model");
  b.waitText("2 effort levels");
  const [first] = await custom();
  expect(first!.models[0]).toEqual({ id: `${first!.provider}/openai/gpt-5.1`, enabled: true, effort: ["low", "high"] });

  b.viewport(390, 844);
  b.open(page("&add=custom"));
  b.waitFor(`!!document.querySelector("#provider-name")`, 60_000);
  connect("Second", ADDRESSES[1]!, KEYS[1]);
  await answered(`/provider=custom_/.test(location.search)`);
  b.viewport(1440, 900);
  expect((await custom()).map((v) => v.label)).toEqual(["First", "Second"]);
});

it("sends each Model to its own provider with its own key", async () => {
  const [first, second] = await custom();
  await api.updateVendor(second!.provider, { models: [{ id: `${second!.provider}/llama`, enabled: true }] });
  for (const [i, entry, model] of [
    [0, first!, "openai/gpt-5.1"],
    [1, second!, "llama"],
  ] as const) {
    await api.setModelSlots({
      main: { model: customModelRef(entry.provider, model), effort: "high" },
      background: null,
      backup: null,
    });
    const { calls } = local[i]!.chat;
    calls.length = 0;
    b.open(`${servers.webUrl}/chat/${BOT}`);
    b.typeInComposer(`Hello ${entry.label}`);
    b.press("Enter");
    await expect.poll(() => calls.length, { timeout: 60_000 }).toBeGreaterThan(0);
    expect(calls[0]).toMatchObject({ refused: null, body: { model } });
    expect(calls[0]!.body.reasoning_effort).toBe(i === 0 ? "high" : undefined);
    await expect
      .poll(async () => (await api.listTurns(BOT)).filter((t) => t.status === "done").length, { timeout: 60_000 })
      .toBe(i + 1);
  }
  // The first server saw the wrong key of the first test, which the User typed for its address.
  expect(new Set(local[0]!.keys)).toEqual(new Set(KEYS));
  expect(new Set(local[1]!.keys)).toEqual(new Set([KEYS[1]]));

  const { rows } = (await api.getUsage()).bots;
  expect(new Set(rows.map((r) => r.provider))).toEqual(new Set([first!.provider, second!.provider]));
  b.open(`${servers.webUrl}/chat/${BOT}?settings=usage&show=bots`);
  b.waitFor(`["First", "Second"].every((name) => document.body.innerText.includes(name))`, 60_000);
});

it("tells in a Group and a Channel which Model of each Bot stopped (#278)", async () => {
  const [, second] = await custom();
  const slot = (model: string) => ({ model: customModelRef(second!.provider, model), effort: "high" as const });
  const ids = ["llama", "gone-a", "gone-b"].map((id) => `${second!.provider}/${id}`);
  await api.updateVendor(second!.provider, { models: ids.map((id) => ({ id, enabled: true })) });
  await api.setModelSlots({ main: slot("gone-a"), background: null, backup: null });
  await api.createBot({ name: "Research Bot", character: "research-bot" });
  await api.setBotBrain("research-bot", { main: slot("gone-b") });
  const bots = [BOT, "research-bot"];

  const group = await api.createGroup({ name: "Stopped models", bots, responderMode: "all" });
  await api.postGroupMessage(group.id, "Hello");
  const reasons = async () =>
    (await api.groupState(group.id)).messages.flatMap(({ author, problem }) =>
      problem?.reason.code === "model_stopped" ? [[author.kind, problem.reason.model]] : [],
    );
  await expect.poll(reasons, { timeout: 60_000 }).toEqual([
    ["system", ids[1]],
    ["system", ids[2]],
  ]);
  b.open(`${servers.webUrl}/groups/${group.id}`);
  b.waitText("Second does not offer gone-a now.", 60_000);
  b.waitText("Second does not offer gone-b now.");
  b.clickButton("Choose Model", { last: true });
  b.waitFor(`location.pathname === "/chat/research-bot" && location.search.includes("view=models")`);

  await api.setModelSlots({ main: slot("gone-a"), background: null, backup: slot("llama") });
  const channel = await api.createChannel({ name: "stopped-models", bots: ["research-bot"] });
  const { threadId: thread } = await api.postThread(channel.slug, { markdown: "Hello" });
  await expect
    .poll(async () => (await api.getThread(channel.slug, thread)).replies.map((r) => [r.author.kind, !!r.problem]), {
      timeout: 60_000,
    })
    .toEqual([["bot", true]]);
  b.open(`${servers.webUrl}/channels/${channel.slug}?thread=${thread}`);
  b.waitText("Second does not offer gone-b now. Your backup model answered.", 60_000);
  expect(answers.join() + b.js<string>("document.documentElement.outerHTML")).not.toContain("sample-vendor-text");
});

it("refuses to remove a provider in use, and shows no key to the client or in the log", async () => {
  const [first, second] = await custom();
  await expect(api.removeVendor(second!.provider)).rejects.toMatchObject({ status: 409 });
  b.open(page(`&provider=${first!.provider}`));
  b.waitText("Your own provider", 60_000);
  b.click('button[aria-label="First options"]');
  b.waitFor(
    `(() => { const e = [...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === "Remove provider"); e?.click(); return !!e; })()`,
  );
  b.waitText("Remove First?");
  b.clickButton("Remove", { last: true });
  await expect.poll(async () => (await custom()).map((v) => v.label), { timeout: 15_000 }).toEqual(["Second"]);
  await api.listSecrets();
  await api.listMessages(BOT);
  const html = b.js<string>("document.documentElement.outerHTML");
  for (const key of KEYS) expect(answers.join() + html + servers.logs()).not.toContain(key);
});
