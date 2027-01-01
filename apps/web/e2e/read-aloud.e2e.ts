import { createApiClient, type ApiClient } from "@duckbot/data";
import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Read aloud (M37-9): the User selects a Speech Model and a voice, and plays a reply. `emulate` makes the MP3. A small proxy before it records the requests, makes them slow, and has the voice list of ElevenLabs.
 */

const COS = "chief-of-staff";
const KEYS = { openai: "sample-openai-key-0216", elevenlabs: "sample-elevenlabs-key-0216" };
// `emulate` makes a longer sound for a longer text.
const TEXT = `The review is on Friday. ${"Bring the notes of the last meeting. ".repeat(12)}`.trim();
const email = `read-aloud-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const [WEB, EMULATE, FAKE, PROXY] = [3222, 4222, 4322, 4422];

let servers: Servers;
let b: Browser;
let api: ApiClient;
const traffic: string[] = [];
const vendorCalls: { path: string; key: string | null; body: Record<string, unknown> }[] = [];
/** Longer than the time that a browser remembers a press for. */
let delay = 0;

async function vendorProxy(request: Request): Promise<Response> {
  const { pathname, search, searchParams } = new URL(request.url);
  const key = request.headers.get("xi-api-key");
  if (pathname === "/v2/voices") {
    if (key !== KEYS.elevenlabs) return new Response("", { status: 401 });
    const only = searchParams.get("voice_ids");
    const voices = [
      { voice_id: "voice_ada", name: "Ada", category: "premade" },
      { voice_id: "voice_bea", name: "Bea", category: "premade" },
      { voice_id: "voice_other", name: "Other model", category: "professional", fine_tuning: { state: {} } },
    ].filter((v) => !only || v.voice_id === only);
    return Response.json({ voices, has_more: false });
  }
  const body = request.method === "GET" ? undefined : await request.text();
  if (/speech/.test(pathname)) {
    vendorCalls.push({
      path: pathname,
      key: key ?? request.headers.get("authorization"),
      body: JSON.parse(body!) as Record<string, unknown>,
    });
    await new Promise((done) => setTimeout(done, delay));
  }
  const headers = new Headers();
  for (const name of ["content-type", "accept", "authorization", "xi-api-key"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const res = await fetch(`${servers.emulateUrl}${pathname}${search}`, { method: request.method, headers, body });
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
}

const failWith = async (rules: object[]) => {
  const res = await fetch(`${servers.emulateUrl}/_ai/rules`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rules }),
  });
  expect(res.ok, await res.text()).toBe(true);
};

const PICKER = `document.querySelector('[data-slot="popover-content"][data-open]')`;
const PLAYER = `document.querySelector('[data-slot="speech-player"]')`;
const button = (name: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && __name(e) === "${name}")`;
const trigger = (title: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && e.textContent.startsWith("${title}"))`;
const radio = (group: string, name: string) =>
  `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="${group}"] [role="radio"]') ?? [])].find((e) => __name(e).startsWith("${name}"))`;
/** The proxy is in this process, and a browser command blocks it. So wait here between the commands. */
const until = (expression: string, timeout = 15_000) =>
  expect.poll(() => b.js<boolean>(`!!(${expression})`), { timeout, interval: 400 }).toBe(true);
const click = (element: string) => until(`(() => { const e = ${element}; e?.click(); return !!e; })()`);
const state = (name: string) =>
  expect.poll(() => b.js<string>(`${PLAYER}?.dataset.state ?? "none"`), { timeout: 15_000, interval: 400 }).toBe(name);

const openChat = async () => {
  b.open(`${servers.webUrl}/chat/${COS}`);
  await until(`document.querySelector('[data-sender="bot"]')`, 60_000);
  // The browser plays sound only after a real press on this page. `messageAction` does not make one.
  b.click('[data-slot="composer"] [contenteditable]');
};

