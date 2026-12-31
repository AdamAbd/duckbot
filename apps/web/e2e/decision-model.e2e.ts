import { createApiClient, type ApiClient } from "@duckbot/data";
import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS, type GroupView } from "@duckbot/domain";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * The Decision Model (M37-2): a User who has it can change it in Settings, and it selects the Bots that reply in a Group in
 * `Auto` mode. `emulate` answers its requests. The Echo Model is the Background Model: it selects the first Bot
 * when the message names none, so a reply of the second Bot is a choice of the Decision Model. The lead Bot can have
 * its own choice in the Bot Panel (M37-3).
 */

const COS = "chief-of-staff";
const KEY = "sample-openrouter-key-0001";
const JEV = { vendor: "openrouter", model: "typesafe/jev-1.16" } as const;
const OLD_JEV = { vendor: "openrouter", model: "typesafe/jev-1.13" } as const;
const email = `decision-model-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let b: Browser;
let api: ApiClient;
let group: GroupView;
/** Each answer of the server to this client. */
const traffic: string[] = [];

const PICKER = `document.querySelector('[data-slot="popover-content"][data-open]')`;
const trigger = (title: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && e.textContent.startsWith("${title}"))`;
const click = (element: string) => b.waitFor(`(() => { const e = ${element}; e?.click(); return !!e; })()`);
const row = (text: string) =>
  `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="Decision model"] [role="radio"]') ?? [])].find((e) => __name(e).includes("${text}"))`;

const replies = async () =>
  (await api.groupState(group.id)).messages.filter((m) => m.author.kind === "bot" && m.kind === "normal");

/** Send one message and return the slug of the Bot that replies. */
async function whoReplies(text: string): Promise<string | undefined> {
  const before = (await replies()).length;
  await api.postGroupMessage(group.id, text);
  // The reply is saved before the Group is idle again, so wait for both.
  await expect
    .poll(
      async () => (await replies()).length === before + 1 && (await api.groupState(group.id)).working.length === 0,
      {
        timeout: 40_000,
      },
    )
    .toBe(true);
  const { author } = (await replies()).at(-1)!;
  return group.members.find((m) => author.kind === "bot" && m.id === author.botId)?.slug;
}
const decisionCalls = async () =>
  ((await (await fetch(`${servers.emulateUrl}/_ai/calls`)).json()) as unknown[]).filter((call) =>
    JSON.stringify(call).includes(JEV.model),
  ).length;

beforeAll(async () => {
  servers = await startServers({ webPort: 3211, emulatePort: 4211, fakePort: 4311, emulate: true });
  b = openBrowser(`decision-model-${process.pid}`);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      const response = await fetch(input, { ...init, headers });
      traffic.push(await response.clone().text());
      return response;
    },
  });
  await api.signUpEmail({ name: "Alex Adams", email, password });
  const echo = { model: { vendor: "openai", model: ECHO_MODEL_ID }, effort: "low" } as const;
  await api.setModelSlots({ main: echo, background: echo, backup: null });
  await api.addVendor({ vendor: "openrouter", models: ["example/chat", JEV.model, OLD_JEV.model] });
  await api.updateVendor("openrouter", {
    models: [
      { id: "example/chat", enabled: true },
      { id: JEV.model, enabled: true },
      { id: OLD_JEV.model, enabled: true },
    ],
  });
  await api.saveSecret({
    name: "OPENROUTER_API_KEY",
    kind: "model-key",
    vendor: "openrouter",
    binding: MODEL_KEY_BINDINGS.openrouter,
    value: KEY,
  });
  // The Main Model needs a key too: without it, onboarding does not end.
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: "sample-openai-key-0001",
  });
  await api.applyOnboarding({ action: "skip" });
  await api.createBot({ name: "Research Bot", character: "research-bot" });
  group = await api.createGroup({ name: "Launch team", bots: [COS, "research-bot"], responderMode: "auto" });

  const answers = (yes: (slug: string) => number) =>
    Object.fromEntries(group.members.map((m, i) => [`bot_${i + 1}`, yes(m.slug)]));
  const rule = (textContains: string, result: object) => ({
    id: textContains.toLowerCase(),
    match: { task: "decision", textContains },
    ...result,
  });
  const rules = await fetch(`${servers.emulateUrl}/_ai/rules`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      rules: [
        rule("Sure", { reply: [{ type: "decision", answers: answers((s) => (s === "research-bot" ? 0.98 : 0.02)) }] }),
        rule("Maybe", { reply: [{ type: "decision", answers: answers((s) => (s === "research-bot" ? 0.98 : 0.5)) }] }),
        rule("Broken", { error: { status: 500, message: "Injected failure" } }),
      ],
    }),
  });
  expect(rules.ok, await rules.text()).toBe(true);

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

