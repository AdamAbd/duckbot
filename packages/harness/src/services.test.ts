import { NEW_BOT_POLICY } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import {
  ComposioClient,
  isAppToolAllowed,
  signWebhook,
  verifyComposioWebhook,
  WebhookVerificationError,
  parseSearch,
} from "./apps/composio";
import { appTools, type AppClassStore, type HubPort } from "./tools/builtin";
import { McpClient } from "./mcp/client";
import { withSlotModels } from "./hub/vendor-models";
import { buildSkillReview, skillInvocation } from "./skills/github";
import { createFakeServices, FAKE_SKILL_SHA } from "./testing/fake-services";
import { InfisicalClient } from "./vault/infisical";

const BASE = "http://fake.test";

describe("Composio client (fake)", () => {
  it("creates a session, searches, classifies, links, and executes", async () => {
    const fake = createFakeServices();
    const c = new ComposioClient({ apiKey: "ck_test_123456", baseUrl: BASE, fetch: fake.fetch });
    const session = await c.createSession("u1", { disableDestructive: true, toolkits: ["gmail"] });
    expect(fake.state.composioSessions[0]?.body).toMatchObject({
      user_id: "u1",
      tags: { disable: ["destructiveHint"] },
      toolkits: { enable: ["gmail"] },
    });
    const tools = await c.searchTools(session, "read email");
    const classOf = Object.fromEntries(tools.map((t) => [t.slug, t.actionClass]));
    expect(classOf).toMatchObject({
      GMAIL_FETCH_EMAILS: "read",
      GMAIL_SEND_EMAIL: "send",
      GMAIL_DELETE_MESSAGE: "destructive",
    });
    const link = await c.link(session, "gmail");
    expect(link.redirectUrl).toContain("gmail");
    await expect(c.executeTool(session, "GMAIL_FETCH_EMAILS", {})).rejects.toThrow(/No connected account/);
    fake.state.connected.set("gmail", "ca_gmail");
    expect(await c.connectedToolkits(session)).toEqual({
      connected: [{ toolkit: "gmail", connectedAccountId: "ca_gmail" }],
      complete: true,
    });
    expect(await c.executeTool(session, "GMAIL_FETCH_EMAILS", {})).toMatchObject({ messages: expect.any(Array) });
    await c.deleteConnectedAccount("ca_gmail");
    expect(fake.state.connected.size).toBe(0);
  });

  it("enforces toolkit allowlist case-insensitively and scopes find_app_tools description", () => {
    expect(isAppToolAllowed("GMAIL_FETCH_EMAILS", ["gmail"])).toBe(true);
    expect(isAppToolAllowed("GMAIL_FETCH_EMAILS", ["Gmail"])).toBe(true);
    expect(isAppToolAllowed("ZOHODESK_LIST_TICKETS", ["gmail", "googlecalendar"])).toBe(false);
    expect(isAppToolAllowed("GMAIL_FETCH_EMAILS", [])).toBe(false);
    expect(isAppToolAllowed("ZOHODESK_LIST_TICKETS", undefined)).toBe(true);

    const hub = {} as HubPort;
    const classes: AppClassStore = { get: () => null, put: () => undefined };
    const scoped = appTools(hub, classes, { toolkits: ["gmail", "linear"] }, NEW_BOT_POLICY, {
      connectedApps: ["Gmail", "Linear"],
    });
    const findScoped = scoped.find((t) => t.name === "find_app_tools")!;
    expect(findScoped.description).toContain("Gmail, Linear");
    expect(findScoped.description).not.toContain("Calendar");

    const generic = appTools(hub, classes, {}, NEW_BOT_POLICY);
    const findGeneric = generic.find((t) => t.name === "find_app_tools")!;
    expect(findGeneric.description).toMatch(/^Search the User's connected Apps for tools\. Returns slugs/);
  });
});

describe("Action Class of found App tools (#187)", () => {
  const found = (data: unknown, toolkits?: string[]) =>
    Object.fromEntries(parseSearch(data, toolkits).map((m) => [m.slug, m.actionClass]));

  it("uses the App of the vendor or the connected App, and the tags", () => {
    const data = {
      results: [{ related_tool_slugs: ["ONE_DRIVE_GET_ITEM", "OTHER_GET_ITEM"] }],
      tool_schemas: {
        HLR_LOOKUP_PAUSE_BATCH: { toolkit: "hlr_lookup" },
        GOOGLEBIGQUERY_APPROVE_QUERY_TEMPLATE: { toolkit: "googlebigquery" },
        GITHUB_LIST_ISSUES: { toolkit: "github" },
        SHOPIFY_RETRIEVE_SHOP: { toolkit: "shopify", tags: ["readOnlyHint"] },
      },
    };
    expect(found(data, ["one_drive"])).toEqual({
      ONE_DRIVE_GET_ITEM: "read",
      OTHER_GET_ITEM: "destructive",
      HLR_LOOKUP_PAUSE_BATCH: "destructive",
      GOOGLEBIGQUERY_APPROVE_QUERY_TEMPLATE: "destructive",
      GITHUB_LIST_ISSUES: "read",
      SHOPIFY_RETRIEVE_SHOP: "read",
    });
  });
});

describe("Composio Trigger webhook signature", () => {
  const secret = "whsec_" + btoa("0123456789abcdef0123456789abcdef");
  const body = JSON.stringify({
    id: "evt_1",
    type: "composio.trigger.message",
    timestamp: "x",
    metadata: { trigger_slug: "GMAIL_NEW_GMAIL_MESSAGE" },
    data: {},
  });

  it("accepts a valid signature and rejects tampering and old timestamps", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await signWebhook(secret, "msg_1", ts, body);
    const headers = new Headers({
      "webhook-id": "msg_1",
      "webhook-timestamp": ts,
      "webhook-signature": `v1,bogus ${sig}`,
    });
    await expect(verifyComposioWebhook(secret, headers, body)).resolves.toBeUndefined();
    await expect(verifyComposioWebhook(secret, headers, body.replace("evt_1", "evt_2"))).rejects.toBeInstanceOf(
      WebhookVerificationError,
    );
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    const oldSig = await signWebhook(secret, "msg_1", old, body);
    const oldHeaders = new Headers({ "webhook-id": "msg_1", "webhook-timestamp": old, "webhook-signature": oldSig });
    await expect(verifyComposioWebhook(secret, oldHeaders, body)).rejects.toThrow(/tolerance/);
    await expect(verifyComposioWebhook(secret, new Headers(), body)).rejects.toThrow(/Missing/);
  });
});

