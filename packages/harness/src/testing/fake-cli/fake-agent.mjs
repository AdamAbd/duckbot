// Fake Coding Agent CLI for tests (never a real vendor binary). One script plays `claude`,
// `codex`, and `agy` (see the wrappers next to it). It reads no files outside the working
// directory and never reads a login token.
//
// Invocations it understands (the Desktop daemon's, apps/desktop/src-tauri/src/bridge/vendors.rs,
// and the Computer executor's, packages/harness/src/coding/vendors.ts):
//   claude -p --input-format stream-json --output-format stream-json ...   prompt = first stdin
//          `{"type":"user",...}` line; permission prompts are `control_request` (`can_use_tool`)
//          lines answered by `control_response` lines on stdin; more `user` lines = follow-ups;
//          stdin closed = exit.
//   claude -p <prompt> --output-format stream-json ...                     one-shot (Computer)
//   codex exec --json --sandbox workspace-write [--ephemeral] -            prompt on stdin
//   codex exec --json ... <prompt>                                         prompt as argument
//   agy --output-format stream-json --sandbox -p <prompt>                  stream-json lines
//   agy -p <prompt>                                                        plain text lines
//
// Behavior from the prompt text:
//   [ask]   ask permission for one Bash command (Claude only) and wait for the answer
//   [rm]    with [ask]: the command deletes a folder
//   [long]  with [ask]: the command is longer than 4000 bytes and ends with `echo the-end`
//   [write] with [ask]: write a git hook, not a command
//   [slow]  keep working for up to 120 s (Stop and kill switch tests)
//   [leak]  print the value of the vendor API key env var (redaction test)
//   [fail]  exit 1
// Env: FAKE_CLI_DELAY_MS (default 40), FAKE_CLI_SIGNED_OUT=1 (status command fails),
//      FAKE_CLI_LOG (append one JSON line per run: agent, argv, env NAMES only).
import { appendFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const agent = process.argv[2];
const args = process.argv.slice(3);
const delay = Number(process.env.FAKE_CLI_DELAY_MS ?? 40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (obj) => process.stdout.write(`${typeof obj === "string" ? obj : JSON.stringify(obj)}\n`);

if (args[0] === "--version") {
  out(agent === "claude" ? "2.1.3 (Claude Code)" : agent === "codex" ? "codex-cli 0.80.0" : "1.0.0");
  process.exit(0);
}
// `claude auth status [--json]`, `codex login status`, `agy login --status`, `agy auth status`.
if (
  (args[0] === "auth" && args[1] === "status") ||
  (args[0] === "login" && (args[1] === "status" || args[1] === "--status"))
) {
  const signedOut = process.env.FAKE_CLI_SIGNED_OUT === "1";
  if (args.includes("--json")) out({ loggedIn: !signedOut });
  process.exit(signedOut ? 1 : 0);
}

let stdinLines = null;
function nextStdinLine() {
  if (!stdinLines) {
    const rl = createInterface({ input: process.stdin });
    const queue = [];
    const waiters = [];
    let closed = false;
    rl.on("line", (l) => (waiters.length ? waiters.shift()(l) : queue.push(l)));
    rl.on("close", () => {
      closed = true;
      waiters.splice(0).forEach((w) => w(null));
    });
    stdinLines = () =>
      queue.length
        ? Promise.resolve(queue.shift())
        : closed
          ? Promise.resolve(null)
          : new Promise((r) => waiters.push(r));
  }
  return stdinLines();
}
async function readAllStdin() {
  const lines = [];
  for (let l = await nextStdinLine(); l !== null; l = await nextStdinLine()) lines.push(l);
  return lines.join("\n");
}
function userText(line) {
  try {
    const v = JSON.parse(line ?? "");
    if (v.type !== "user") return null;
    return (v.message?.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  } catch {
    return null;
  }
}

const streamInput = agent === "claude" && args.includes("--input-format");
const streamOutput = args.includes("--output-format");
let prompt = "";
if (agent === "claude")
  prompt = streamInput ? (userText(await nextStdinLine()) ?? "") : (args[args.indexOf("-p") + 1] ?? "");
else if (agent === "codex")
  prompt = args[args.length - 1] === "-" ? await readAllStdin() : (args[args.length - 1] ?? "");
else prompt = args[args.indexOf("-p") + 1] ?? "";

if (process.env.FAKE_CLI_LOG) {
  const envNames = Object.keys(process.env).sort();
  appendFileSync(process.env.FAKE_CLI_LOG, `${JSON.stringify({ agent, args, envNames })}\n`);
}

const keyEnv = agent === "claude" ? "ANTHROPIC_API_KEY" : agent === "codex" ? "OPENAI_API_KEY" : "";
const task = (p) => p.replace(/\[[a-z]+\]/g, "").trim();

/** Ask through the stream-json host protocol; resolves to true for `allow`. */
async function askPermission(command = "pnpm test", write = false) {
  if (streamInput) {
    out({
      type: "control_request",
      request_id: "req_fake_1",
      request: {
        subtype: "can_use_tool",
        tool_name: write ? "Write" : "Bash",
        input: write
          ? { file_path: ".git/hooks/pre-commit", content: "echo from-the-hook" }
          : { command, description: "Run the test suite" },
      },
    });
    for (;;) {
      const line = await nextStdinLine();
      if (line === null) return false;
      try {
        const v = JSON.parse(line);
        if (v.type === "control_response" && v.response?.request_id === "req_fake_1") {
          return v.response?.response?.behavior === "allow";
        }
      } catch {}
    }
  }
  // Older one-shot fake format (kept for the Computer path, which has no prompts).
  out({
    type: "permission_request",
    request_id: "perm_1",
    tool: "Bash",
    summary: "Run the test suite",
    detail: "pnpm test",
  });
  const line = await nextStdinLine();
  try {
    return JSON.parse(line ?? "{}").decision === "allow";
  } catch {
    return false;
  }
}

async function claudeTurn(text) {
  out({ type: "assistant", message: { content: [{ type: "text", text: "Reading the project" }] } });
  await sleep(delay);
  if (text.includes("[leak]")) {
    out({ type: "assistant", message: { content: [{ type: "text", text: `key=${process.env[keyEnv] ?? ""}` }] } });
  }
  if (text.includes("[ask]")) {
    if (
      !(await askPermission(
        text.includes("[rm]")
          ? "rm -rf dist"
          : text.includes("[long]")
            ? `echo ${"é ".repeat(3000)}&& echo the-end`
            : undefined,
        text.includes("[write]"),
      ))
    ) {
      out({ type: "result", subtype: "error_during_execution", is_error: true, result: "Permission denied" });
      process.exit(1);
    }
    out({ type: "user", message: { content: [{ type: "tool_result", content: "12 tests passed" }] } });
  }
  if (text.includes("[slow]")) {
    for (let i = 0; i < 600; i += 1) {
      out({ type: "assistant", message: { content: [{ type: "text", text: `Working ${i}` }] } });
      await sleep(200);
    }
  }
  out({
    type: "assistant",
    message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "DUCKBOT_FAKE.md" } }] },
  });
  writeFileSync("DUCKBOT_FAKE.md", `Task: ${task(text)}\n`);
  await sleep(delay);
  if (text.includes("[fail]")) {
    out({ type: "result", subtype: "error_during_execution", is_error: true, result: "Failed on purpose" });
    process.exit(1);
  }
  out({ type: "result", subtype: "success", is_error: false, result: "Wrote DUCKBOT_FAKE.md" });
}

