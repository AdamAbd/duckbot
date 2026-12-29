import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Two accounts of one App (M35-3, #233): `Which account?` in chat and on Desk, and the account on the Approval card.
 * Then `Disconnect` of one account, with the Routine that pauses (M35-6, #235).
 * Screenshots: set ACCOUNT_SHOTS=<dir>.
 *
 * The fake Composio runs in this process, and a wait of the browser blocks it. So a step that calls Composio needs a
 * wait with `await` before the next step in the browser.
 */

const COS = "chief-of-staff";
const SHOTS = process.env["ACCOUNT_SHOTS"];
const email = `accounts-${Date.now()}@example.com`;
const password = "password-e2e-1234";

let servers: Servers;
let page: Browser;
let api: ApiClient;
let work: string;
let personal: string;

function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  page.screenshot(join(SHOTS, `${name}.png`));
}
async function until<T>(fn: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out");
}
const fake = (action: string, body: object) =>
  fetch(`${servers.fakeUrl}/__fake/composio/${action}`, { method: "POST", body: JSON.stringify(body) });
/** Buttons in the cards of the page, not in the sidebar. */
const rows = (text: string) =>
  `[...document.querySelectorAll('[data-slot="thread-card"] button')].filter((b) => b.textContent.includes(${JSON.stringify(text)})).length`;
const waiting = (toolName: string) =>
  until(async () => (await api.listApprovals(COS, "pending")).find((a) => a.toolName === toolName));
/** The Bot ended this number of Turns, and works on none. */
const idle = (turns: number) =>
  until(async () => {
    const all = await api.listTurns(COS);
    return all.length >= turns && all.every((t) => t.status !== "working" && t.status !== "waiting") ? true : undefined;
  });
const used = () => servers.fake.state.composioUsed;

async function connect(identity: string, name: string, input?: { add: true }): Promise<string> {
  await api.connectApp("gmail", input);
  await fake("connect", { toolkit: "gmail", identity });
  const { connections } = await api.refreshApps();
  const { id } = connections[0]!.accounts.find((a) => a.identity === identity)!;
  await api.renameAppAccount("gmail", id, { name });
  return id;
}
function say(text: string) {
  page.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 60_000);
  page.typeInComposer(text);
  page.press("Enter");
}

beforeAll(async () => {
  servers = await startServers({ webPort: 3189, emulatePort: 4189, fakePort: 4289 });
  page = openBrowser(`accounts-${process.pid}`);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "Alex", email, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await api.setModelSlots({ main: { model, effort: "medium" }, background: { model, effort: "low" }, backup: null });
  const secret = {
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    value: "sample-openai-key-0001",
  } as const;
  await api.saveSecret({
    ...secret,
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
  });
  await api.applyOnboarding({ action: "skip" });
  await api.updatePolicy(COS, { preset: "ask-for-changes" });
  await api.saveSecret({
    name: "COMPOSIO_API_KEY",
    kind: "composio-key",
    vendor: null,
    binding: { host: new URL(servers.fakeUrl).host, header: "x-api-key", scheme: "" },
    value: "ck-sample-0001",
  });
  work = await connect("alex@example.com", "Work");
  personal = await connect("alex.adams@example.com", "Personal", { add: true });
  await api.updateBotSettings(COS, { appAccountChoices: { [personal]: true } });
  page.open(`${servers.webUrl}/sign-in`);
  page.waitText("Sign in to Duck Bot", 90_000);
  page.fill("input[type=email]", email);
  page.fill("input[type=password]", password);
  page.clickButton("Sign in");
  page.waitFor(`location.pathname !== "/sign-in"`, 60_000);
  page.open(`${servers.webUrl}/chat/${COS}`);
}, 180_000);

afterAll(() => {
  page?.close();
  servers?.stop();
});

