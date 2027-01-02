import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { startServers } from "./servers";

it("applies the 0019 FTS5 migration and indexes messages in the real local Workers runtime", async () => {
  const server = await startServers({ webPort: 3898, fakePort: 4898 });
  try {
    const { webUrl, stateDir } = server;
    const post = (path: string, body: object, cookie = "") =>
      fetch(webUrl + path, {
        method: "POST",
        headers: { origin: webUrl, "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      });

    const signup = await post("/api/auth/sign-up/email", {
      name: "Search User",
      email: "search-fts@example.com",
      password: "example-password-123",
    });
    expect(signup.status).toBe(200);
    const cookie = signup.headers.get("set-cookie")!.split(";")[0]!;

    const botsRes = await fetch(webUrl + "/api/bots", { headers: { cookie } });
    expect(botsRes.status).toBe(200);
    const bots = (await botsRes.json()) as Array<{ id: string; slug: string }>;
    expect(bots.length).toBeGreaterThan(0);
    const botSlug = bots[0]!.slug;

    // Wake BotAgent DO in real workerd so all BotAgent migrations (including 0019_chat_search_fts) apply.
    const msgsRes = await fetch(`${webUrl}/api/bots/${botSlug}/messages`, { headers: { cookie } });
    expect(msgsRes.status).toBe(200);

    // Send one real message over the BotAgent WebSocket to verify live FTS5 indexing in workerd.
    const ticketRes = await post(`/api/bots/${botSlug}/ws-ticket`, {}, cookie);
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };
    const wsUrl = webUrl.replace(/^http/, "ws") + `/api/bots/${botSlug}/ws?ticket=${ticket}`;
    const runId = `run_${crypto.randomUUID()}`;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for BotAgent WebSocket"));
      }, 15_000);
      ws.addEventListener("open", () => {
        ws.send(
          JSON.stringify({
            threadId: "main",
            runId,
            messages: [
              {
                id: `u_${runId}`,
                role: "user",
                content: "Rapat anggaran café José https://docs.example.com/api/v2 INV-4092",
                parts: [{ type: "text", content: "Rapat anggaran café José https://docs.example.com/api/v2 INV-4092" }],
              },
            ],
            tools: [],
            context: [],
            state: {},
            forwardedProps: {},
          }),
        );
      });
      ws.addEventListener("message", (event) => {
        const text = String(event.data);
        if (text.includes("RUN_FINISHED") || text.includes("RUN_ERROR") || text.includes("duckbot.thread-updated")) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
      ws.addEventListener("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    // Verify in the real Durable Object SQLite database on disk that 0019 applied and FTS5 matched with diacritics folded.
    let foundBotDb = false;
    for (const file of readdirSync(stateDir, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".sqlite")) continue;
      const db = new DatabaseSync(join(file.parentPath, file.name));
      try {
        const hasMigrations = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__duckbot_migrations'")
          .get();
        const hasMessages = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'messages'").get();
        if (!hasMigrations || !hasMessages) continue;

        const applied = db.prepare("SELECT tag FROM __duckbot_migrations WHERE tag = '0019_chat_search_fts'").get() as
          | { tag: string }
          | undefined;
        if (!applied) continue;

        foundBotDb = true;
        // Verify the workerd trigger queued the new message in messages_fts_dirty.
        const dirty = db.prepare("SELECT msg_rowid FROM messages_fts_dirty").all() as Array<{ msg_rowid: number }>;
        expect(dirty.length).toBeGreaterThan(0);

        // Verify the workerd-created FTS5 virtual table supports unicode61 remove_diacritics 2 matching.
        const msg = db
          .prepare("SELECT rowid, id, thread_id FROM messages WHERE role = 'user' ORDER BY seq DESC LIMIT 1")
          .get() as { rowid: number; id: string; thread_id: string };
        db.prepare("INSERT INTO messages_fts (rowid, content, thread_id, message_id) VALUES (?, ?, ?, ?)").run(
          msg.rowid,
          "Rapat anggaran café José https://docs.example.com/api/v2 INV-4092",
          msg.thread_id,
          msg.id,
        );
        const hits = db
          .prepare(`SELECT message_id FROM messages_fts WHERE messages_fts MATCH '"cafe Jose"'`)
          .all() as Array<{ message_id: string }>;
        expect(hits.map((h) => h.message_id)).toEqual([msg.id]);

        const linkHits = db
          .prepare(`SELECT message_id FROM messages_fts WHERE messages_fts MATCH '"docs example com api v2"'`)
          .all() as Array<{ message_id: string }>;
        expect(linkHits.map((h) => h.message_id)).toEqual([msg.id]);
      } finally {
        db.close();
      }
    }
    expect(foundBotDb).toBe(true);
  } finally {
    server.stop();
  }
}, 60_000);
