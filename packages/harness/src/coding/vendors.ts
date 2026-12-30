import type { CodingAgent, SessionEventType } from "@duckbot/domain";

/**
 * Official, unmodified vendor CLIs as Duck Bot runs them on a Computer (the Desktop daemon has
 * its own runner, bridge-protocol.md §6.2). Headless only, vendor sandbox on, never a login
 * token: on the Computer the BYOK key reaches the CLI only as an Instabox Secret placeholder or
 * through an Agent Vault proxy session.
 *
 * - Claude Code: `claude -p --output-format stream-json --verbose --permission-mode acceptEdits`
 *   (edits inside the worktree only; no interactive prompts in a headless Computer Run).
 * - Codex: `codex exec --json --sandbox workspace-write --skip-git-repo-check`.
 * - Antigravity: `agy -p` (text output). Scheduled `agy` needs a local login, so it runs on a
 *   Desktop only (ADR 0005 defaults block BYOK for `agy`).
 */

/** Single-quote a value for `sh`. */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export const VENDOR_BINARIES: Record<CodingAgent, string> = {
  "claude-code": "claude",
  codex: "codex",
  agy: "agy",
  opencode: "opencode",
};

/** Command line that runs one Coding Agent task headless in the current directory. */
export function vendorCommand(
  agent: CodingAgent,
  prompt: string,
  options: { effort?: string; maxTurns?: number; model?: string; speed?: "fast" } = {},
) {
  const p = shQuote(prompt);
  switch (agent) {
    case "claude-code":
      return [
        "claude --bare -p",
        p,
        "--output-format stream-json --verbose --permission-mode acceptEdits",
        options.effort ? `--effort ${shQuote(options.effort)}` : "",
        options.maxTurns ? `--max-turns ${options.maxTurns}` : "",
        options.model ? `--model ${shQuote(options.model)}` : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "codex":
      return [
        'test -n "$CODEX_API_KEY" || test -n "$OPENAI_API_KEY" || { echo "Missing bearer"; exit 1; }; CODEX_API_KEY="${CODEX_API_KEY:-$OPENAI_API_KEY}" codex exec --json --sandbox workspace-write --skip-git-repo-check',
        options.model ? `--model ${shQuote(options.model)}` : "",
        options.effort ? `-c ${shQuote("model_reasoning_effort=" + JSON.stringify(options.effort))}` : "",
        options.speed ? `-c ${shQuote('service_tier="fast"')}` : "",
        p,
      ]
        .filter(Boolean)
        .join(" ");
    case "opencode":
      throw new Error("OpenCode needs a Desktop");
    case "agy":
      return `agy -p ${p}`;
  }
}

/**
 * Detection without tokens: `--version` for install, the vendor's own status command for login.
 * Output is one line per agent: `<agent> <installed 0|1> <version> <login>`.
 */
export function detectScript(): string {
  const line = (agent: CodingAgent, bin: string, status: string) =>
    `if command -v ${bin} >/dev/null 2>&1; then v=$(${bin} --version 2>/dev/null | head -n1 | tr -cd '0-9A-Za-z.+-' | cut -c1-40); ` +
    `if ${status} >/dev/null 2>&1; then l=signed_in; else l=signed_out; fi; echo "${agent} 1 \${v:-unknown} $l"; ` +
    `else echo "${agent} 0 - unknown"; fi`;
  return [
    line("claude-code", "claude", "claude auth status"),
    line("codex", "codex", '(test -n "$CODEX_API_KEY" || test -n "$OPENAI_API_KEY")'),
    line("agy", "agy", "agy auth status"),
  ].join("; ");
}

export function parseDetect(stdout: string) {
  const out: Array<{
    agent: CodingAgent;
    installed: boolean;
    version?: string;
    login: "signed_in" | "signed_out" | "unknown";
    authMethods: Array<"api_key" | "local_login">;
  }> = [];
  for (const line of stdout.split("\n")) {
    const [agent, installed, version, login] = line.trim().split(/\s+/);
    if (agent !== "claude-code" && agent !== "codex" && agent !== "agy") continue;
    const isInstalled = installed === "1";
    out.push({
      agent,
      installed: isInstalled,
      ...(isInstalled && version && version !== "-" ? { version } : {}),
      login: login === "signed_in" || login === "signed_out" ? login : "unknown",
      // On a Computer only BYOK through Secret placeholders is used.
      authMethods: isInstalled && agent !== "agy" ? ["api_key"] : [],
    });
  }
  return out;
}

export interface ParsedLine {
  type: SessionEventType;
  text?: string;
  tool?: string;
  /** Final result line: summary text and success flag. */
  result?: { ok: boolean; summary: string };
  /** A permission prompt (fake CLIs and interactive vendors). */
  permission?: {
    requestId: string;
    tool: string;
    summary: string;
    detail?: string;
    command?: string;
    input?: Record<string, unknown>;
  };
  /** Claude Code `control_request` (`can_use_tool`): the vendor request id and tool input to echo back. */
  vendorRequest?: { id: string; input: unknown };
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Apply output limits only after the harness redacts the complete value. */
export function clipComputerOutput(type: SessionEventType, text: string): string {
  const limits = { text: 16_000, stderr: 16_000, tool_call: 2000, tool_result: 4000, diff: 4000, status: 2000 };
  return clip(text, limits[type]);
}

/** Turn one output line of a vendor CLI into zero or more Run output events. */
export function parseVendorLine(agent: CodingAgent, line: string): ParsedLine[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  if (!trimmed.startsWith("{")) return [{ type: "text", text: trimmed }];
  if (agent === "agy") return parseGeneric(trimmed);
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return [{ type: "text", text: trimmed }];
  }
  const type = typeof event.type === "string" ? event.type : "";

  // Claude Code stream-json host protocol (`--permission-prompt-tool stdio`), as the Desktop
  // daemon parses it (apps/desktop/src-tauri/src/bridge/vendors.rs).
  if (type === "control_request") {
    const request = (event.request ?? {}) as Record<string, unknown>;
    const id = typeof event.request_id === "string" ? event.request_id : null;
    if (!id || request.subtype !== "can_use_tool") return [];
    const tool = String(request.tool_name ?? "tool").slice(0, 100);
    const input = (request.input ?? {}) as Record<string, unknown>;
    const summary = typeof input.description === "string" ? input.description : `Use ${tool}`;
    const shown = ["command", "file_path", "url"].find((k) => typeof input[k] === "string");
    const detail = shown ? String(input[shown]) : JSON.stringify(input);
    // The description of a shell command is the summary.
    const rest = Object.entries(input).filter(([k]) => k !== shown && !(tool === "Bash" && k === "description"));
    return [
      {
        type: "status",
        permission: {
          requestId: id,
          tool,
          summary: clip(summary, 500),
          detail: clip(detail, 3999),
          command: detail,
          ...(shown && rest.length > 0 ? { input: Object.fromEntries(rest) } : {}),
        },
        vendorRequest: { id, input },
      },
    ];
  }

  if (type === "permission_request") {
    return [
      {
        type: "status",
        permission: {
          requestId: String(event.request_id ?? event.requestId ?? ""),
          tool: String(event.tool ?? "tool").slice(0, 100),
          summary: clip(String(event.summary ?? "Allow this action?"), 500),
          ...(event.detail ? { detail: clip(String(event.detail), 3999), command: String(event.detail) } : {}),
        },
      },
    ];
  }

  if (agent === "claude-code") {
    if (type === "system") return [{ type: "status", text: "Started" }];
    if (type === "assistant" || type === "user") {
      const message = event.message as { content?: Array<Record<string, unknown>> } | undefined;
      const out: ParsedLine[] = [];
      for (const part of message?.content ?? []) {
        if (part.type === "text" && typeof part.text === "string") out.push({ type: "text", text: part.text });
        else if (part.type === "tool_use")
          out.push({
            type: "tool_call",
            tool: String(part.name ?? "tool"),
            text: JSON.stringify(part.input ?? {}),
          });
        else if (part.type === "tool_result") {
          const content = typeof part.content === "string" ? part.content : JSON.stringify(part.content ?? "");
          out.push({ type: "tool_result", text: content });
        }
      }
      return out;
    }
    if (type === "result") {
      const ok = event.subtype === "success" && event.is_error !== true;
      return [{ type: "status", result: { ok, summary: String(event.result ?? "") } }];
    }
    return [];
  }

  // Codex `exec --json` (JSONL thread events).
  const item = event.item as Record<string, unknown> | undefined;
  if (type === "item.completed" && item) {
    if (item.type === "agent_message") return [{ type: "text", text: String(item.text ?? "") }];
    if (item.type === "command_execution")
      return [{ type: "tool_result", tool: "shell", text: String(item.aggregated_output ?? item.command ?? "") }];
    if (item.type === "file_change") return [{ type: "diff", text: JSON.stringify(item.changes ?? []) }];
    return [];
  }
  if (type === "item.started" && item?.type === "command_execution")
    return [{ type: "tool_call", tool: "shell", text: String(item.command ?? "") }];
  if (type === "turn.completed") return [{ type: "status", result: { ok: true, summary: "" } }];
  if (type === "turn.failed" || type === "error")
    return [
      {
        type: "status",
        result: {
          ok: false,
          summary: String((event.error as { message?: string })?.message ?? event.message ?? ""),
        },
      },
    ];
  return [];
}

/** Splits a byte stream into complete lines. Keeps the partial last line. */
export class LineBuffer {
  private rest = "";
  private readonly decoder = new TextDecoder();

  push(bytes: Uint8Array): string[] {
    this.rest += this.decoder.decode(bytes, { stream: true });
    const lines = this.rest.split("\n");
    this.rest = lines.pop() ?? "";
    return lines;
  }

  flush(): string[] {
    const tail = this.rest + this.decoder.decode();
    this.rest = "";
    return tail ? [tail] : [];
  }
}

/** Antigravity stream-json (schema not frozen): text-like fields become `text`, `result` ends a turn. */
function parseGeneric(line: string): ParsedLine[] {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return [{ type: "text", text: line }];
  }
  if (v.type === "result") {
    return [{ type: "status", result: { ok: v.is_error !== true, summary: String(v.result ?? "") } }];
  }
  const text = ["text", "content", "message", "delta"].map((k) => v[k]).find((x): x is string => typeof x === "string");
  return text !== undefined ? [{ type: "text", text }] : [{ type: "status", text: line }];
}
