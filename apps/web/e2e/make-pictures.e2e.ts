import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS, type PictureView } from "@duckbot/domain";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * A Bot makes and edits pictures (M37-6). `emulate` is OpenAI. A small proxy before it records the requests, holds them,
 * and has the picture APIs of Google (Interactions) and OpenRouter (Images), which `emulate` does not have.
 */

const COS = "chief-of-staff";
const KEYS = {
  openai: "sample-openai-key-0220",
  google: "sample-google-key-0220",
  openrouter: "sample-openrouter-key-0220",
};
const SHOTS = process.env["PICTURES_SHOTS"];
const PROMPT = "A yellow duck on a lake";
const email = `make-pictures-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const [WEB, EMULATE, FAKE, PROXY] = [3232, 4232, 4332, 4432];
/** A PNG of 1 × 1 pixel. */
const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let servers: Servers;
let b: Browser;
let api: ApiClient;
const traffic: string[] = [];
const vendorCalls: { path: string; key: string | null; type: string; body: string }[] = [];
/** Each picture request waits for `release()` while this is true. */
let hold = false;
let release = () => {};
/** The answer for the next request in the place of a picture. */
let instead: (() => Response) | null = null;

async function vendorProxy(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  if (pathname === "/v1/images/models")
    return Response.json({
      data: [
        {
          id: "sample/image-painter",
          supported_parameters: {
            resolution: { type: "enum", values: ["1K", "2K"] },
            aspect_ratio: { type: "enum", values: ["1:1", "16:9"] },
            input_references: { type: "range", min: 0, max: 4 },
          },
        },
      ],
    });
  const body = request.method === "GET" ? undefined : Buffer.from(await request.arrayBuffer());
  const picture = /\/(images(\/\w+)?|interactions)$/.test(pathname);
  if (picture) {
    vendorCalls.push({
      path: pathname,
      key: request.headers.get("x-goog-api-key") ?? request.headers.get("authorization"),
      type: request.headers.get("content-type") ?? "",
      body: body!.toString("latin1"),
    });
    if (hold) await new Promise<void>((done) => (release = done));
    const answer = instead?.();
    instead = null;
    if (answer) return answer;
  }
  if (pathname === "/v1/interactions")
    return Response.json({
      status: "completed",
      steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: DOT }] }],
      usage: { total_input_tokens: 8, total_output_tokens: 80 },
    });
  if (pathname === "/v1/images")
    return Response.json({ data: [{ b64_json: DOT }], usage: { prompt_tokens: 9, completion_tokens: 90 } });
  const headers = new Headers();
  for (const name of ["content-type", "accept", "authorization"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const res = await fetch(`${servers.emulateUrl}${pathname}${search}`, { method: request.method, headers, body });
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
  });
}

const PICKER = `document.querySelector('[data-slot="popover-content"][data-open]')`;
/** The pictures of the last answer. */
const ANSWER = `[...document.querySelectorAll('[data-slot="chat-pictures"]')].at(-1)`;
const button = (name: string) =>
  `[...document.querySelectorAll("button")].findLast((e) => __visible(e) && __name(e) === "${name}")`;
const trigger = (title: string) =>
  `[...document.querySelectorAll("button")].find((e) => __visible(e) && e.textContent.startsWith("${title}"))`;
const radio = (group: string, name: string) =>
  `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="${group}"] [role="radio"]') ?? [])].find((e) => __name(e).startsWith("${name}"))`;
/** The proxy is in this process, and a browser command blocks it. So wait here between the commands. */
const until = (expression: string, timeout = 30_000) =>
  expect.poll(() => b.js<boolean>(`!!(${expression})`), { timeout, interval: 400 }).toBe(true);
const click = (element: string) => until(`(() => { const e = ${element}; e?.click(); return !!e; })()`);
const says = (text: string) => until(`document.querySelector("main").innerText.includes(${JSON.stringify(text)})`);
const calls = (count: number) => expect.poll(() => vendorCalls.length, { timeout: 30_000 }).toBe(count);

/** The Echo Model calls the tool with this input. */
const ask = (input: object) => {
  b.typeInComposer(`/tool make_pictures ${JSON.stringify(input)}`);
  b.press("Enter");
};
const lastPictures = async (): Promise<PictureView[]> => {
  const turns = [...(await api.listTurns(COS))].sort((x, y) => x.startedAt.localeCompare(y.startedAt));
  return turns.at(-1)?.pictures ?? [];
};
const states = (...expected: PictureView["state"][]) =>
  expect.poll(async () => (await lastPictures()).map((p) => p.state), { timeout: 30_000 }).toEqual(expected);
const openChat = async () => {
  b.open(`${servers.webUrl}/chat/${COS}`);
  await until(`document.querySelector('[data-slot="composer"] [contenteditable]')`, 60_000);
};

