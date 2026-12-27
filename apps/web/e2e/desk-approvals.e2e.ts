import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient, type ApiClient } from "@duckbot/data";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Approvals from chat on Desk (M22-2, #55): every field, one answer for two sessions, and the same
 * result on both Surfaces. `api` is a second session of the same User.
 * Screenshots: set DESK_SHOTS=<dir>.
 */

const COS = "chief-of-staff";
const SHOTS = process.env["DESK_SHOTS"];
const email = `desk-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const LONG = `${"A long text for Lina. ".repeat(20)}The end.`;

let servers: Servers;
let a: Browser;
let api: ApiClient;

function client(): ApiClient {
  let token: string | null = null;
  return createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
}
function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  a.screenshot(join(SHOTS, `${name}.png`));
}
async function until<T>(fn: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Timed out");
}
const page = (value: string) =>
  `(document.querySelector('[data-slot="page-content"]')?.innerText ?? "").includes(${JSON.stringify(value)})`;
/** The status line in a card, not the one in the sidebar. */
const NEEDS_APPROVAL = `[...document.querySelectorAll('[data-slot="thread-card"] .text-warning')].filter((e) => e.textContent === "Needs your Approval").length`;
const buttons = (label: string) =>
  `[...document.querySelectorAll('[data-slot="thread-card"] button')].filter((b) => b.textContent.trim() === "${label}").length`;

/** The User writes in the open chat, and the Bot asks for an Approval. */
async function ask(text: string) {
  a.open(`${servers.webUrl}/chat/${COS}`);
  a.waitFor(`!!document.querySelector('[contenteditable="true"]')`, 60_000);
  a.typeInComposer(`/send lina@example.com ${text}`);
  a.press("Enter");
  a.waitFor(`${buttons("Approve")} === 1`, 30_000);
  const [approval] = await api.listApprovals(COS, "pending");
  await until(async () => (await api.listDesk()).needsYou.find((d) => d.refId === approval!.id));
  return approval!;
}
const sends = async () =>
  (await api.listTurns(COS)).flatMap((t) => t.steps).filter((s) => s.toolName === "echo_send" && s.status === "done")
    .length;

beforeAll(async () => {
  servers = await startServers({ webPort: 3141, emulatePort: 4141, fakePort: 4241 });
  a = openBrowser(`desk-${process.pid}`);
  api = client();
  await api.signUpEmail({ name: "Alex", email, password });
  const model = { vendor: "openai", model: "duckbot-echo" } as const;
  await api.setModelSlots({ main: { model, effort: "medium" }, background: { model, effort: "low" }, backup: null });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
    value: "sample-openai-key-0001",
  });
  await api.applyOnboarding({ action: "skip" });
  await api.updatePolicy(COS, { preset: "ask-for-changes" });
  // A guest opens a link to a filtered Desk, and gets the same address after sign-in.
  a.open(`${servers.webUrl}/desk?type=usage-warning#top`);
  a.waitText("Sign in to Duck Bot", 90_000);
  a.fill("input[type=email]", email);
  a.fill("input[type=password]", password);
  a.clickButton("Sign in");
  a.waitFor(`location.pathname + location.search + location.hash === "/desk?type=usage-warning#top"`, 60_000);
  a.waitFor(`!!document.querySelector('button[aria-label="Remove filter: Usage"]')`, 60_000);
  a.open(`${servers.webUrl}/chat/${COS}`);
  a.waitFor(`location.pathname === "/chat/${COS}"`, 60_000);
}, 180_000);

afterAll(() => {
  a?.close();
  servers?.stop();
});