it("without a Decision Model, the Background Model selects the Bot", async () => {
  expect(await whoReplies("Sure, plan the launch")).toBe(COS);
  expect(await decisionCalls()).toBe(0);
});

it("`Advanced` offers no Decision Model, and the User can change one that is saved", async () => {
  b.open(`${servers.webUrl}/chat/${COS}?settings=models`);
  b.waitFor(`${trigger("Advanced")}?.ariaExpanded === "false"`, 60_000);
  click(trigger("Advanced"));
  b.waitFor(`!!${trigger("Image model")}`);
  // The comparison of #212 did not pass yet.
  expect(b.js<boolean>(`!${trigger("Decision model")}`)).toBe(true);

  await api.setModelSlots({ ...(await api.getModelSlots()), advanced: { decision: { model: OLD_JEV } } });
  b.open(`${servers.webUrl}/chat/${COS}?settings=models&show=advanced`);
  b.waitFor(`${trigger("Decision model")}?.textContent.includes("Jev 1.13")`, 60_000);
  click(trigger("Decision model"));
  b.waitFor(`!!${row("Jev 1.16")} && !${row("chat")}`);
  b.js(`(${row("Jev 1.16")}.click(), true)`);
  await expect
    .poll(async () => (await api.getModelSlots()).advanced, { timeout: 15_000 })
    .toEqual({ decision: { model: JEV } });
  b.press("Escape");
  b.waitFor(`!${PICKER} && ${trigger("Decision model")}?.textContent.includes("Jev 1.16")`);

  const chat = { vendor: "openrouter", model: "example/chat" } as const;
  await expect(
    api.setModelSlots({ ...(await api.getModelSlots()), advanced: { decision: { model: chat } } }),
  ).rejects.toMatchObject({ status: 409, code: "conflict" });
});

it("the Decision Model selects the Bot, and the Background Model decides when it is not sure or fails", async () => {
  expect(await whoReplies("Sure, plan the launch")).toBe("research-bot");
  expect(await decisionCalls()).toBe(1);
  expect(await whoReplies("Maybe plan the launch")).toBe(COS);
  expect(await whoReplies("Broken plan of the launch")).toBe(COS);
  expect(await decisionCalls()).toBe(3);

  const usage = await api.getUsage();
  const lead = group.members.find((m) => m.slug === COS)!;
  expect(usage.bots.rows.filter((r) => r.vendor === "openrouter").map((r) => r.botId)).toEqual([lead.id]);
  expect(traffic.length).toBeGreaterThan(10);
  expect(traffic.join("\n")).not.toContain(KEY);
  expect(servers.logs()).not.toContain(KEY);
  expect(servers.logs()).not.toContain("plan the launch");
});

it("the lead Bot keeps its own Decision Model, and `Default` uses the choice in Settings again", async () => {
  const text = "Sure, plan the launch";
  const setGlobal = async (model: typeof JEV | null) =>
    api.setModelSlots({ ...(await api.getModelSlots()), advanced: { decision: model && { model } } });
  /** Select one row of the picker in the Bot Panel, and wait until the server has the choice. */
  const choose = async (label: string, saved: object | undefined, shown: string | null) => {
    b.open(`${servers.webUrl}/chat/${COS}?panel=profile&view=models`);
    b.waitFor(`!!${trigger("Decision model")}`, 60_000);
    click(trigger("Decision model"));
    // The row of `Default` also has the name of the Model in Settings.
    click(
      `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="Decision model"] [role="radio"]') ?? [])].find((e) => __name(e).startsWith("${label}"))`,
    );
    await expect.poll(async () => (await api.getBotSettings(COS)).brain.advanced, { timeout: 15_000 }).toEqual(saved);
    b.waitFor(
      shown === null
        ? `!${trigger("Decision model")} && !!${trigger("Image model")}`
        : `${trigger("Decision model")}?.textContent.endsWith("${shown}")`,
    );
  };

  await choose("Jev 1.16", { decision: { model: JEV } }, "Jev 1.16");
  await setGlobal(null);
  expect(await whoReplies(text)).toBe("research-bot");
  // An older app saves the Bot without the Advanced Models.
  await api.setBotBrain(COS, {});
  expect(await whoReplies(text)).toBe("research-bot");

  // Nobody has a Decision Model now, so the Bot does not offer the slot.
  await choose("Default", undefined, null);
  expect(await whoReplies(text)).toBe(COS);
  await setGlobal(JEV);
  expect(await whoReplies(text)).toBe("research-bot");

  await choose("None", { decision: null }, "None");
  expect(await whoReplies(text)).toBe(COS);
  await expect(
    api.setBotBrain(COS, { advanced: { decision: { model: { vendor: "openrouter", model: "example/chat" } } } }),
  ).rejects.toMatchObject({ status: 409, code: "conflict" });
  expect((await api.getBotSettings(COS)).brain.advanced).toEqual({ decision: null });
}, 300_000);
