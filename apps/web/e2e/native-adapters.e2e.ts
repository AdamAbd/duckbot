import { createApiClient, type ApiClient } from "@duckbot/data";
import {
  MODEL_KEY_BINDINGS,
  MODEL_KEY_NAMES,
  slotEffort,
  type Effort,
  type ModelRef,
  type SlotAssignment,
  type TurnState,
} from "@duckbot/domain";
import { strictVendors } from "@duckbot/harness/testing";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import WebSocket from "ws";
import { startServers, type StartServersOptions } from "./servers";

/**
 * Effort in the request to the Model (EG-11, Effort-3), headless. First with `MODEL_BASE_URL`, as in development: a
 * proxy before `emulate` reads each request body. Then with `AI_GATEWAY_URL`, as in production: strict local copies of
 * the vendors answer on the paths that AI Gateway documents (Effort-4). No live vendor is called.
 */

const BOT = "chief-of-staff";
const VENDORS = ["openai", "anthropic", "google", "openrouter", "vercel-ai-gateway"] as const;
const GEMINI = { vendor: "google", model: "gemini-3-flash" } as const;
const ROUTER = { vendor: "openrouter", model: "anthropic/claude-sonnet-5.5" } as const;
const LUNA = { vendor: "openai", model: "gpt-6-luna" } as const;
const CLAUDE = { vendor: "anthropic", model: "claude-sonnet-5-5" } as const;
const sampleKey = (vendor: string) => `sample-${vendor}-key-0201`;

/** A server with one new User who has a key for each vendor. */
async function start(options: StartServersOptions) {
  const servers = await startServers(options);
  let token: string | null = null;
  const api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({
    name: "E2E",
    email: `native-${crypto.randomUUID()}@example.test`,
    password: "password-e2e-1",
  });
  for (const vendor of VENDORS)
    await api.saveSecret({
      name: MODEL_KEY_NAMES[vendor],
      kind: "model-key",
      vendor,
      binding: MODEL_KEY_BINDINGS[vendor],
      value: sampleKey(vendor),
    });
  await api.updatePolicy(BOT, { preset: "ask-for-changes" });
  const { ticket } = await api.wsTicket(BOT);
  const socket = new WebSocket(api.chatSocketUrl(BOT, ticket));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => resolve());
    socket.on("error", reject);
  });
  return { servers, api, socket };
}

const slot = (model: ModelRef, effort: Effort): SlotAssignment => ({ model, ...slotEffort(effort) });

/** Send one message and wait for one of these states. */
async function send(
  api: ApiClient,
  socket: WebSocket,
  text: string,
  states: TurnState["status"][] = ["done", "failed"],
) {
  const runId = `run_${crypto.randomUUID()}`;
  const message = { id: `msg_${runId}`, role: "user", content: text, parts: [{ type: "text", content: text }] };
  socket.send(
    JSON.stringify({
      threadId: "main",
      runId,
      messages: [message],
      tools: [],
      context: [],
      state: {},
      forwardedProps: {},
    }),
  );
  let turn: TurnState | undefined;
  await expect
    .poll(
      async () => {
        turn = (await api.listTurns(BOT)).find((t) => t.runId === runId);
        return states.includes(turn?.status as TurnState["status"]);
      },
      { timeout: 40_000, interval: 200 },
    )
    .toBe(true);
  return turn!;
}

const lastReply = async (api: ApiClient) =>
  (await api.listMessages(BOT))
    .filter((m) => m.role === "assistant")
    .at(-1)!
    .parts.flatMap((p) => (p.type === "text" ? [p.content] : []))
    .join("");

describe("with MODEL_BASE_URL", () => {
  const [WEB, EMULATE, FAKE, PROXY] = [3241, 4241, 4341, 4441];
  const bodies: Array<Record<string, unknown>> = [];
  const refused: string[] = [];
  let s: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    s = await start({
      webPort: WEB,
      emulatePort: EMULATE,
      fakePort: FAKE,
      emulate: true,
      env: { MODEL_BASE_URL: `http://localhost:${PROXY}/v1` },
      extraServers: [
        {
          port: PROXY,
          handle: async (request) => {
            const { pathname } = new URL(request.url);
            const body = await request.text();
            const res = await fetch(`${s.servers.emulateUrl}${pathname}`, {
              method: request.method,
              headers: {
                "content-type": "application/json",
                authorization: request.headers.get("authorization") ?? "",
              },
              body,
            });
            if (pathname.endsWith("/chat/completions")) {
              bodies.push(JSON.parse(body) as Record<string, unknown>);
              if (!res.ok) refused.push(await res.clone().text());
            }
            const type = res.headers.get("content-type") ?? "application/json";
            return new Response(await res.arrayBuffer(), { status: res.status, headers: { "content-type": type } });
          },
        },
      ],
    });
  }, 240_000);
  afterAll(() => {
    s?.socket.close();
    s?.servers.stop();
  });

  it.each<[ModelRef, Effort, Record<string, unknown>]>([
    [{ vendor: "openai", model: "gpt-5-mini" }, "low", { reasoning_effort: "low" }],
    [{ vendor: "vercel-ai-gateway", model: "openai/gpt-5-mini" }, "high", { reasoning_effort: "high" }],
    [GEMINI, "medium", { reasoning_effort: "medium" }],
    [ROUTER, "low", { reasoning: { effort: "low" } }],
    // `max` is not a level of this Model.
    [{ vendor: "openai", model: "gpt-5-mini" }, "max", { reasoning_effort: "high" }],
  ])("sends the Effort of %o at %s to the local emulator (EG-11)", async (model, effort, fields) => {
    await s.api.setModelSlots({ main: slot(model, effort), background: null, backup: null });
    bodies.length = 0;
    const { status } = await send(s.api, s.socket, "Hello duck");
    expect({ status, refused }).toEqual({ status: "done", refused: [] });
    expect(bodies[0]).toMatchObject({ model: model.model, stream: true, ...fields });
  });
});

