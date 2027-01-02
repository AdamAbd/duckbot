import { liveCall } from "./live-call";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { ECHO_MODEL_ID, MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

const COS = "chief-of-staff";
const KEY = "sample-openai-key-0213";
const email = `live-call-${Date.now()}@example.com`;
const password = "password-e2e-1234";
let servers: Servers;
let b: Browser;
let api: ApiClient;
/** Each answer of the server to this client. */
const traffic: string[] = [];

beforeAll(async () => {
  servers = await startServers({
    webPort: 3250,
    fakePort: 4350,
    env: { MODEL_BASE_URL: "http://localhost:4450/v1" },
    extraServers: [
      {
        port: 4450,
        handle: async (request) => {
          if (
            new URL(request.url).pathname !== "/v1/realtime/client_secrets" ||
            request.headers.get("authorization") !== "Bearer " + KEY
          )
            return new Response(null, { status: 403 });
          return Response.json({
            value: "ek_fake",
            expires_at: Math.floor(Date.now() / 1000) + 300,
            privateField: KEY,
          });
        },
      },
    ],
  });
  b = openBrowser(`live-call-${process.pid}`);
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

it("only offers a Live Call with a Realtime Model and saves the words", async () => {
  const chat = servers.webUrl + "/chat/" + COS;
  b.open(chat);
  b.waitFor('!!document.querySelector(`button[aria-label="Send"]`)', 60000);
  expect(b.js('document.body.innerHTML.includes("Start a Live Call")')).toBe(false);
  await liveCall(b, api, chat, "web");
  expect(traffic.join()).not.toContain(KEY);
}, 420000);
