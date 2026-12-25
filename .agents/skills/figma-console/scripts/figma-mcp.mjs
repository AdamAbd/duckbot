#!/usr/bin/env node
import fs from "node:fs";

const ENDPOINT = "https://figma-console-mcp.southleft.com/mcp";
const SESSION_FILE = "/tmp/figma-mcp-session.json";

function getToken() {
  const token = process.env.FIGMA_ACCESS_TOKEN;
  if (!token) {
    console.error("Missing FIGMA_ACCESS_TOKEN environment variable.");
    process.exit(1);
  }
  return token;
}

function loadSession() {
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveSession(data) {
  fs.writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2));
}

async function rpc(method, params = {}, { sessionId = null, isNotification = false } = {}) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${getToken()}`,
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;

  const body = isNotification ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: Date.now(), method, params };

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const newSessionId = res.headers.get("mcp-session-id") || sessionId;
  const contentType = res.headers.get("content-type") || "";
  const text = await res.text();

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
  }

  if (isNotification || !text.trim()) {
    return { sessionId: newSessionId, result: null };
  }

  if (contentType.includes("text/event-stream")) {
    const events = [];
    for (const block of text.split(/\r?\n\r?\n/)) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      if (dataLines.length > 0) {
        try {
          events.push(JSON.parse(dataLines.join("\n")));
        } catch {
          events.push(dataLines.join("\n"));
        }
      }
    }
    const last =
      events.findLast((event) => event && typeof event === "object" && ("result" in event || "error" in event)) ??
      events.at(-1);
    return { sessionId: newSessionId, result: last };
  }

  return { sessionId: newSessionId, result: JSON.parse(text) };
}

async function ensureSession(forceNew = false) {
  const existing = loadSession();
  if (!forceNew && existing.sessionId) return existing.sessionId;

  const { sessionId, result } = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "duckbot-figma-cli", version: "1.0.0" },
  });

  if (result?.error) {
    throw new Error(`Initialize failed: ${JSON.stringify(result.error)}`);
  }

  if (sessionId) {
    saveSession({ sessionId, serverInfo: result?.result?.serverInfo, createdAt: new Date().toISOString() });
    await rpc("notifications/initialized", {}, { sessionId, isNotification: true }).catch(() => {});
  }
  return sessionId;
}

const [cmd, ...args] = process.argv.slice(2);

if (cmd === "init") {
  const sid = await ensureSession(true);
  console.log(JSON.stringify({ ok: true, sessionId: sid }, null, 2));
} else if (cmd === "list") {
  const sid = await ensureSession(false);
  const { result } = await rpc("tools/list", {}, { sessionId: sid });
  const tools = result?.result?.tools ?? [];
  const filter = args[0]?.toLowerCase();
  const filtered = filter
    ? tools.filter(
        (tool) => tool.name.toLowerCase().includes(filter) || (tool.description || "").toLowerCase().includes(filter),
      )
    : tools;
  console.log(`Total tools: ${tools.length} (showing ${filtered.length})`);
  for (const tool of filtered) {
    console.log(`- ${tool.name}: ${(tool.description || "").split("\n")[0].slice(0, 120)}`);
  }
} else if (cmd === "call") {
  const toolName = args[0];
  const toolArgs = args[1] ? JSON.parse(args[1]) : {};
  if (!toolName) {
    console.error('Usage: figma-mcp.mjs call <toolName> [\'{"arg":"val"}\']');
    process.exit(1);
  }
  const sid = await ensureSession(false);
  const { result } = await rpc("tools/call", { name: toolName, arguments: toolArgs }, { sessionId: sid });
  console.log(JSON.stringify(result, null, 2));
} else if (cmd === "screenshot") {
  const outPath = args[0] || "/tmp/figma-screenshot.png";
  const toolArgs = args[1] ? JSON.parse(args[1]) : {};
  const sid = await ensureSession(false);
  const { result } = await rpc(
    "tools/call",
    { name: "figma_capture_screenshot", arguments: toolArgs },
    { sessionId: sid },
  );
  const content = result?.result?.content ?? [];
  const imageItem = content.find((item) => item.type === "image" && item.data);
  if (!imageItem) {
    console.error("No image returned:", JSON.stringify(result, null, 2));
    process.exit(1);
  }
  fs.writeFileSync(outPath, Buffer.from(imageItem.data, "base64"));
  const textItem = content.find((item) => item.type === "text");
  console.log(
    JSON.stringify({ ok: true, outputPath: outPath, bytes: fs.statSync(outPath).size, meta: textItem?.text }, null, 2),
  );
} else {
  console.log(
    "Usage:\n  figma-mcp.mjs init\n  figma-mcp.mjs list [filter]\n  figma-mcp.mjs call <toolName> ['{json}']\n  figma-mcp.mjs screenshot [outPath] ['{json}']",
  );
}
