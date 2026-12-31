import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApiClient } from "@duckbot/data";
import type { DetectedAgent } from "@duckbot/domain";
import { FakeDaemon } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Models › Coding agents (#197) with two fake Desktops. The fakes run in this process, and a browser
 * call blocks it. So each wait is a poll that gives the process free time.
 */
const SHOTS = process.env["CODING_AGENTS_SHOTS"];
const LONG = "Studio computer with a very long name that does not fit on a phone screen";
const email = `coding-agents-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1";
let servers: Servers;
let b: Browser;
let token: string | null = null;
const codex: DetectedAgent = {
  agent: "codex",
  installed: true,
  version: "0.80.0",
  login: "signed_in",
  authMethods: ["local_login"],
};
const studio = new FakeDaemon({ name: LONG, agents: [codex], pingMs: 5000 });
const laptop = new FakeDaemon({ name: "MacBook Pro", agents: [codex], pingMs: 5000 });

const settings = () => b.js<string>(`document.querySelector('[data-testid="settings"]')?.innerText ?? ""`);
const see = (text: string, timeout = 60_000) =>
  vi.waitFor(() => expect(settings()).toContain(text), { timeout, interval: 500 });
const open = (query: string) => b.open(`${servers.webUrl}/chat/chief-of-staff?settings=models${query}`);
/** The computer names on the rows of Codex, in order. */
const rows = () =>
  b.js<string[]>(
    `[...document.querySelectorAll('[data-testid="settings"] button')].map((e) => e.innerText).filter((t) => t.startsWith("Codex\\n"))`,
  );
/** The arrow of each row is on the screen, beside the text. A long name is cut in a list and has two lines on its page. */
const expectRowsFit = (height = 80) =>
  expect(
    b.js<boolean[]>(
      `[...document.querySelectorAll('[data-testid="settings"] button:has([data-color])')].map((row) => {
        const arrow = row.querySelector('[data-slot="item-actions"]').getBoundingClientRect();
        const text = row.querySelector('[data-slot="item-content"]').getBoundingClientRect();
        return arrow.right <= innerWidth && arrow.left >= text.right && row.offsetHeight < ${height};
      })`,
    ),
  ).not.toContain(false);
const shot = (name: string) => {
  if (SHOTS) b.screenshot(join(SHOTS, `${name}.png`));
};

beforeAll(async () => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3231, emulatePort: 4233, fakePort: 4331 });
  b = openBrowser(`coding-agents-${process.pid}`);
  b.open(`${servers.webUrl}/sign-in`);
  const status = b.js<number>(
    `fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" },
      body: ${JSON.stringify(JSON.stringify({ name: "Alex Adams", email, password }))} }).then((r) => r.status)`,
  );
  expect(status).toBe(200);
});
afterAll(() => {
  b?.close();
  studio.close();
  laptop.close();
  servers?.stop();
});

it("shows one row for Codex on each computer, its details, and the real connection state", async () => {
  open("");
  await see("No coding agent yet");

  const api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signInEmail({ email, password });
  for (const daemon of [studio, laptop]) {
    const { code, pairingId } = await daemon.startPairing(servers.webUrl);
    await api.confirmDesktopPairing(code);
    await daemon.pollPairing(servers.webUrl, pairingId);
    await daemon.connect(servers.webUrl);
  }
  const { desktops } = await api.getComputers();
  expect(new Set(desktops.map((d) => d.color)).size).toBe(2);
  expect(desktops.every((d) => d.color)).toBe(true);

  open("");
  await vi.waitFor(() => expect(rows()).toHaveLength(2), { timeout: 60_000, interval: 500 });
  expect(rows().join("\n")).toContain("MacBook Pro");
  expect(rows().join("\n")).toContain(LONG);
  expect(rows().join("\n")).not.toContain("Offline");
  expectRowsFit();
  shot("rows-light");

  // The state follows the connection, without a reload.
  laptop.close();
  await vi.waitFor(() => expect(rows().find((r) => r.includes("MacBook Pro"))).toContain("Offline"), {
    timeout: 60_000,
    interval: 500,
  });
  expect(rows().find((r) => r.includes(LONG))).not.toContain("Offline");

  // A long name does not push the page wider than a phone.
  b.viewport(390, 844);
  b.colorScheme("dark");
  open("");
  await vi.waitFor(() => expect(rows()).toHaveLength(2), { timeout: 60_000, interval: 500 });
  expectRowsFit();
  b.js(
    `([...document.querySelectorAll('[data-testid="settings"] button')].find((e) => e.innerText.startsWith("Codex\\n")).scrollIntoView({ block: "center" }), true)`,
  );
  shot("rows-phone-dark");

  const id = desktops.find((d) => d.name === LONG)!.id;
  open(`&agent=codex&computer=${id}`);
  await see("Coding agent from OpenAI");
  expect(settings()).toContain("Signed in");
  expect(settings()).toContain("CLI default");
  expect(settings()).not.toContain("MacBook Pro");
  expectRowsFit(100);
  shot("details-phone-dark");

  b.viewport(1440, 900);
  b.colorScheme("light");
  open(`&agent=codex&computer=${id}`);
  await see("Coding agent from OpenAI");
  shot("details-light");

  open("&agent=codex&computer=unknown");
  await see("Coding agent not found");
  b.clickButton("Back to Models");
  await vi.waitFor(() => expect(rows()).toHaveLength(2), { timeout: 60_000, interval: 500 });
  expect(new URL(b.url()).searchParams.has("agent")).toBe(false);
});