beforeAll(async () => {
  servers = await startServers({
    webPort: WEB,
    emulatePort: EMULATE,
    fakePort: FAKE,
    emulate: true,
    env: { MODEL_BASE_URL: `http://localhost:${PROXY}/v1` },
    extraServers: [{ port: PROXY!, handle: vendorProxy }],
  });
  b = openBrowser(`read-aloud-${process.pid}`);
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
  for (const [vendor, models] of [
    ["openai", ["gpt-5-mini", "gpt-4o-mini-tts"]],
    ["elevenlabs", ["eleven_v4", "eleven_flash_v2_5"]],
  ] as const) {
    await api.saveSecret({
      name: vendor === "openai" ? "OPENAI_API_KEY" : "ELEVENLABS_API_KEY",
      kind: "model-key",
      vendor,
      binding: MODEL_KEY_BINDINGS[vendor],
      value: KEYS[vendor],
    });
    await api.updateVendor(vendor, { models: models.map((id) => ({ id, enabled: true })) });
  }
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

it("hides the action until the User selects a Speech Model and one of its voices", async () => {
  b.open(`${servers.webUrl}/chat/${COS}`);
  b.waitFor(`!!document.querySelector('[data-slot="composer"] [contenteditable]')`, 60_000);
  b.typeInComposer(TEXT);
  b.press("Enter");
  b.waitText("Echo: The review is on Friday.");
  b.waitFor(`!!${button("Send")}`);
  b.hover('[data-sender="bot"] [data-slot="message-actions"]');
  await click(button("More actions"));
  const items = `[...document.querySelectorAll('[role="menuitem"]')].map(__name)`;
  await until(`${items}.includes("Retry")`);
  expect(b.js<string[]>(items)).not.toContain("Read aloud");

  b.open(`${servers.webUrl}/chat/${COS}?settings=models&show=advanced`);
  await until(trigger("Speech model"), 60_000);
  await click(trigger("Speech model"));
  await until(radio("Providers", "ElevenLabs"));
  // The User has an OpenAI key and a Speech Model of OpenAI that is on. OpenAI stops it, so it is not a new choice.
  expect(b.js<boolean>(`!!${radio("Providers", "OpenAI")}`)).toBe(false);
  await click(radio("Providers", "ElevenLabs"));
  await click(radio("Speech model", "Eleven v4"));
  await until(radio("Voice", "Ada"));
  expect(b.js<string>(`${PICKER}.textContent`)).not.toContain("Other model");
  await click(radio("Voice", "Bea"));
  await expect
    .poll(async () => (await api.getModelSlots()).advanced, { timeout: 15_000 })
    .toEqual({ speech: { model: { vendor: "elevenlabs", model: "eleven_v4" }, voice: "voice_bea" } });
}, 180_000);

it("plays the reply after a slow answer, pauses it, and changes its speed without a new call", async () => {
  delay = 6_000;
  await openChat();
  b.messageAction("bot", "Read aloud");
  await state("loading");
  await until(`${PLAYER}.textContent.includes("AI voice")`);
  expect(b.js<string>("document.body.innerText")).toContain("ElevenLabs gets the text of this reply.");
  await state("playing");
  await until(`!${PLAYER}.textContent.includes("0:00 / ")`);
  delay = 0;
  expect(vendorCalls).toHaveLength(1);
  expect(vendorCalls[0]).toMatchObject({
    path: "/v1/text-to-speech/voice_bea",
    key: KEYS.elevenlabs,
    body: { text: `Echo: ${TEXT}`, model_id: "eleven_v4" },
  });

  await click(button("Pause"));
  await state("paused");
  expect(b.js<string>(`${PLAYER}.textContent`)).toContain("AI voice");
  expect(
    b.js(`(() => {
      const player = ${PLAYER};
      const bar = player.querySelector('[data-slot="progress"]').getBoundingClientRect();
      const label = player.querySelector('[role="status"]').getBoundingClientRect();
      return bar.top >= label.bottom && bar.width >= label.width;
    })()`),
  ).toBe(true);
  await click(button("Speed 1×"));
  await until(button("Speed 1.25×"));
  await click(button("Play"));
  await state("playing");
  b.messageAction("bot", "Read aloud");
  await state("playing");
  await click(button("Close"));
  await until(`!${PLAYER}`);
  b.messageAction("bot", "Read aloud");
  await state("playing");
  expect(vendorCalls).toHaveLength(1);

  // Another page of Duck Bot stops the voice.
  await click(`[...document.querySelectorAll("a, button")].find((e) => __visible(e) && __name(e).startsWith("Desk"))`);
  await until(`location.pathname.startsWith("/desk") && !${PLAYER}`);
}, 120_000);

it("shows one line after a failure, and calls the vendor again only for `Try again`", async () => {
  await failWith([{ id: "speech", match: { task: "speech" }, error: { status: 500, message: "Injected failure" } }]);
  await openChat();
  b.messageAction("bot", "Read aloud");
  await state("failed");
  expect(b.js<string>(`${PLAYER}.querySelector('[role="alert"]').textContent`)).toBe(
    "Can’t read this aloud right now.",
  );
  expect(vendorCalls).toHaveLength(2);
  await failWith([]);
  await click(button("Try again"));
  await state("playing");
  expect(vendorCalls).toHaveLength(3);
}, 120_000);

it("shows the stop date of a saved Speech Model of OpenAI, and keeps the choice", async () => {
  const saved = (await api.getModelSlots()).advanced!;
  const speech = { model: { vendor: "openai", model: "gpt-4o-mini-tts" }, voice: "coral" } as const;
  await api.setModelSlots({ ...(await api.getModelSlots()), advanced: { speech } });
  b.open(`${servers.webUrl}/chat/${COS}?settings=models&show=advanced`);
  await until(trigger("Speech model"), 60_000);
  // The text is different after the date, and this test must also pass then.
  await until(
    `/(Stops|Stopped) on 6 January 2027\\. Choose ElevenLabs\\./.test(${trigger("Speech model")}.textContent)`,
  );
  await click(trigger("Speech model"));
  await until(radio("Speech model", "GPT-4o mini TTS"));
  await until(radio("Voice", "Coral"));
  await until(`${PICKER}?.getAnimations().length === 0`);
  const layout = b.js(`(() => {
    const picker = ${PICKER};
    const bounds = picker.getBoundingClientRect();
    const settings = document.querySelector('[data-testid="settings"]').getBoundingClientRect();
    const voices = picker.querySelector('[aria-label="Voice"]');
    return {
      inside: bounds.top >= settings.top && bounds.bottom <= settings.bottom,
      radius: getComputedStyle(voices).borderRadius,
    };
  })()`);
  expect(layout).toEqual({ inside: true, radius: "0px" });
  expect((await api.getModelSlots()).advanced).toEqual({ speech });
  await api.setModelSlots({ ...(await api.getModelSlots()), advanced: saved });
}, 120_000);

it("one Bot has its own Speech Model, and Usage has the vendor of its calls", async () => {
  const speech = { model: { vendor: "elevenlabs", model: "eleven_flash_v2_5" }, voice: "voice_ada" } as const;
  await api.setBotBrain(COS, { advanced: { speech } });
  await openChat();
  b.messageAction("bot", "Read aloud");
  await until(`document.body.innerText.includes("ElevenLabs gets the text of this reply.")`);
  await state("playing");
  expect(vendorCalls.at(-1)).toMatchObject({
    path: "/v1/text-to-speech/voice_ada",
    key: KEYS.elevenlabs,
    body: { text: `Echo: ${TEXT}`, model_id: "eleven_flash_v2_5" },
  });
  const { rows } = (await api.getUsage()).bots;
  expect(rows.map((r) => r.vendor)).toContain("elevenlabs");

  await api.setBotBrain(COS, { advanced: { speech: null } });
  const reply = (await api.listMessages(COS)).find((m) => m.role === "assistant")!;
  await expect(api.readAloud(COS, reply.id)).rejects.toMatchObject({ status: 409 });
  await api.setBotBrain(COS, { advanced: { speech: "default" } });
}, 120_000);

it("reads only a saved reply of the signed-in User", async () => {
  const calls = vendorCalls.length;
  const messages = await api.listMessages(COS);
  const mine = messages.find((m) => m.role === "user")!;
  const reply = messages.find((m) => m.role === "assistant")!;
  await expect(api.readAloud(COS, mine.id)).rejects.toMatchObject({ status: 404 });
  await expect(api.readAloud("not-my-bot", reply.id)).rejects.toMatchObject({ status: 404 });
  await expect(api.readAloud("group:none", reply.id)).rejects.toMatchObject({ status: 404 });
  const anonymous = await fetch(`${servers.webUrl}/api/bots/${COS}/messages/${reply.id}/speech`, {
    method: "POST",
    headers: { origin: servers.webUrl },
  });
  expect(anonymous.status).toBe(401);
  expect(vendorCalls).toHaveLength(calls);
}, 60_000);

it("sends no key to the client, and logs no key and no words", () => {
  expect(traffic.length).toBeGreaterThan(10);
  for (const key of Object.values(KEYS)) {
    expect(traffic.join("\n")).not.toContain(key);
    expect(servers.logs()).not.toContain(key);
  }
  expect(servers.logs()).not.toContain("The review is on Friday");
});