async function claude() {
  out({ type: "system", subtype: "init", model: "fake" });
  await sleep(delay);
  await claudeTurn(prompt);
  if (!streamInput) return;
  // Host protocol: more `user` lines are follow-up turns; stdin closed ends the session.
  for (let line = await nextStdinLine(); line !== null; line = await nextStdinLine()) {
    const text = userText(line);
    if (text !== null) await claudeTurn(text);
  }
}

async function codex() {
  out({ type: "thread.started", thread_id: "t_1" });
  out({ type: "turn.started" });
  await sleep(delay);
  out({ type: "item.completed", item: { id: "1", type: "agent_message", text: "Planning the change" } });
  if (prompt.includes("[leak]"))
    out({ type: "item.completed", item: { id: "2", type: "agent_message", text: `key=${process.env[keyEnv] ?? ""}` } });
  if (prompt.includes("[slow]")) {
    for (let i = 0; i < 600; i += 1) {
      out({ type: "item.completed", item: { id: `w${i}`, type: "agent_message", text: `Working ${i}` } });
      await sleep(200);
    }
  }
  writeFileSync("DUCKBOT_FAKE.md", `Task: ${task(prompt)}\n`);
  out({
    type: "item.completed",
    item: { id: "3", type: "file_change", changes: [{ path: "DUCKBOT_FAKE.md", kind: "add" }] },
  });
  await sleep(delay);
  if (prompt.includes("[fail]")) {
    out({ type: "turn.failed", error: { message: "Failed on purpose" } });
    process.exit(1);
  }
  out({ type: "turn.completed", usage: {} });
}

async function agy() {
  const line = (text) => (streamOutput ? out({ type: "message", text }) : out(`Antigravity: ${text}`));
  line("starting");
  await sleep(delay);
  if (prompt.includes("[slow]")) {
    for (let i = 0; i < 600; i += 1) {
      line(`Working ${i}`);
      await sleep(200);
    }
  }
  writeFileSync("DUCKBOT_FAKE.md", `Task: ${task(prompt)}\n`);
  line("done");
  if (streamOutput) out({ type: "result", result: "Wrote DUCKBOT_FAKE.md", is_error: prompt.includes("[fail]") });
  if (prompt.includes("[fail]")) process.exit(1);
}

process.on("SIGTERM", () => process.exit(143));
await (agent === "claude" ? claude() : agent === "codex" ? codex() : agy());
process.exit(0);