describe("An App with two accounts", () => {
  it("asks in chat which account to use, and reads only from the selected one", async () => {
    // Its search gives the tool the class `read`.
    say("/app read email");
    await idle(1);
    say("/useapp GMAIL_FETCH_EMAILS {}");
    await waiting("choose_app_account");
    page.waitFor(`${rows("Work")} === 1 && ${rows("alex.adams@example.com")} === 1`, 60_000);
    page.waitText("Which Gmail should I use?");
    shot("chat-question");
    page.resize(390, 844);
    page.waitFor(`innerWidth === 390 && ${rows("Personal")} === 1`);
    shot("chat-question-390");
    expect(used()).toEqual([]);
    page.waitFor(
      `(() => { const row = [...document.querySelectorAll('[data-slot="thread-card"] button')].find((b) => b.textContent.includes("Personal")); row?.click(); return !!row; })()`,
    );
    page.waitText("You selected Personal · alex.adams@example.com", 30_000);
    await until(async () => (used().length > 0 ? true : undefined));
    expect(used()).toEqual([servers.fake.state.composioAccounts[1]!.id]);
    shot("chat-answer-390");
  }, 180_000);

  it("shows the account on the Approval card, and sends only from it", async () => {
    await idle(2);
    page.open(`${servers.webUrl}/chat/${COS}`);
    const input = { slug: "GMAIL_SEND_EMAIL", account: work, arguments: { subject: "Work notes" } };
    say(`/tool use_app_tool_with_approval ${JSON.stringify(input)}`);
    await waiting("use_app_tool_with_approval");
    page.waitFor(`${rows("Approve")} === 1`, 30_000);
    page.waitText("From Work · alex@example.com");
    shot("chat-approval");
    page.clickButton("Approve");
    await until(async () => (used().length > 1 ? true : undefined));
    expect(used()[1]).toBe(servers.fake.state.composioAccounts[0]!.id);
  }, 120_000);

  it("a changed account makes the open Approval invalid, and Desk says why", async () => {
    await idle(3);
    const input = { slug: "GMAIL_SEND_EMAIL", account: work, arguments: { subject: "More Work notes" } };
    say(`/tool use_app_tool_with_approval ${JSON.stringify(input)}`);
    const approval = await waiting("use_app_tool_with_approval");
    await api.updateBotSettings(COS, { appAccountChoices: { [work]: false } });
    page.open(`${servers.webUrl}/desk`);
    page.waitFor(`${rows("Approve")} === 1`, 30_000);
    page.waitText("From Work · alex@example.com");
    page.clickButton("Approve");
    page.waitText("This Gmail account changed or is off for this Bot", 30_000);
    shot("desk-changed");
    page.clickButton("Deny");
    page.waitFor(`${rows("Approve")} === 0`, 30_000);
    expect((await api.listApprovals(COS)).find((a) => a.id === approval.id)?.status).toBe("denied");
    expect(used()).toHaveLength(2);
    await api.updateBotSettings(COS, { appAccountChoices: { [work]: true } });
  }, 120_000);

  it("a Routine asks on Desk, and continues with the selected account", async () => {
    await idle(4);
    page.open(`${servers.webUrl}/chat/${COS}`);
    const routine = { title: "Morning mail", prompt: "/useapp GMAIL_FETCH_EMAILS {}", schedule: "0 9 * * *" };
    say(`/tool create_routine ${JSON.stringify(routine)}`);
    const card = await waiting("create_routine");
    await api.resolveApproval(COS, card.id, { approved: true, choice: 0 });
    const [saved] = await until(async () => {
      const { routines } = await api.listRoutines({ bot: COS });
      return routines.length > 0 ? routines : undefined;
    });
    await api.runRoutineNow(COS, saved!.id);
    const question = await waiting("choose_app_account");
    await until(async () => (await api.listDesk()).needsYou.find((d) => d.refId === question.id));
    page.open(`${servers.webUrl}/desk`);
    page.waitFor(`${rows("Work")} === 1 && ${rows("Personal")} === 1`, 30_000);
    shot("desk-question");
    expect(used()).toHaveLength(2);
    page.waitFor(
      `(() => { const row = [...document.querySelectorAll('[data-slot="thread-card"] button')].find((b) => b.textContent.includes("Work")); row?.click(); return !!row; })()`,
    );
    await until(async () => (used().length > 2 ? true : undefined));
    expect(used()[2]).toBe(servers.fake.state.composioAccounts[0]!.id);
    page.waitText("You selected Work · alex@example.com", 30_000);
  }, 120_000);

  it("disconnects one account, and pauses only the Routine that the dialog shows", async () => {
    await idle(5);
    const routine = { title: "Personal digest", prompt: "Sum up my Personal email", schedule: "0 9 * * *" };
    page.open(`${servers.webUrl}/chat/${COS}`);
    say(`/tool create_routine ${JSON.stringify(routine)}`);
    const card = await waiting("create_routine");
    await api.resolveApproval(COS, card.id, { approved: true, choice: 0 });
    const status = async () =>
      Object.fromEntries((await api.listRoutines({ bot: COS })).routines.map((r) => [r.title, r.status]));
    await until(async () => ((await status())["Personal digest"] ? true : undefined));
    const accounts = async () => (await api.listApps()).connections[0]!.accounts.map((a) => a.id);

    const dialog = `document.querySelector("[role=alertdialog]")`;
    const press = (name: string) =>
      `(() => { const b = [...(${dialog}?.querySelectorAll("button") ?? [])].find((x) => x.textContent === ${JSON.stringify(name)}); b?.click(); return !!b; })()`;
    const ask = () => {
      page.click('[aria-label="Personal options"]');
      page.waitFor(
        `(() => { const m = [...document.querySelectorAll("[role=menuitem]")].find((x) => x.textContent === "Disconnect"); m?.click(); return !!m; })()`,
      );
      page.waitFor(`!!${dialog}`, 30_000);
    };
    page.open(`${servers.webUrl}/chat/${COS}?settings=apps&app=gmail`);
    page.waitFor(`!!document.querySelector('[aria-label="Personal options"]')`, 60_000);
    ask();
    page.waitText("Disconnect Personal?");
    page.waitText("Your Bots lose alex.adams@example.com. Work stays connected.");
    const text = page.js<string>(`${dialog}.textContent`);
    expect(text).toContain("Personal digest");
    expect(text).toContain("This Routine pauses");
    // The last Run of this one used Work.
    expect(text).not.toContain("Morning mail");
    shot("disconnect");
    page.resize(390, 844);
    page.waitFor(`innerWidth === 390 && !!${dialog}`);
    shot("disconnect-390");
    page.resize(1440, 900);
    page.waitFor(`innerWidth === 1440 && !!${dialog}`);
    page.waitFor(press("Cancel"));
    page.waitFor(`!${dialog}`);
    expect(await accounts()).toEqual([work, personal]);
    expect(await status()).toEqual({ "Morning mail": "active", "Personal digest": "active" });

    ask();
    page.waitFor(press("Disconnect"));
    await until(async () => ((await accounts()).length === 1 ? true : undefined));
    expect(await accounts()).toEqual([work]);
    expect(servers.fake.state.composioAccounts.map((a) => a.identity)).toEqual(["alex@example.com"]);
    expect(await status()).toEqual({ "Morning mail": "active", "Personal digest": "paused" });
    page.waitFor(`!${dialog}`, 30_000);
    shot("disconnected");

    // The Bot has one account now, so it does not ask.
    const before = used().length;
    page.open(`${servers.webUrl}/chat/${COS}`);
    say("/useapp GMAIL_FETCH_EMAILS {}");
    await until(async () => (used().length > before ? true : undefined));
    expect(used().at(-1)).toBe(servers.fake.state.composioAccounts[0]!.id);
  }, 180_000);
});
