import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { WINDOW } from "./measure/data";
import { openDesktopWindow } from "./measure/surface";
import { until } from "./measure/tasks";

const app = process.env["SERVER_DESKTOP_APP"];
const out = process.env["SERVER_SHOTS"];

it.skipIf(!app)("checks a second server without a session, then starts a clean Desktop", async () => {
  if (!app) return;
  const first = "http://127.0.0.1:3681";
  const second = "http://127.0.0.1:3682";
  let mode = "invalid";
  const paths: string[] = [];
  const leaks: string[] = [];
  const servers = [3681, 3682].map((port) =>
    createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Content-Type", "application/json");
      const path = request.url ?? "";
      if (port === 3682) {
        paths.push(path);
        if (request.headers.authorization || request.headers.cookie) leaks.push(path);
        if (path === "/api/health") {
          if (mode === "wait") return;
          if (mode === "offline") return request.destroy();
          return response.end(
            JSON.stringify({
              server: mode === "invalid" ? "Other" : "Duck Bot",
              ok: true,
              version: "1.2.3",
              minAppVersion: mode === "old" ? undefined : "0.1.0",
              bindings: "ready",
              migrations: "current",
              push: "off",
              email: "off",
            }),
          );
        }
      }
      if (path.endsWith("/providers")) return response.end('["github","google"]');
      response.writeHead(401).end("{}");
    }).listen(port, "127.0.0.1"),
  );
  const profile = mkdtempSync(join(tmpdir(), "duckbot-server-"));
  const cleanup = () => {
    rmSync(profile, { recursive: true, force: true });
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  };
  const surface = await openDesktopWindow(app, first, WINDOW, profile).catch((error: unknown) => {
    cleanup();
    throw error;
  });
  const wait = (text: string) => until(surface, `document.body.innerText.includes(${JSON.stringify(text)})`, 8000);
  const click = async (name: string) => {
    await wait(name);
    await surface.js(
      `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)}).click()`,
    );
  };
  async function shot(name: string) {
    if (!out) return;
    await pause(250);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, name + ".png"), Buffer.from(await surface.screenshot(), "base64"));
  }
  try {
    await wait(first);
    await shot("K31");
    expect(await surface.js(`fetch("${second}/forbidden").then(()=>false,()=>true)`)).toBe(true);
    await surface.js(`new Promise(resolve => {
      try {
        const socket = new WebSocket("${second.replace("http:", "ws:")}/forbidden");
        socket.onerror = () => resolve(true);
        socket.onopen = () => { socket.close(); resolve(false); };
      } catch { resolve(true); }
    })`);
    expect(paths).toEqual([]);
    await click(first);
    await wait("Choose a server");
    await shot("K32");
    await click("Add a server");
    await wait("Server address");
    await surface.type("#server-address", second);
    await shot("K33");
    expect(existsSync(join(profile, "keyrings"))).toBe(true);
    await surface.js('window.__TAURI_INTERNALS__.invoke("auth_set_token",{token:"sample-old-session"})');
    expect(
      await surface.js('window.__TAURI_INTERNALS__.invoke("auth_get_token").then(t=>t==="sample-old-session")'),
    ).toBe(true);
    for (const [result, label, id] of [
      ["invalid", "This address is not a Duck Bot server", "K35"],
      ["offline", "No answer", "K36"],
      ["old", "Update your server first", "K37"],
      ["wait", "Checking", "K33B"],
    ] as const) {
      mode = result;
      await click(result === "invalid" ? "Check" : "Try again");
      await wait(label);
      expect(await surface.js('document.querySelector("#server-address").value')).toBe(second);
      await shot(id);
    }
    await click("Cancel");
    await pause(300);
    mode = "ok";
    await click(first);
    await click("Add a server");
    await wait("Server address");
    await surface.type("#server-address", second);
    await click("Check");
    await wait("Use this server?");
    await shot("K34");
    await surface.resize?.({ width: 900, height: 600 });
    await shot("K34-narrow");
    expect(await surface.js("document.body.scrollWidth <= innerWidth")).toBe(true);
    expect(paths.every((path) => path === "/api/health")).toBe(true);
    await surface.js(
      `setTimeout(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Use this server").click(),100)`,
    );
    await expect.poll(() => paths.some((path) => path.endsWith("/providers")), { timeout: 15000 }).toBe(true);
    await expect.poll(() => paths.includes("/api/me"), { timeout: 5000 }).toBe(true);
    expect(leaks).toEqual([]);
  } finally {
    await surface.close().finally(cleanup);
  }
});
