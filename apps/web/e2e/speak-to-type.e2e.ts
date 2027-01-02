import { createApiClient, type ApiClient } from "@duckbot/data";
import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Speak to type (M37-7): the User selects a Transcription Model, speaks, and reads the words in the Composer.
 * Chrome gives a fake microphone with a tone, and `emulate` answers the requests of the vendor.
 */

const COS = "chief-of-staff";
const KEY = "sample-openai-key-0213";
const WORDS = "Move the design review to Friday";
const email = `speak-to-type-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const FAKE_MICROPHONE = "--use-fake-device-for-media-stream,--use-fake-ui-for-media-stream";

let servers: Servers;
let b: Browser;
let api: ApiClient;
/** Each answer of the server to this client. */
const traffic: string[] = [];

const PICKER = `document.querySelector('[data-slot="popover-content"][data-open]')`;
const trigger = (title: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && e.textContent.startsWith("${title}"))`;
const click = (element: string) => b.waitFor(`(() => { const e = ${element}; e?.click(); return !!e; })()`);
const row = (text: string) =>
  `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="Transcription model"] [role="radio"]') ?? [])].find((e) => __name(e).startsWith("${text}"))`;
const button = (name: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && __name(e) === "${name}")`;
const composerText = `document.querySelector('[data-slot="composer"] [contenteditable]')?.textContent`;
/** The recordings that this browser keeps. */
const KEPT = `new Promise((done) => {
  const open = indexedDB.open("duckbot-recordings", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("recordings");
  open.onsuccess = () => {
    const count = open.result.transaction("recordings").objectStore("recordings").count();
    count.onsuccess = () => { open.result.close(); done(count.result); };
  };
})`;

const answerWith = async (result: object) => {
  const res = await fetch(`${servers.emulateUrl}/_ai/rules`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rules: [{ id: "voice", match: { task: "transcription" }, ...result }] }),
  });
  expect(res.ok, await res.text()).toBe(true);
};
const voiceCalls = async () => {
  const url = `${servers.emulateUrl}/_ai/calls`;
  // A cached socket can close during the browser steps. Only repeat the read of the emulator log.
  const response = await fetch(url).catch((error: unknown) => {
    if (!(error instanceof TypeError) || (error.cause as { code?: string } | undefined)?.code !== "UND_ERR_SOCKET")
      throw error;
    return fetch(url, { headers: { connection: "close" } });
  });
  expect(response.ok).toBe(true);
  return ((await response.json()) as unknown[]).filter((call) =>
    /whisper-1|gpt-4o-transcribe/.test(JSON.stringify(call)),
  ).length;
};

const openChat = () => {
  b.open(`${servers.webUrl}/chat/${COS}`);
  b.waitFor(`!!document.querySelector('[data-slot="composer"] [contenteditable]')`, 60_000);
};
/** Speaks for about two seconds and selects ✓. */
const speak = () => {
  click(button("Dictate"));
  b.waitFor(`document.querySelector('[data-state="recording"] [role="timer"]')?.textContent === "0:02"`);
  click(button("Write my words"));
};

beforeAll(async () => {
  servers = await startServers({ webPort: 3221, emulatePort: 4221, fakePort: 4321, emulate: true });
  // The first command of the session starts the browser with these arguments.
  process.env.AGENT_BROWSER_ARGS = [process.env.AGENT_BROWSER_ARGS, FAKE_MICROPHONE].filter(Boolean).join(",");
  b = openBrowser(`speak-to-type-${process.pid}`);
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
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: KEY,
  });
  await api.updateVendor("openai", {
    models: ["gpt-5-mini", "whisper-1", "gpt-4o-transcribe"].map((id) => ({ id, enabled: true })),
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

it("hides the microphone until the User selects a Transcription Model in Settings", async () => {
  openChat();
  b.waitFor(`!!${button("Send")}`);
  expect(b.js<boolean>(`!${button("Dictate")}`)).toBe(true);

  b.open(`${servers.webUrl}/chat/${COS}?settings=models`);
  b.waitFor(`!!${trigger("Advanced")}`, 60_000);
  click(trigger("Advanced"));
  click(trigger("Transcription model"));
  b.waitFor(`!!${row("whisper-1")} && ${PICKER}.textContent.includes("Goes to the provider of this model")`);
  click(row("whisper-1"));
  await expect
    .poll(async () => (await api.getModelSlots()).advanced, { timeout: 15_000 })
    .toEqual({ transcription: { model: { vendor: "openai", model: "whisper-1" } } });

  openChat();
  b.waitFor(`!!${button("Dictate")}`);
}, 180_000);

it("writes the words after the text of the User, and never sends them", async () => {
  await answerWith({ reply: [{ type: "text", text: WORDS }] });
  b.typeInComposer("Hello.");
  click(button("Dictate"));
  b.waitFor(`document.querySelector('[data-state="recording"] [role="timer"]')?.textContent === "0:02"`);
  expect(b.js<string>("document.body.innerText")).toContain("OpenAI gets your recording. Duck Bot does not store it.");
  expect(b.js<boolean>(`!${button("Send")}`)).toBe(true);
  click(button("Write my words"));
  b.waitFor(`${composerText} === "Hello. ${WORDS}" && !!${button("Send")}`);
  expect(await api.listMessages(COS)).toEqual([]);
  expect(await voiceCalls()).toBe(1);
  expect(b.js<number>(KEPT)).toBe(0);
  const { rows } = (await api.getUsage()).bots;
  expect(rows.filter((r) => r.vendor === "openai")).toHaveLength(1);

  b.clickButton("Send");
  await expect
    .poll(async () => JSON.stringify(await api.listMessages(COS)), { timeout: 30_000 })
    .toContain(`Hello. ${WORDS}`);
}, 120_000);

it("holds the words for the draft while the User edits a sent message", async () => {
  await answerWith({ error: { status: 500, message: "Injected failure" } });
  openChat();
  b.waitFor(`!!${button("Dictate")}`);
  speak();
  b.waitFor(`!!${button("Try again")}`);
  b.messageAction("user", "Edit");
  b.waitFor(`${composerText} === "Hello. ${WORDS}"`);
  await answerWith({ reply: [{ type: "text", text: "For the draft" }] });
  click(button("Try again"));
  b.waitFor(`!${button("Try again")} && !!${button("Send")}`);
  expect(b.js<string>(composerText)).toBe(`Hello. ${WORDS}`);
  b.messageAction("user", "Edit");
  b.waitFor(`${composerText} === "For the draft"`);
  b.clickButton("Send");
  await expect
    .poll(async () => JSON.stringify(await api.listMessages(COS)), { timeout: 30_000 })
    .toContain("For the draft");
}, 120_000);

it("keeps a failed recording over a reload, and `Try again` uses it", async () => {
  await answerWith({ error: { status: 500, message: "Injected failure" } });
  const before = await voiceCalls();
  openChat();
  b.waitFor(`!!${button("Dictate")}`);
  speak();
  b.waitText("The recording is kept on this device.");
  expect(await voiceCalls()).toBe(before + 1);

  openChat();
  b.waitFor(`!!${button("Try again")}`);
  expect(b.js<number>(KEPT)).toBe(1);
  expect(await voiceCalls()).toBe(before + 1);
  await answerWith({ reply: [{ type: "text", text: "Second try" }] });
  click(button("Try again"));
  b.waitFor(`${composerText} === "Second try"`);
  expect(await voiceCalls()).toBe(before + 2);
  expect(b.js<number>(KEPT)).toBe(0);
}, 120_000);

it("shows one line for a blocked microphone", () => {
  b.js(`(navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")), true)`);
  click(button("Dictate"));
  b.waitText("Allow it for this page in the browser settings.");
  click(button("Close"));
  b.waitFor(`${composerText} === "Second try"`);
});

