import { createApiClient } from "@duckbot/data";
import { FakeDaemon } from "@duckbot/harness/testing";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Usage › Limits (#72) with a fake Desktop. The fake runs in this process, and a browser call blocks
 * it. So each wait is a poll that gives the process free time.
 */
const HOUR = 3_600_000;
const email = `usage-limits-${crypto.randomUUID()}@example.test`;
const password = "password-e2e-1";
let servers: Servers;
let b: Browser;
let token: string | null = null;
const daemon = new FakeDaemon({ pingMs: 5000 });

const settings = () => b.js<string>(`document.querySelector('[data-testid="settings"]')?.innerText ?? ""`);
const see = (text: string, timeout = 60_000) =>
  vi.waitFor(() => expect(settings()).toContain(text), { timeout, interval: 500 });
const open = () => b.open(`${servers.webUrl}/chat/chief-of-staff?settings=usage`);

beforeAll(async () => {
  servers = await startServers({ webPort: 3119, emulatePort: 4132, fakePort: 4252 });
  b = openBrowser(`usage-limits-${process.pid}`);
  b.open(`${servers.webUrl}/sign-in`);
  const status = b.js<number>(
    `fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" },
      body: ${JSON.stringify(JSON.stringify({ name: "Alex Adams", email, password }))} }).then((r) => r.status)`,
  );
  expect(status).toBe(200);
});
afterAll(() => {
  b?.close();
  daemon.close();
  servers?.stop();
});

it("shows what is left, removes it at the reset time, and asks only Duck Bot on Refresh", async () => {
  open();
  await see("No limits yet");
  expect(settings()).toContain("Pair Desktop");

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
  const { code, pairingId } = await daemon.startPairing(servers.webUrl);
  await api.confirmDesktopPairing(code);
  await daemon.pollPairing(servers.webUrl, pairingId);
  await daemon.connect(servers.webUrl);

  // The vendors send the percent used. Codex sends no weekly limit.
  const report = (used: number, resetsAt: number) =>
    daemon.event("usage.snapshot", {
      agent: "claude-code",
      source: "cli",
      limits: [
        { name: "5h", usedPercent: used, resetsAt },
        { name: "7d", usedPercent: 59, resetsAt: Date.now() + 72 * HOUR },
      ],
    });
  const saved = (used: number) =>
    vi.waitFor(
      async () => {
        const { snapshots } = (await api.getUsage()).codingAgents;
        expect(snapshots.find((s) => s.agent === "claude-code")?.fiveHourPercent).toBe(used);
        expect(snapshots).toHaveLength(2);
      },
      { timeout: 20_000, interval: 300 },
    );
  daemon.event("usage.snapshot", {
    agent: "codex",
    source: "app_server",
    limits: [{ name: "5h", usedPercent: 100, resetsAt: Date.now() + 2 * HOUR }],
  });
  const reset = Date.now() + 60_000;
  report(37, reset);
  await saved(37);

  open();
  await see("63%");
  expect(settings()).toContain("41%");
  expect(settings()).toContain("MacBook Pro · Checked ");
  expect(
    b.js<string>(`document.querySelector('[aria-label="Codex 5-hour limit"]').getAttribute("aria-valuetext")`),
  ).toBe("0% left");
  // `Warn me` below the limits names each limit again.
  expect(
    settings()
      .split("Warn me")[0]!
      .match(/Weekly/g),
  ).toHaveLength(1);
  expect(settings()).not.toMatch(/% used|\$/);

  // The same page, without a reload.
  b.js(`(window.__samePage = true)`);
  await see("Waiting for next check", 100_000);
  expect(Date.now()).toBeGreaterThanOrEqual(reset);
  expect(settings()).not.toContain("63%");
  expect(b.js<boolean>(`window.__samePage === true`)).toBe(true);

  // Refresh reads a newer saved number. The Desktop, and thus a vendor, gets no command.
  report(12, Date.now() + 5 * HOUR);
  await saved(12);
  const commands = () => daemon.received.filter((frame) => frame.kind === "command").length;
  const before = commands();
  b.js(`(performance.clearResourceTimings(), true)`);
  b.clickButton("Refresh");
  await see("88%");
  expect(settings()).not.toContain("No newer numbers");
  const asked = () =>
    b.js<string[]>(
      `performance.getEntriesByType("resource").map((e) => new URL(e.name)).filter((u) => u.pathname === "/api/usage" || u.origin !== location.origin).map((u) => u.href)`,
    );
  expect(asked()).toEqual([`${servers.webUrl}/api/usage?days=7&vendors=2`]);

  await vi.waitFor(() => expect(settings()).not.toContain("Refreshing"), { timeout: 20_000, interval: 300 });
  b.clickButton("Refresh");
  await see("No newer numbers. Chat with Claude Code or Codex on MacBook Pro.");
  expect(settings()).toContain("88%");
  expect(asked()).toHaveLength(2);
  expect(commands()).toBe(before);
});
