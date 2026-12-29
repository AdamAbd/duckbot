import { createHash } from "node:crypto";
import type { McpServerInfo } from "@duckbot/domain";
import { afterAll, beforeAll, describe, it } from "vite-plus/test";
import { startServers } from "../servers";
import { COS, Studio, hasText, until } from "./studio";

/** Account, Models, Apps and Vault, Bot settings, Notifications, Skills. */

let s: Studio;
const settings = (query: string) => `/chat/${COS}?settings=${query}`;
const panel = (query: string) => `/chat/${COS}?panel=${query}`;

beforeAll(async () => {
  const servers = await startServers({ webPort: 3203, emulatePort: 4203, fakePort: 4303 });
  s = new Studio(servers, [
    "09-account-settings",
    "10-models-and-providers",
    "11-apps-and-vault",
    "12-bot-settings",
    "13-notifications",
    "19-skills",
  ]);
  await s.signUp();
  await s.seedBots();
  s.signIn();
});
afterAll(() => s?.close());

/** The address that a Coding Agent opens to ask for access (OAuth 2.1 with PKCE). */
async function consentUrl(): Promise<string> {
  const { webUrl } = s.servers;
  const meta = (await (await fetch(`${webUrl}/.well-known/oauth-authorization-server/api/auth`)).json()) as {
    authorization_endpoint: string;
    registration_endpoint: string;
  };
  const redirect = `${webUrl}/agent-callback`;
  const scope = "tasks:read tasks:write channels:post bots:message";
  const registered = await fetch(meta.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Release Agent",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
      scope,
    }),
  });
  const { client_id } = (await registered.json()) as { client_id: string };
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirect,
    scope,
    state: "sample",
    code_challenge: createHash("sha256").update("sample-verifier-".repeat(4)).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${webUrl}/mcp`,
  }).toString();
  return url.toString();
}

describe("Skills", () => {
  it("saves the empty list, Add a Skill, the review, the installed list, and one Skill", async () => {
    await s.shoot("19-skills", "skills-empty", { path: settings("skills"), ready: hasText("Skills") });
    const add = { path: settings("skills&add=skill"), ready: hasText("From a GitHub link") };
    await s.shoot("19-skills", "add-skill", add);
    await s.shoot("19-skills", "skill-review", {
      ...add,
      prepare: async () => {
        s.browser.fill(
          '[role="dialog"] input:not([type="search"])',
          "github.com/acme/skills/tree/main/skills/weekly-review",
          { last: true },
        );
        s.browser.clickButton("Install");
        await s.see(hasText("What it can do"));
      },
    });
    const review = await s.api.reviewSkill({ source: "github", repo: "acme/skills", path: "skills/weekly-review" });
    await s.api.installSkill({ reviewId: review.reviewId });
    await s.shoot("19-skills", "installed", { path: settings("skills"), ready: hasText("Weekly Review") });
    const details = { path: settings("skills&skill=weekly-review"), ready: hasText("Used by") };
    await s.shoot("19-skills", "skill-details", details);
  });
});

describe("Models and providers", () => {
  it("saves the Model Slots, one provider, and Add provider", async () => {
    // Through the API only: Duck Bot asks a provider for its Model list only after `Refresh`.
    await s.api.addVendor({
      vendor: "anthropic",
      models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
    });
    await s.api.saveSecret({
      name: "ANTHROPIC_API_KEY",
      kind: "model-key",
      vendor: "anthropic",
      binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
      value: "sample-anthropic-key-0001",
    });
    const claude = (model: string) => ({ vendor: "anthropic", model }) as const;
    const previous = await s.api.getModelSlots();
    await s.api.setModelSlots({
      main: { model: claude("claude-opus-5-5"), effort: "high" },
      background: { model: claude("claude-haiku-5-5"), effort: "low" },
      backup: { model: claude("claude-sonnet-5-5"), effort: "medium" },
    });
    await s.shoot("10-models-and-providers", "models", { path: settings("models"), ready: hasText("Main model") });
    await s.shoot("10-models-and-providers", "model-picker", {
      path: settings("models&slot=main"),
      ready: hasText("Effort"),
    });
    await s.shoot("10-models-and-providers", "advanced-models", {
      path: settings("models&show=advanced"),
      ready: hasText("Image model"),
    });
    await s.shoot("10-models-and-providers", "provider", {
      path: settings("models&provider=anthropic"),
      ready: hasText("Sonnet 5.5"),
    });
    await s.shoot("10-models-and-providers", "add-provider", {
      path: settings("models&add=provider"),
      ready: hasText("OpenRouter"),
    });
    await s.api.setModelSlots(previous);
  });
});

describe("Apps and Vault", () => {
  it("saves the App list, the search, the MCP pages, and Vault", async () => {
    await s.api.saveSecret({
      name: "COMPOSIO_API_KEY",
      kind: "composio-key",
      vendor: null,
      binding: { host: "backend.composio.dev", header: "x-api-key", scheme: "" },
      value: "sample-composio-key-0001",
    });
    await s.api.connectApp("github");
    await fetch(`${s.servers.fakeUrl}/__fake/composio/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ toolkit: "github" }),
    });
    await s.api.refreshApps();
    const mcpToken = "mcp-e2e-token-0001";
    await s.api.saveSecret({
      name: "RECORDS_TOKEN",
      kind: "tool",
      vendor: null,
      binding: { host: new URL(s.servers.fakeUrl).host, header: "authorization", scheme: "Bearer " },
      value: mcpToken,
    });
    const mcp = (await s.api.addMcpServer({
      name: "Records",
      url: `${s.servers.fakeUrl}/mcp/review`,
      authSecretName: "RECORDS_TOKEN",
    })) as McpServerInfo;
    await s.shoot("11-apps-and-vault", "apps", { path: settings("apps"), ready: hasText("2 connected") });
    await s.shoot("11-apps-and-vault", "connected-apps", {
      path: settings("apps&show=connected"),
      ready: hasText("Records"),
    });
    await s.shoot("11-apps-and-vault", "app-details", {
      path: settings("apps&app=github"),
      ready: hasText("Accounts"),
    });
    await s.api.connectApp("github", { add: true });
    await fetch(`${s.servers.fakeUrl}/__fake/composio/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ toolkit: "github", identity: "sam@example.com" }),
    });
    await s.api.refreshApps();
    await s.shoot("11-apps-and-vault", "app-accounts", {
      path: settings("apps&app=github"),
      ready: hasText("2 of 5"),
    });
    await s.shoot("12-bot-settings", "app-accounts", {
      path: `/chat/${COS}?panel=profile&view=apps&app=github`,
      ready: hasText("Manage accounts"),
    });
    await s.shoot("11-apps-and-vault", "app-not-connected", {
      path: settings("apps&app=notion"),
      ready: hasText("Notion MCP server"),
    });
    await s.shoot("11-apps-and-vault", "app-search", { path: settings("apps&q=lin"), ready: hasText("Linear") });
    await s.shoot("11-apps-and-vault", "add-mcp", { path: settings("apps&add=mcp"), ready: hasText("Server URL") });
    await s.shoot("11-apps-and-vault", "review-mcp-tools", {
      path: settings(`apps&mcp=${mcp.id}`),
      ready: hasText("lookup"),
    });
    await s.shoot("11-apps-and-vault", "vault", { path: settings("vault"), ready: hasText("RECORDS_TOKEN") });
  });
});

describe("Bot settings and Notifications", () => {
  it("saves the Bot Panel and the notification settings", async () => {
    await s.shoot("12-bot-settings", "new-bot", {
      path: `/chat/${COS}?new=bot`,
      ready: hasText("A new Bot starts read-only"),
    });
    await s.shoot("12-bot-settings", "profile", { path: panel("profile"), ready: hasText("Works with") });
    await s.shoot("12-bot-settings", "models", { path: panel("profile&view=models"), ready: hasText("Main model") });
    await s.shoot("12-bot-settings", "policy-simple", {
      path: panel("policy&mode=simple"),
      ready: hasText("Before it acts"),
      keepClock: true,
    });
    await s.shoot("12-bot-settings", "policy-advanced", {
      path: panel("policy&mode=custom"),
      ready: hasText("Run code"),
    });
    await s.shoot("12-bot-settings", "runs", {
      path: panel("policy&view=runs"),
      ready: hasText("Runs per day"),
      keepClock: true,
    });
    await s.shoot("13-notifications", "notifications", {
      path: settings("notifications"),
      ready: hasText("Approvals, Secret requests and missed Runs."),
    });
  });
});

describe("Account settings", () => {
  it("saves the list, Account and the consent page, and has every picture", async () => {
    await until(async () => (await s.api.getEmailSettings()).configured);
    // The User did not finish this sign-in, so Apps needs attention.
    await s.api.connectApp("gmail");
    await s.shoot("09-account-settings", "settings-list", {
      path: settings(""),
      ready: hasText("1 needs sign-in"),
    });
    await s.shoot("09-account-settings", "account", {
      path: settings("account"),
      // The text of the amber dot, or the narrow page.
      ready: `${hasText("Email and password only")} && (innerWidth < 768 || ${hasText("1 needs sign-in")})`,
    });
    await s.shoot("09-account-settings", "name-and-picture", {
      path: settings("account&edit=name"),
      ready: hasText("Upload picture"),
    });
    await s.shoot("09-account-settings", "sign-in-methods", {
      path: settings("account&show=sign-in"),
      ready: hasText("Every way must use"),
    });
    await s.shoot("09-account-settings", "devices", {
      path: settings("account&show=devices"),
      ready: hasText("This device"),
    });
    await s.shoot("09-account-settings", "agents-with-access", {
      path: settings("account&show=agents"),
      ready: hasText("No agents have access"),
    });
    await s.shoot("09-account-settings", "general", { path: settings("general"), ready: hasText("Time zone") });
    await s.shoot("09-account-settings", "agent-consent", {
      path: await consentUrl(),
      ready: hasText("Allow Release Agent to use Duck Bot?"),
    });
    s.expectComplete();
  });
});