describe("a chat Approval on Desk", () => {
  it("shows every field, and the first result after an answer from a second session", async () => {
    const approval = await ask(LONG);
    a.waitFor(`document.body.innerText.includes(${JSON.stringify(`Text: ${LONG}`)}) && ${NEEDS_APPROVAL} === 1`);
    a.open(`${servers.webUrl}/desk`);
    a.waitFor(
      `${page("To: lina@example.com")} && ${page(`Text: ${LONG}`)} && ${buttons("Approve")} === 1 && ${NEEDS_APPROVAL} === 1`,
      30_000,
    );
    shot("needs-you");
    expect((await api.listDesk()).needsYou.filter((d) => d.refId === approval.id)).toHaveLength(1);

    await api.resolveApproval(COS, approval.id, { approved: false });
    a.waitFor(
      `${page("You denied · Nothing was sent")} && ${page("Done while you were away")} && ${buttons("Approve")} === 0`,
      30_000,
    );
    shot("answered");
    await expect(api.resolveApproval(COS, approval.id, { approved: true })).rejects.toMatchObject({ status: 409 });
    expect(await sends()).toBe(0);
    a.open(`${servers.webUrl}/chat/${COS}`);
    a.waitText("You denied · Nothing was sent", 30_000);
  });

  it("runs the action one time after Approve on Desk, with the same result in chat", async () => {
    const approval = await ask("Second");
    a.open(`${servers.webUrl}/desk`);
    a.waitFor(`${buttons("Approve")} === 1`, 30_000);
    a.clickButton("Approve");
    a.waitFor(`${page("You approved · ")} && ${buttons("Approve")} === 0`, 30_000);
    await expect(api.resolveApproval(COS, approval.id, { approved: true })).rejects.toMatchObject({ status: 409 });
    await until(async () => ((await sends()) > 0 ? true : undefined));
    a.open(`${servers.webUrl}/chat/${COS}`);
    a.waitText("You approved · ", 30_000);
    expect(await sends()).toBe(1);
  });

  it("closes on Desk after a new message in chat", async () => {
    const approval = await ask("Third");
    // A command: after plain text the Echo Model does the "/send" before it again.
    a.typeInComposer("/read status");
    a.press("Enter");
    a.waitText("Not approved · You sent a new message", 30_000);
    await until(async () => (await api.listDesk()).doneWhileAway.find((d) => d.refId === approval.id));
    a.open(`${servers.webUrl}/desk`);
    a.waitFor(page("Not approved · You sent a new message"), 30_000);
    expect(await sends()).toBe(1);
  });

  it("gives a second User no Approval of the first User", async () => {
    const approval = await ask("Fourth");
    const other = client();
    await other.signUpEmail({ name: "Sam", email: `other-${email}`, password });
    expect(await other.listDesk()).toMatchObject({ needsYou: [], doneWhileAway: [] });
    expect(await other.listApprovals(COS)).toEqual([]);
    await expect(other.resolveApproval(COS, approval.id, { approved: true })).rejects.toMatchObject({ status: 404 });
    expect((await api.listApprovals(COS, "pending")).map((p) => p.id)).toEqual([approval.id]);
    expect(await sends()).toBe(1);
  });

  // Uses the open Approval of the test before.
  it("keeps the filters after a visit to chat, a reload and Back, and the card after a failed answer (#54)", () => {
    const search = (value: string) => `location.pathname === "/desk" && location.search === ${JSON.stringify(value)}`;
    const nav = (name: string) => a.click(`nav[aria-label="Main"] button[aria-label^="${name}"]`);
    a.open(`${servers.webUrl}/desk?type=channel-reply`);
    a.waitFor(page("Nothing matches this filter"), 30_000);
    shot("filter-no-result");
    a.click('button[aria-label="Filter Desk"]');
    a.waitFor(`document.querySelectorAll('[role="menuitemradio"]').length >= 10`);
    shot("filter-menu");
    a.js(
      `[...document.querySelectorAll('[role="menuitemradio"]')].find((m) => m.textContent === "Approvals").click() ?? true`,
    );
    a.waitFor(`${search("?type=approval")} && ${buttons("Approve")} === 1`, 30_000);

    nav("Chat");
    a.waitFor(`location.pathname === "/chat/${COS}"`);
    nav("Desk");
    a.waitFor(`${search("?type=approval")} && ${buttons("Approve")} === 1`, 30_000);
    nav("Tasks");
    a.waitFor(`location.pathname === "/tasks"`);
    a.js(`(history.back(), true)`);
    a.waitFor(`${search("?type=approval")} && ${buttons("Approve")} === 1`, 30_000);

    // The network fails for the answer only.
    a.js(
      `(() => { const real = window.fetch; window.fetch = (input, init) => (init?.method ?? "GET") === "GET" ? real(input, init) : Promise.reject(new TypeError("Failed to fetch")); return true; })()`,
    );
    a.clickButton("Approve");
    a.waitFor(`${page("Couldn't send your answer. Try again.")} && ${buttons("Approve")} === 1`, 30_000);
    shot("failed-answer");
    a.open(`${servers.webUrl}/desk?type=approval`);
    a.waitFor(`${search("?type=approval")} && ${buttons("Approve")} === 1`, 30_000);
  });
});