describe("with AI Gateway", () => {
  const PORT = 4442;
  const TOKEN = "sample-gateway-token-0265";
  const vendors = strictVendors([], { gatewayToken: TOKEN });
  const model = (body: Record<string, any>, url: string) => (body.model as string) ?? /models\/([^:]+):/.exec(url)?.[1];
  const sent = () => vendors.calls.map((c) => model(c.body, c.url));
  const ask = { calls: [{ name: "echo_send", input: { to: "sam@example.org", text: "lunch?" } }] };
  let s: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    s = await start({
      webPort: 3242,
      emulatePort: 4242,
      fakePort: 4342,
      env: { MODEL_BASE_URL: "", AI_GATEWAY_URL: `http://localhost:${PORT}/v1/acc/gw`, AI_GATEWAY_TOKEN: TOKEN },
      extraServers: [{ port: PORT, handle: vendors.handle }],
    });
  }, 240_000);
  afterAll(() => {
    s?.socket.close();
    s?.servers.stop();
  });

  it("sends a saved Extra and Fast to the vendor (M36-2)", async () => {
    for (const [model, fields] of [
      [LUNA, { service_tier: "fast", reasoning: { effort: "xhigh" } }],
      [
        { vendor: "anthropic", model: "claude-opus-5-5" },
        { speed: "fast", output_config: { effort: "xhigh" } },
      ],
    ] as const) {
      const main: SlotAssignment = { ...slot(model, "extra"), speed: "fast" };
      expect((await s.api.setModelSlots({ main, background: null, backup: null })).main).toEqual(main);
      vendors.calls.length = 0;
      const { status } = await send(s.api, s.socket, "Hello duck");
      expect({ status, refused: vendors.refusals() }).toEqual({ status: "done", refused: [] });
      expect(vendors.calls[0]!.body).toMatchObject({ model: model.model, ...fields });
    }
  });

  it.each([
    [
      GEMINI,
      "/google-ai-studio/v1beta/models/gemini-3-flash:streamGenerateContent",
      "x-goog-api-key",
      { generationConfig: { thinkingConfig: { thinkingLevel: "HIGH" } } },
    ],
    [ROUTER, "/openrouter/chat/completions", "authorization", { reasoning: { effort: "high" } }],
    [
      { vendor: "openai", model: "gpt-5-mini" },
      "/openai/chat/completions",
      "authorization",
      { model: "gpt-5-mini", reasoning_effort: "high" },
    ],
    [LUNA, "/openai/responses", "authorization", { model: LUNA.model, reasoning: { effort: "high" } }],
    [CLAUDE, "/anthropic/v1/messages", "x-api-key", { output_config: { effort: "high" } }],
  ] as const)("runs a tool after an Approval with Effort at %o", async (main, path, header, fields) => {
    await s.api.setModelSlots({ main: slot(main, "high"), background: null, backup: null });
    vendors.calls.length = 0;
    vendors.answers.push({ calls: [{ name: "echo_read", input: { q: "duck" } }] }, ask, { text: "It is sent." });
    await send(s.api, s.socket, "Ask Sam for lunch", ["waiting", "failed"]);
    const [approval] = await s.api.listApprovals(BOT, "pending");
    await s.api.resolveApproval(BOT, approval!.id, { approved: true });
    await expect.poll(() => lastReply(s.api), { timeout: 40_000 }).toBe("It is sent.");

    expect(vendors.refusals()).toEqual([]);
    expect(vendors.calls).toHaveLength(3);
    for (const { url, headers, body } of vendors.calls) {
      expect(new URL(url).pathname).toBe(`/v1/acc/gw${path}`);
      expect(headers.get(header)).toBe((header === "authorization" ? "Bearer " : "") + sampleKey(main.vendor));
      expect(headers.get("cf-aig-collect-log-payload")).toBe("false");
      expect(headers.get("cf-aig-authorization")).toBe(`Bearer ${TOKEN}`);
      expect(body).toMatchObject(fields);
    }
  });

  it.each([
    [GEMINI, ROUTER],
    [ROUTER, GEMINI],
    [LUNA, CLAUDE],
    [CLAUDE, LUNA],
  ] as const)("goes to %o and then to the Backup Model %o", async (main, backup) => {
    await s.api.setModelSlots({ main: slot(main, "low"), background: null, backup: slot(backup, "low") });
    vendors.calls.length = 0;
    // The SDKs of OpenAI and Anthropic send a failed request two more times.
    const tries = Array.from({ length: main === LUNA || main === CLAUDE ? 3 : 1 }, () => main.model);
    vendors.answers.push(...tries.map(() => ({ status: 503, body: { error: { code: 503, message: "Try later" } } })), {
      text: "Backup here",
    });
    const turn = await send(s.api, s.socket, "Are you there?");
    expect(turn.status).toBe("done");
    expect(turn.steps.map((step) => step.kind)).toContain("failover");
    expect(await lastReply(s.api)).toBe("Backup here");
    expect(sent()).toEqual([...tries, backup.model]);
    expect(vendors.refusals()).toEqual([]);
  });
});