describe("Infisical client (fake)", () => {
  const config = {
    siteUrl: "https://infisical.example",
    clientId: "fake-client-id",
    projectId: "p1",
    environment: "prod",
    secretPath: "/duckbot",
  };

  it("logs in and reads, writes, updates, and deletes Secrets", async () => {
    const fake = createFakeServices();
    const c = new InfisicalClient({ config, clientSecret: "fake-client-secret-123", fetch: fake.fetch });
    await c.setSecretValue("STRIPE_KEY", "sk_one_value");
    await c.setSecretValue("STRIPE_KEY", "sk_two_value");
    expect(await c.getSecretValue("STRIPE_KEY")).toBe("sk_two_value");
    await c.deleteSecret("STRIPE_KEY");
    await expect(c.getSecretValue("STRIPE_KEY")).rejects.toThrow(/not found/);
    expect(fake.state.infisicalLogins).toBe(1);
  });

  it("rejects wrong credentials and plain http", async () => {
    const fake = createFakeServices();
    const bad = new InfisicalClient({ config, clientSecret: "wrong-secret-value", fetch: fake.fetch });
    await expect(bad.verify()).rejects.toThrow(/login failed/);
    expect(
      () =>
        new InfisicalClient({
          config: { ...config, siteUrl: "http://infisical.example" },
          clientSecret: "x".repeat(10),
        }),
    ).toThrow(/HTTPS/);
  });

  it("stops waiting for Infisical, and does not say that the change is done", async () => {
    const silent = ((_input: RequestInfo, init?: RequestInit) =>
      new Promise((_done, fail) => {
        init!.signal!.addEventListener("abort", () => fail(init!.signal!.reason as Error));
      })) as typeof fetch;
    const c = new InfisicalClient({ config, clientSecret: "fake-client-secret-123", fetch: silent, timeoutMs: 5 });
    await expect(c.deleteSecret("STRIPE_KEY")).rejects.toThrow("did not answer");
  });

  it("creates Agent Vault sessions only for http services (never Database or SSH)", async () => {
    const fake = createFakeServices();
    const c = new InfisicalClient({ config, clientSecret: "fake-client-secret-123", fetch: fake.fetch });
    await c.setSecretValue("API_TOKEN", "tok_value_123");
    for (const type of ["database", "ssh", "postgres"]) {
      await expect(
        c.createAgentVaultSession({
          projectId: "p1",
          label: "x",
          ttlSeconds: 60,
          services: [{ type, name: "db", hostPattern: "db.internal", secretName: "API_TOKEN" }],
        }),
      ).rejects.toThrow(/not allowed/);
    }
    const s = await c.createAgentVaultSession({
      projectId: "p1",
      label: "x",
      ttlSeconds: 60,
      services: [{ type: "http", name: "api", hostPattern: "api.example.com", secretName: "API_TOKEN" }],
    });
    expect(s.sessionToken).toBe("avs_1");
  });
});

