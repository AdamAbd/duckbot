import { createApiClient } from "@duckbot/data";
import { MODEL_KEY_BINDINGS } from "@duckbot/domain";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { startServers, type Servers } from "./servers";

/**
 * Vertical slice, headless: sign up -> save Model BYOK Key (Vault) -> set Main Model ->
 * open the chat WebSocket -> send -> streamed reply from `emulate` (echoes the user text).
 */

let servers: Servers;

beforeAll(async () => {
  servers = await startServers({ emulate: true });
});
afterAll(() => servers?.stop());

type Chunk = { type: string; delta?: string; name?: string; message?: string };

function runFrame(text: string) {
  const id = crypto.randomUUID();
  return JSON.stringify({
    threadId: "main",
    runId: `run_${id}`,
    messages: [{ id: `msg_${id}`, role: "user", content: text, parts: [{ type: "text", content: text }] }],
    tools: [],
    context: [],
    state: {},
    forwardedProps: {},
  });
}

async function chat(
  url: string,
  headers: Record<string, string>,
  text: string,
): Promise<{ reply: string; chunks: Chunk[] }> {
  const ws = new WebSocket(url, { headers });
  const chunks: Chunk[] = [];
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout; got ${JSON.stringify(chunks)}`)), 30_000);
    ws.on("error", reject);
    ws.on("unexpected-response", (_req, res) => reject(new Error(`upgrade failed: ${res.statusCode}`)));
    ws.on("open", () => ws.send(runFrame(text)));
    ws.on("message", (data) => {
      const chunk = JSON.parse((data as Buffer).toString("utf8")) as Chunk;
      chunks.push(chunk);
      if (chunk.type === "RUN_FINISHED" || chunk.type === "RUN_ERROR") {
        clearTimeout(timer);
        ws.close();
        const reply = chunks
          .filter((c) => c.type === "TEXT_MESSAGE_CONTENT")
          .map((c) => c.delta)
          .join("");
        resolve({ reply, chunks });
      }
    });
  });
}

describe("vertical slice", () => {
  it("signs up, saves a key, and streams a reply over the chat socket (cookie and bearer)", async () => {
    let token: string | null = null;
    const api = createApiClient({
      baseUrl: servers.webUrl,
      auth: { kind: "bearer", getToken: () => token, onToken: (t) => void (token = t) },
      // Native shells send an Origin (Tauri webview, Expo plugin); Better Auth requires it.
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", servers.webUrl);
        return fetch(input, { ...init, headers });
      },
    });
    const email = `e2e-${crypto.randomUUID()}@example.test`;
    await api.signUpEmail({ name: "E2E", email, password: "password-e2e-1" });
    expect(token).toBeTruthy();

    const me = await api.me();
    expect(me.bots.map((b) => b.slug)).toEqual(["chief-of-staff"]);
    expect(me.hasModelKey).toBe(false);

    const slots = {
      main: { model: { vendor: "openai", model: "gpt-x" }, effort: "medium" },
      background: null,
      backup: null,
    } as const;
    await expect(api.setModelSlots(slots)).rejects.toMatchObject({ status: 409, code: "model_key_missing" });

    const secretValue = `sk-e2e-${crypto.randomUUID()}`;
    const saved = await api.saveSecret({
      name: "OPENAI_API_KEY",
      kind: "model-key",
      vendor: "openai",
      binding: MODEL_KEY_BINDINGS.openai,
      value: secretValue,
    });
    expect(JSON.stringify(saved)).not.toContain(secretValue);
    await api.setModelSlots({
      main: { model: { vendor: "openai", model: "gpt-x" }, effort: "medium" },
      background: null,
      backup: null,
    });
    expect((await api.me()).hasModelKey).toBe(true);

    // Bearer client: single-use ticket on the socket URL.
    const { ticket } = await api.wsTicket("chief-of-staff");
    const text = `hello duck ${crypto.randomUUID().slice(0, 8)}`;
    const first = await chat(api.chatSocketUrl("chief-of-staff", ticket), {}, text);
    expect(first.chunks.some((c) => c.type === "RUN_ERROR")).toBe(false);
    expect(first.reply).toContain(text);
    expect(first.chunks.some((c) => c.type === "CUSTOM" && c.name === "duckbot.thread-updated")).toBe(true);

    // A ticket works once.
    await expect(chat(api.chatSocketUrl("chief-of-staff", ticket), {}, "again")).rejects.toThrow(/401/);

    // Cookie client (web): the Better Auth session cookie authenticates the upgrade.
    const cookie = `better-auth.session_token=${encodeURIComponent(token ?? "")}`;
    const signed = await fetch(`${servers.webUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: servers.webUrl },
      body: JSON.stringify({ email, password: "password-e2e-1" }),
    });
    const setCookie = signed.headers.get("set-cookie") ?? cookie;
    const second = await chat(
      api.chatSocketUrl("chief-of-staff"),
      { cookie: setCookie.split(";")[0] ?? "" },
      "second message",
    );
    expect(second.reply).toContain("second message");

    // History is persisted server-side.
    const messages = await api.listMessages("chief-of-staff");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);

    // The emulator received the BYOK Key; logs never contain chat text or the key.
    const calls = (await (await fetch(`${servers.emulateUrl}/_ai/calls`)).json()) as unknown[];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const logs = servers.logs();
    expect(logs).not.toContain(text);
    expect(logs).not.toContain(secretValue);

    // No session: the socket is refused.
    await expect(chat(api.chatSocketUrl("chief-of-staff"), {}, "x")).rejects.toThrow(/401/);
  });

  it("returns complete 404 and 500 documents without a client script", async () => {
    for (const [path, status, title] of [
      ["/missing/page", 404, "Page not found"],
      ["/500", 500, "Something went wrong"],
    ] as const) {
      const response = await fetch(servers.webUrl + path);
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const html = await response.text();
      expect(html).toContain(`<title>${status} · ${title} · Duck Bot</title>`);
      expect(html).toContain('href="/"');
      expect(html.includes("Try again")).toBe(status === 500);
      expect(html).not.toContain("<script");
      const dark = await fetch(servers.webUrl + path, { headers: { cookie: "duckbot-theme=dark" } });
      expect(await dark.text()).toMatch(/<html[^>]* class="dark"/);
      const css = html.match(/rel="stylesheet" href="([^"]+)"/)?.[1];
      expect(css).toBeTruthy();
      const styles = await fetch(new URL(css!, servers.webUrl), { headers: { accept: "text/css" } });
      expect(styles.status).toBe(200);
      expect(styles.headers.get("content-type")).toContain("text/css");
    }
    for (const path of ["/", "/sign-in", "/chat/chief-of-staff", "/desktop/signed-in"]) {
      expect((await fetch(servers.webUrl + path)).status, path).toBe(200);
    }
  });

  it("sends security headers and answers unknown API paths with JSON 404 (D8, D9)", async () => {
    const page = await fetch(`${servers.webUrl}/sign-in`);
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    for (const [method, path] of [
      ["GET", "/api/does-not-exist"],
      ["POST", "/api/bots/chief-of-staff/turns"],
    ] as const) {
      const res = await fetch(`${servers.webUrl}${path}`, { method });
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("not_found");
    }
    // Real API routes keep their own answers.
    expect((await fetch(`${servers.webUrl}/api/me`)).status).toBe(401);
  });
});