beforeAll(async () => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({
    webPort: WEB,
    emulatePort: EMULATE,
    fakePort: FAKE,
    emulate: true,
    env: { MODEL_BASE_URL: `http://localhost:${PROXY}/v1` },
    extraServers: [{ port: PROXY!, handle: vendorProxy }],
  });
  b = openBrowser(`make-pictures-${process.pid}`);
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
  for (const [vendor, name, model] of [
    ["openai", "OPENAI_API_KEY", "gpt-image-2.6-sunburst"],
    ["google", "GOOGLE_API_KEY", "gemini-3-pro-image"],
    ["openrouter", "OPENROUTER_API_KEY", "sample/image-painter"],
  ] as const) {
    await api.saveSecret({ name, kind: "model-key", vendor, binding: MODEL_KEY_BINDINGS[vendor], value: KEYS[vendor] });
    await api.updateVendor(vendor, { models: [{ id: model, enabled: true }] });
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

it("asks for an Image Model without a request, and saves its quality and shape", async () => {
  await openChat();
  ask({ prompt: PROMPT });
  await says("Choose an image Model first");
  if (SHOTS) b.screenshot(join(SHOTS, "no-model.png"));
  await click(button("Choose Model"));
  await until(`new URLSearchParams(location.search).get("settings") === "models"`);
  await openChat();
  await click(button("Not now"));
  await until(`!document.querySelector("main").innerText.includes("Choose an image Model first")`);
  expect(vendorCalls).toEqual([]);

  b.open(`${servers.webUrl}/chat/${COS}?settings=models&show=advanced`);
  await until(trigger("Image model"), 60_000);
  await click(trigger("Image model"));
  await click(radio("Providers", "OpenAI"));
  await click(
    `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="Image model"] [role="radio"]') ?? [])].find((e) => /sunburst/i.test(e.textContent))`,
  );
  await click(radio("Quality", "High"));
  await click(radio("Shape", "3:2"));
  if (SHOTS) b.screenshot(join(SHOTS, "settings.png"));
  await expect
    .poll(async () => (await api.getModelSlots()).advanced, { timeout: 15_000 })
    .toEqual({
      image: { model: { vendor: "openai", model: "gpt-image-2.6-sunburst" }, quality: "high", shape: "3:2" },
    });
}, 240_000);

const FRAME = `${ANSWER}?.querySelector('[data-slot="chat-picture"] > div')`;
const box = () =>
  b.js<number[]>(
    `(() => { const r = ${FRAME}.getBoundingClientRect(); const f = ${ANSWER}.getBoundingClientRect(); return [r.width, r.height, f.width, f.height].map(Math.round); })()`,
  );

it("makes a picture in a frame that keeps its size, and saves it", async () => {
  await openChat();
  hold = true;
  ask({ prompt: PROMPT });
  await until(`${ANSWER}?.innerText.includes("Making the image…")`);
  await until(`${ANSWER}.innerText.includes("OpenAI gets your description.")`);
  await calls(1);
  const empty = box();
  expect(empty.slice(0, 2)).toEqual([360, 240]);
  if (SHOTS) b.screenshot(join(SHOTS, "making.png"));
  hold = false;
  release();
  await until(`${ANSWER}?.querySelector("img")?.naturalWidth > 0`);
  expect(box()).toEqual(empty);
  if (SHOTS) b.screenshot(join(SHOTS, "ready.png"));
  expect(vendorCalls[0]).toMatchObject({ path: "/v1/images/generations", key: `Bearer ${KEYS.openai}` });
  expect(JSON.parse(vendorCalls[0]!.body)).toMatchObject({
    model: "gpt-image-2.6-sunburst",
    prompt: PROMPT,
    quality: "high",
    size: "1536x1024",
  });

  const [picture] = await lastPictures();
  expect(picture!.file).toMatchObject({ width: 1536, height: 1024, mime: "image/png" });
  expect((await api.chatFile(COS, picture!.file!.id)).size).toBe(picture!.file!.size);
  // `Download` makes the browser save the file with its name.
  b.js(
    `(HTMLAnchorElement.prototype.click = function () { window.saved = [this.download, this.href.slice(0, 5)]; }, true)`,
  );
  await click(button("Download: Picture"));
  expect(b.js("window.saved")).toEqual([picture!.file!.name, "blob:"]);
  expect(b.js(`!!${button("Copy: Picture")}`)).toBe(true);

  // `Make again` is one new call in the same frame. A second press does nothing.
  hold = true;
  b.js(`(() => { const e = ${button("Make again: Picture")}; e.click(); e.click(); return true; })()`);
  await until(button("Stop: Picture"));
  await calls(2);
  expect(box()).toEqual(empty);
  hold = false;
  release();
  await until(`${button("Make again: Picture")} && ${ANSWER}.querySelector("img")?.naturalWidth > 0`);
  expect(box()).toEqual(empty);
  const [again] = await lastPictures();
  expect([again!.id, again!.attempt]).toEqual([picture!.id, 2]);
  expect(vendorCalls).toHaveLength(2);
}, 180_000);

it("edits a picture of this chat only", async () => {
  const [picture] = await lastPictures();
  ask({ prompt: "Make the duck blue", edit: picture!.id });
  await until(
    `${ANSWER}?.innerText.includes("OpenAI got your picture.") && document.querySelectorAll('[data-slot="chat-pictures"]').length === 2`,
  );
  await states("ready");
  expect(vendorCalls).toHaveLength(3);
  expect(vendorCalls[2]).toMatchObject({
    path: "/v1/images/edits",
    type: expect.stringContaining("multipart/form-data"),
  });
  expect(vendorCalls[2]!.body).toContain("Make the duck blue");
  expect(vendorCalls[2]!.body).toContain("PNG");

  // The other Bot has a different conversation.
  const bot = await api.createBot({ name: "Research Bot" });
  b.open(`${servers.webUrl}/chat/${bot.slug}`);
  await until(`document.querySelector('[data-slot="composer"] [contenteditable]')`, 60_000);
  ask({ prompt: "Make it green", edit: picture!.id });
  await says("This conversation has no picture with this ID.");
  expect(vendorCalls).toHaveLength(3);
}, 180_000);

it("offers `Try again` after a failure, and not after a refusal", async () => {
  await openChat();
  instead = () => Response.json({ error: { message: "Injected failure" } }, { status: 500 });
  ask({ prompt: "A red boat" });
  await says("The image was not made");
  await says("The service did not answer.");
  if (SHOTS) b.screenshot(join(SHOTS, "failed.png"));
  expect(vendorCalls).toHaveLength(4);
  await click(button("Try again"));
  await states("ready");
  expect(vendorCalls).toHaveLength(5);
  await until(`!document.querySelector("main").innerText.includes("The image was not made")`);

  instead = () =>
    Response.json(
      {
        error: {
          code: "moderation_blocked",
          message: "Private text of the vendor",
          moderation_details: { categories: ["violence"] },
        },
      },
      { status: 400 },
    );
  ask({ prompt: "A bad picture" });
  await says("This image can’t be made");
  await says("OpenAI declined it: violence. Change the description and send it again.");
  if (SHOTS) b.screenshot(join(SHOTS, "refused.png"));
  expect(b.js(`!!${button("Try again")}`)).toBe(false);
  expect(b.js<string>(`document.querySelector("main").innerText`)).not.toContain("Private text of the vendor");
  expect(vendorCalls).toHaveLength(6);
}, 180_000);

it("makes four pictures with Google, and one with OpenRouter, for the Bot that has these Models", async () => {
  const google = { model: { vendor: "google", model: "gemini-3-pro-image" }, quality: "2K", shape: "16:9" } as const;
  await api.setBotBrain(COS, { advanced: { image: google } });
  ask({ prompt: PROMPT, count: 4 });
  await until(`${ANSWER}?.querySelectorAll("img").length === 4`);
  if (SHOTS) b.screenshot(join(SHOTS, "four.png"));
  const [width, height] = b.js<[number, number]>("[innerWidth,innerHeight]");
  try {
    b.viewport(390, 844);
    b.waitFor("innerWidth === 390");
    const positions = b.js<number[][]>(
      `[...${ANSWER}.querySelectorAll('[data-slot="chat-picture"]')].map(e => [e.offsetLeft, e.offsetTop])`,
    );
    expect(positions[0]![1]).toBe(positions[1]![1]);
    expect(positions[0]![0]).toBe(positions[2]![0]);
    expect(positions[2]![1]).toBe(positions[3]![1]);
    expect(positions[2]![1]).toBeGreaterThan(positions[0]![1]!);
  } finally {
    b.viewport(width, height);
  }
  expect(vendorCalls).toHaveLength(10);
  expect(vendorCalls[9]).toMatchObject({ path: "/v1/interactions", key: KEYS.google });
  expect(JSON.parse(vendorCalls[9]!.body)).toMatchObject({
    input: PROMPT,
    response_format: { type: "image", aspect_ratio: "16:9", image_size: "2K" },
    store: false,
  });
  expect(b.js<string>(`${ANSWER}.innerText`)).toContain("Made with Google");

  const openrouter = { model: { vendor: "openrouter", model: "sample/image-painter" }, quality: "2K" } as const;
  await api.setBotBrain(COS, { advanced: { image: openrouter } });
  ask({ prompt: PROMPT });
  await until(`${ANSWER}?.innerText.includes("Made with OpenRouter")`);
  expect(vendorCalls).toHaveLength(11);
  expect(vendorCalls[10]).toMatchObject({ path: "/v1/images", key: `Bearer ${KEYS.openrouter}` });
  expect(JSON.parse(vendorCalls[10]!.body)).toEqual({
    model: "sample/image-painter",
    prompt: PROMPT,
    resolution: "2K",
  });

  const { rows } = (await api.getUsage()).bots;
  expect(rows.map((r) => r.vendor)).toEqual(expect.arrayContaining(["openai", "google", "openrouter"]));
}, 180_000);

it("sends no key to the client, and logs no key and no description", () => {
  expect(traffic.length).toBeGreaterThan(10);
  for (const key of Object.values(KEYS)) {
    expect(traffic.join("\n")).not.toContain(key);
    expect(servers.logs()).not.toContain(key);
  }
  expect(servers.logs()).not.toContain("yellow duck");
  expect(servers.logs()).not.toContain("Private text of the vendor");
});
