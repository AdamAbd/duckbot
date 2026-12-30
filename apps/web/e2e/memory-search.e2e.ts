import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { COS, Studio } from "./screens/studio";
import { startServers } from "./servers";

let studio: Studio;
beforeAll(async () => {
  studio = new Studio(await startServers({ webPort: 3296, emulatePort: 4296, fakePort: 4396 }), []);
  await studio.signUp();
  await studio.seedBots();
  studio.signIn();
});
afterAll(() => studio?.close());

// Local Explorer stores span attributes as JSONB. Decode them before checking for search text.
async function observations(sql: string) {
  const response = await fetch(`${studio.servers.webUrl}/cdn-cgi/local/explorer/api/local/observability/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sql }),
  });
  expect(response.status).toBe(200);
  return JSON.stringify(await response.json());
}

it.each([
  ["long-term", "Search memory", "search"],
  ["activity", "Search past days", "activity"],
])(
  "keeps the %s search out of addresses, browser history, resource timing and Worker logs and traces",
  async (view, label, endpoint) => {
    const { browser, servers } = studio;
    const probe = "privateSearch" + Date.now();
    const path = `/api/bots/${COS}/memory/${endpoint}`;
    browser.open(`${servers.webUrl}/chat/${COS}?panel=memory&view=${view}`);
    const selector = `input[placeholder="${label}"]`;
    browser.waitFor(`!!document.querySelector('${selector}')`);
    // Exclude the initial request for the empty list.
    browser.waitText(view === "long-term" ? "No saved items" : "Nothing yet");
    browser.js(`(() => {
      performance.clearResourceTimings();
      window.destinations = [];
      navigation.addEventListener("navigate", e => destinations.push(e.destination.url));
      const send = window.fetch;
      window.fetch = (input, init) => {
        const request = input instanceof Request ? input.clone() : new Request(input, init);
        destinations.push(request.url);
        if (new URL(request.url).pathname === "${path}" && request.method === "POST") {
          request.json().then(body => { if (body.q === "${probe}") window.sentProbe = true; });
        }
        return send(input, init);
      };
      return true;
    })()`);
    const started = Date.now();
    browser.fill(selector, probe);
    browser.waitText("No matches");
    expect(browser.js("window.sentProbe === true")).toBe(true);
    const resources = browser.js<string[]>('performance.getEntriesByType("resource").map(entry => entry.name)');
    expect(resources.some((url) => new URL(url).pathname === path)).toBe(true);
    expect(resources.some((url) => url.includes(probe))).toBe(false);
    expect(browser.url().includes(probe)).toBe(false);
    expect(
      browser
        .js<string>(
          "JSON.stringify([destinations, history.state, navigation.entries().map(e => [e.url, e.getState()])])",
        )
        .includes(probe),
    ).toBe(false);
    await vi.waitFor(
      async () => {
        const logs = await observations(`SELECT * FROM logs WHERE ts_ms >= ${started}`);
        const spans = await observations(
          `SELECT service, name, outcome, error, json(attributes) FROM spans WHERE start_ms >= ${started} AND duration_ms IS NOT NULL`,
        );
        expect(logs.includes(`/api/bots/:bot/memory/${endpoint}`)).toBe(true);
        expect(spans.includes(path)).toBe(true);
        expect(logs.includes(probe)).toBe(false);
        expect(spans.includes(probe)).toBe(false);
      },
      { timeout: 15000, interval: 500 },
    );
    expect(servers.logs().includes(probe)).toBe(false);
  },
);