describe("MCP client (fake)", () => {
  it("works against an allowed URL", async () => {
    const fake = createFakeServices({ mcpToken: "mcp_token_123" });
    const c = new McpClient({
      url: "http://localhost:9/mcp",
      headers: { authorization: "Bearer mcp_token_123" },
      fetch: fake.fetch,
      allowInsecureLocalhost: true,
    });
    const tools = await c.listTools();
    expect(tools.map((t) => t.name)).toEqual(["lookup", "delete_record"]);
    expect(tools[0]?.annotations.readOnlyHint).toBe(true);
    expect(await c.callTool("lookup", { id: "1" })).toContain("record ok");
    expect(fake.state.mcpCalls).toEqual([{ name: "lookup", arguments: { id: "1" } }]);
    const noAuth = new McpClient({ url: "http://localhost:9/mcp", fetch: fake.fetch, allowInsecureLocalhost: true });
    await expect(noAuth.listTools()).rejects.toThrow(/sign-in/);
    expect(() => new McpClient({ url: "http://example.com/mcp" })).toThrow(/HTTPS/);
  });
});

describe("Skills review (fake GitHub)", () => {
  it("pins the commit SHA, lists every file, and marks scripts as execute", async () => {
    const fake = createFakeServices();
    const payload = await buildSkillReview(
      { source: "github", repo: "acme/skills", path: "skills/weekly-review" },
      { apiUrl: BASE, rawUrl: `${BASE}/raw`, fetch: fake.fetch },
    );
    expect(payload.review.commitSha).toBe(FAKE_SKILL_SHA);
    expect(payload.review.slug).toBe("weekly-review");
    expect(payload.review.files.map((f) => f.path).sort()).toEqual(["SKILL.md", "scripts/collect.sh"]);
    expect(payload.review.files.find((f) => f.path === "scripts/collect.sh")?.isScript).toBe(true);
    expect(payload.review.actionClasses).toEqual(expect.arrayContaining(["read", "execute"]));
    expect(Object.keys(payload.files)).toHaveLength(2);
  });

  it("refuses a folder without SKILL.md and unknown repos", async () => {
    const fake = createFakeServices();
    const opts = { apiUrl: BASE, rawUrl: `${BASE}/raw`, fetch: fake.fetch };
    await expect(buildSkillReview({ source: "github", repo: "acme/skills", path: "nothing" }, opts)).rejects.toThrow(
      /SKILL.md/,
    );
    await expect(buildSkillReview({ source: "skills.sh", repo: "acme/other", path: "" }, opts)).rejects.toThrow(
      /not found/,
    );
  });

  it("parses `/slug` invocations", () => {
    expect(skillInvocation("/weekly-review please")).toEqual({ slug: "weekly-review", rest: "please" });
    expect(skillInvocation("hello /weekly-review")).toBeNull();
    expect(skillInvocation("/Weekly-Review")).toEqual({ slug: "weekly-review", rest: "" });
  });
});

describe("vendor models (D10)", () => {
  it("lists the Model a Model Slot uses even when the vendor started with none", () => {
    const slots = {
      main: { model: { vendor: "openai" as const, model: "gpt-5.5" }, effort: "medium" as const },
      background: null,
      backup: null,
    };
    expect(withSlotModels([], "openai", slots)).toEqual([{ id: "gpt-5.5", enabled: true }]);
    expect(withSlotModels([{ id: "gpt-5.5", enabled: false }], "openai", slots)).toEqual([
      { id: "gpt-5.5", enabled: false },
    ]);
    expect(withSlotModels([], "anthropic", slots)).toEqual([]);
  });
});