it("one Bot has its own Transcription Model, and `None` hides its microphone", async () => {
  const choose = async (label: string, saved: object | null) => {
    b.open(`${servers.webUrl}/chat/${COS}?panel=profile&view=models`);
    b.waitFor(`!!${trigger("Transcription model")}`, 60_000);
    click(trigger("Transcription model"));
    click(row(label));
    await expect
      .poll(async () => (await api.getBotSettings(COS)).brain.advanced, { timeout: 15_000 })
      .toEqual({ transcription: saved });
  };
  await choose("gpt-4o-transcribe", { model: { vendor: "openai", model: "gpt-4o-transcribe" } });
  openChat();
  b.waitFor(`!!${button("Dictate")}`);
  await choose("None", null);
  openChat();
  b.waitFor(`!!${button("Send")}`);
  expect(b.js<boolean>(`!${button("Dictate")}`)).toBe(true);
  await api.setBotBrain(COS, { advanced: { transcription: "default" } });
}, 180_000);

it("refuses the audio of another User, another format, and more than 25 MB", async () => {
  const audio = new Blob(["voice"], { type: "audio/webm" });
  await expect(api.transcribe("not-my-bot", audio)).rejects.toMatchObject({ status: 404 });
  await expect(api.transcribe(COS, new Blob(["<p>"], { type: "text/html" }))).rejects.toMatchObject({ status: 400 });
  const large = new Blob([new Uint8Array(25_000_001)], { type: "audio/webm" });
  await expect(api.transcribe(COS, large)).rejects.toMatchObject({
    status: 400,
    message: "The recording is above 25 MB.",
  });
  const anonymous = await fetch(`${servers.webUrl}/api/bots/${COS}/transcriptions`, {
    method: "POST",
    headers: { "content-type": "audio/webm", origin: servers.webUrl },
    body: "voice",
  });
  expect(anonymous.status).toBe(401);
}, 60_000);

it("sends no key to the client, and logs no words", () => {
  expect(traffic.length).toBeGreaterThan(10);
  expect(traffic.join("\n")).not.toContain(KEY);
  expect(servers.logs()).not.toContain(KEY);
  expect(servers.logs()).not.toContain(WORDS);
  expect(servers.logs()).not.toContain("Second try");
});
