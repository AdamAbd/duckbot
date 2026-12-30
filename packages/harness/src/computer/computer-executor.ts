import { codingRunBranch, type CodingAgent } from "@duckbot/domain";
import { errorFields, logEvent } from "../observability/log";
import { ExecutorError, type CodingExecutor, type ExecutorSink, type ExecutorStart } from "../coding/executors";
import { LineBuffer, parseVendorLine, shQuote, vendorCommand } from "../coding/vendors";
import type { InstaboxClient } from "./instabox";

/**
 * Computer executor (Instabox, BYOK). Instabox `exec` returns only when the command ends (at
 * most 600 s, not streamed), so a Run starts in the background (`nohup`) and the executor reads
 * its log by byte offset about once a second: that is the live stream.
 *
 * Layout on the Computer (per Bot working directory):
 *   $HOME/duckbot/<botId>/work          default project (a git repo)
 *   $HOME/duckbot/<botId>/runs/<runId>  one git worktree per Run, on branch `duckbot/<runId>`
 *   $HOME/duckbot/<botId>/runs/<runId>.{log,pid,exit}
 *
 * Output is a branch only: the executor commits inside the worktree, never pushes the default
 * branch. Secret values never reach the Computer: env holds placeholders or proxy settings.
 */

const POLL_CHUNK = 49_152;

export interface ComputerExecutorOptions {
  client: InstaboxClient;
  machineId: string;
  folder?: string;
  botId: string;
  sink: ExecutorSink;
  /** Check the link before accepting a batch, even if the removal RPC has not arrived. */
  linked?: () => Promise<boolean>;
  /** Poll interval (ms). Tests use a short one. */
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Keep the host alive while the poll loop runs (`BotAgent.keepAliveWhile`). */
  keepAlive?: (fn: () => Promise<void>) => void;
}

interface Active {
  agent: CodingAgent | null;
  kind: ExecutorStart["kind"];
  startedAt: number;
  offset: number;
  lines: LineBuffer;
  worktree: string | null;
  cancelled: "user" | "pause_all" | "budget" | "revoked" | null;
  result: { ok: boolean; summary: string } | null;
  stopped: boolean;
}

/** `projectDir` on a Computer: relative to the Bot directory, no `..`, no absolute path. */
export function safeComputerDir(dir: string | null): string | null {
  if (!dir) return null;
  const clean = dir.replace(/^\.?\/+/, "");
  if (dir.startsWith("/") || clean.split("/").some((p) => p === ".." || p === "") || !/^[\w./-]{1,200}$/.test(clean)) {
    throw new ExecutorError("folder_not_allowed", "Use a folder inside the Bot's working directory");
  }
  return (
    clean
      .split("/")
      .filter((part) => part !== ".")
      .join("/") || null
  );
}

function computerProject(folder: string | null, projectDir: string | null) {
  const subfolder = safeComputerDir(projectDir);
  return safeComputerDir([folder, subfolder].filter(Boolean).join("/")) ?? "work";
}

/** The project folder of a Run, for display. It is the folder that `start()` uses. */
export function computerFolder(botId: string, folder: string | null, projectDir: string | null): string {
  return `~/duckbot/${botId.replace(/[^\w-]/g, "")}/${computerProject(folder, projectDir)}`;
}

/** Does a Coding Agent Run get its own worktree and branch? Private chat in the default folder does not. */
export function isolatedOnComputer(
  run: { privateChat?: boolean; projectDir?: string | null },
  folder: string | null,
): boolean {
  return !run.privateChat || computerProject(folder, run.projectDir ?? null) !== "work";
}

export class ComputerExecutor implements CodingExecutor {
  readonly kind = "computer" as const;
  private readonly active = new Map<string, Active>();

  constructor(private readonly o: ComputerExecutorOptions) {}

  private base(): string {
    return `"$HOME/duckbot/${this.o.botId.replace(/[^\w-]/g, "")}"`;
  }

  private sleep(ms: number): Promise<void> {
    return this.o.sleep ? this.o.sleep(ms) : new Promise((r) => setTimeout(r, ms));
  }

  async start(req: ExecutorStart): Promise<{ worktree: string | null; branch: string | null }> {
    const B = this.base();
    const run = req.runId.replace(/[^\w-]/g, "");
    const project = computerProject(this.o.folder ?? null, req.projectDir);
    const P = `${B}/${project}`;
    const git = "git -c user.name='Duck Bot' -c user.email=bot@duckbot.local";
    const isAgent = req.kind === "coding-agent" && req.agent;
    const isolate = isAgent && isolatedOnComputer(req, this.o.folder ?? null);
    const branch = isolate ? (req.branch ?? codingRunBranch(req.runId)) : null;
    const command = isAgent
      ? vendorCommand(req.agent!, req.prompt, { model: req.model, effort: req.effort, speed: req.speed })
      : req.prompt;
    const lines = [
      "set -e",
      // Exported: the background `sh -c` below reads $B.
      `export B=${B}`,
      // Check each component before creating children. Never follow a link left by a previous Run.
      `for D in "$HOME/duckbot" "$B" "$B/runs" "$B/scripts"; do [ ! -L "$D" ] || exit 78; done`,
      `mkdir -p "$B/runs"`,
      `cd -P "$B"`,
      `for D in ${project.split("/").map(shQuote).join(" ")}; do`,
      `  [ ! -L "$D" ] || exit 78`,
      `  mkdir -p -- "$D"`,
      `  cd -P "./$D"`,
      `done`,
      `P=${P}`,
      `[ "$(pwd -P)" = "$P" ] || exit 78`,
    ];
    if (req.file) {
      lines.push(`mkdir -p "$B/scripts"`, `printf '%s' ${shQuote(req.file.content)} > "$B/scripts/${run}.sh"`);
    }
    if (isolate) {
      lines.push(
        `[ -d .git ] || git init -q`,
        `git rev-parse --verify HEAD >/dev/null 2>&1 || ${git} commit -q --allow-empty -m init`,
        `W="$B/runs/${run}"`,
        `git worktree add -q -b ${shQuote(branch!)} "$W" HEAD`,
        `cd "$W"`,
      );
    } else {
      lines.push(`W="$P"`);
    }
    const startedAt = Date.now();
    const inner = req.file ? `sh "$B/scripts/${run}.sh"` : command;
    lines.push(
      // `setsid` (Linux) gives the Run its own process group so Stop kills every child.
      `if command -v setsid >/dev/null 2>&1; then S=setsid; else S=; fi`,
      `$S nohup sh -c ${shQuote(`sh -c ${shQuote(inner)}; echo $? > "$B/runs/${run}.exit"`)} > "$B/runs/${run}.log" 2>&1 < /dev/null &`,
      `echo $! > "$B/runs/${run}.pid"`,
      `echo "$W"`,
    );
    const res = await this.o.client.exec(this.o.machineId, {
      cmd: lines.join("\n"),
      envs: req.env,
      timeoutSeconds: 120,
    });
    if (res.exitCode === 78) throw new ExecutorError("folder_not_allowed", "Use a folder inside the Bot directory.");
    if (res.exitCode !== 0) {
      logEvent("warn", "computer.start_failed", { runId: req.runId, code: String(res.exitCode) });
      throw new ExecutorError(isAgent ? "not_a_git_repo" : "internal", "The Computer could not start this Run");
    }
    const worktree = isAgent && !isolate ? null : (res.stdout.trim().split("\n").pop() ?? null);
    logEvent("info", "computer.started", { runId: req.runId, durationMs: Date.now() - startedAt });
    this.active.set(req.runId, {
      startedAt,
      agent: isAgent ? req.agent : null,
      kind: req.kind,
      offset: 0,
      lines: new LineBuffer(),
      worktree,
      cancelled: null,
      result: null,
      stopped: false,
    });
    const loop = () =>
      this.poll(req.runId).catch(async (error: unknown) => {
        logEvent("warn", "computer.poll_failed", { runId: req.runId, ...errorFields(error) });
        if (!this.active.delete(req.runId)) return;
        // The process can still be running after the connection fails.
        await this.cancel(req.runId, "user").catch(() => undefined);
        await this.o.sink.done(req.runId, {
          status: "failed",
          summary: "Duck Bot lost contact with the Computer. Check the Run before you try again.",
        });
      });
    if (this.o.keepAlive) this.o.keepAlive(loop);
    else void loop();
    return { worktree, branch };
  }

  async input(): Promise<void> {
    // Headless Computer Runs take no follow-up input (vendor sandbox, no interactive prompts).
    throw new ExecutorError("session_not_found", "This Run does not take input");
  }

  async readExitCode(runId: string): Promise<number | null> {
    if (!/^[\w-]+$/.test(runId)) return null;
    // Stop can write an exit file itself. Check for a live process or process group too.
    const result = await this.o.client.exec(this.o.machineId, {
      cmd: [
        "set -e",
        `R=${this.base()}/runs/${runId}`,
        'P=$(cat "$R.pid")',
        'case "$P" in ""|*[!0-9]*|0) exit 1;; esac',
        "S=$(ps -eo pid=,pgid=,stat=)",
        `printf '%s\\n' "$S" | awk -v p="$P" '($1 == p || $2 == p) && $3 !~ /^Z/ {exit 1}'`,
        'cat "$R.exit"',
      ].join("\n"),
      timeoutSeconds: 3,
    });
    if (result.exitCode !== 0 || result.timedOut || result.truncated) return null;
    const code = result.stdout.trim();
    return /^\d{1,3}$/.test(code) && Number(code) <= 255 ? Number(code) : null;
  }

  async cancel(runId: string, reason: "user" | "pause_all" | "budget" | "revoked"): Promise<void> {
    const a = this.active.get(runId);
    if (a) a.cancelled = reason;
    if (reason === "revoked") this.active.delete(runId);
    const B = this.base();
    const run = runId.replace(/[^\w-]/g, "");
    const pid = `"$B/runs/${run}.pid"`;
    await this.o.client.exec(this.o.machineId, {
      cmd: [
        `B=${B}`,
        `if [ -f ${pid} ]; then P=$(cat ${pid});`,
        `kill -TERM -- -$P 2>/dev/null; pkill -TERM -P $P 2>/dev/null; kill -TERM $P 2>/dev/null;`,
        `sleep 1; kill -KILL -- -$P 2>/dev/null; pkill -KILL -P $P 2>/dev/null; kill -KILL $P 2>/dev/null; fi`,
        `[ -f "$B/runs/${run}.exit" ] || echo 143 > "$B/runs/${run}.exit"`,
      ].join("\n"),
      timeoutSeconds: 15,
    });
  }

  private emitLine(runId: string, a: Active, line: string): Promise<void>[] {
    const out: Promise<void>[] = [];
    if (!a.agent) {
      if (line) out.push(this.o.sink.output(runId, { type: "text", text: line }));
      return out;
    }
    if (line.includes("responses_websocket")) return out;
    if (/401 unauthorized|missing bearer/i.test(line)) {
      a.result = { ok: false, summary: "Check the API key in this Sandbox, then try again." };
      return out;
    }
    for (const ev of parseVendorLine(a.agent, line)) {
      if (ev.result) a.result = ev.result;
      if (ev.permission) out.push(this.o.sink.permission(runId, ev.permission));
      else if (ev.text !== undefined || ev.tool)
        out.push(
          this.o.sink.output(runId, {
            type: ev.type,
            ...(ev.text !== undefined ? { text: ev.text } : {}),
            ...(ev.tool ? { tool: ev.tool } : {}),
          }),
        );
    }
    return out;
  }

  private async poll(runId: string): Promise<void> {
    const B = this.base();
    const run = runId.replace(/[^\w-]/g, "");
    let failures = 0;
    let progressAt = 30000;
    for (;;) {
      const a = this.active.get(runId);
      if (!a || a.stopped) return;
      let res;
      try {
        res = await this.o.client.exec(this.o.machineId, {
          cmd: `B=${B}; printf 'X:%s\\n' "$(cat "$B/runs/${run}.exit" 2>/dev/null || echo -)"; tail -c +${a.offset + 1} "$B/runs/${run}.log" 2>/dev/null | head -c ${POLL_CHUNK} | base64 | tr -d '\\n'`,
          timeoutSeconds: 30,
        });
        if (res.exitCode !== 0 || res.timedOut || res.truncated || !res.stdout.startsWith("X:")) {
          throw new Error("The Computer did not return the Run status");
        }
        failures = 0;
      } catch (error) {
        if (++failures >= 3) throw error;
        await this.sleep(this.o.pollMs ?? 1000);
        continue;
      }
      if (!this.active.has(runId)) return;
      const [first = "", b64 = ""] = res.stdout.split("\n");
      const exit = first.startsWith("X:") ? first.slice(2).trim() : "-";
      if ((b64 || exit !== "-") && this.o.linked && !(await this.o.linked())) {
        if (!this.active.has(runId)) return;
        await this.o.sink.done(runId, {
          status: "cancelled",
          summary: "This Computer was removed. Choose another computer.",
        });
        await this.cancel(runId, "revoked").catch(() => logEvent("warn", "coding.cancel_failed", { runId }));
        return;
      }
      if (!this.active.has(runId)) return;
      const bytes = b64 ? Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0)) : new Uint8Array();
      a.offset += bytes.length;
      const durationMs = Date.now() - a.startedAt;
      if (durationMs >= progressAt || exit !== "-") {
        logEvent("info", "computer.progress", {
          runId,
          durationMs,
          bytes: a.offset,
          phase: exit === "-" ? "running" : "completed",
        });
        progressAt = durationMs + 30000;
      }
      for (const line of a.lines.push(bytes)) await Promise.all(this.emitLine(runId, a, line));
      if (!this.active.has(runId)) return;
      if (exit !== "-" && bytes.length < POLL_CHUNK) {
        for (const line of a.lines.flush()) await Promise.all(this.emitLine(runId, a, line));
        await this.finish(runId, a, Number(exit));
        return;
      }
      await this.sleep(this.o.pollMs ?? 1000);
    }
  }

  private async finish(runId: string, a: Active, exitCode: number): Promise<void> {
    a.stopped = true;
    this.active.delete(runId);
    let commit: string | undefined;
    if (a.agent && a.worktree) {
      const res = await this.o.client
        .exec(this.o.machineId, {
          cmd: `cd ${shQuote(a.worktree)} && git add -A && (git -c user.name='Duck Bot' -c user.email=bot@duckbot.local commit -q -m ${shQuote(`Duck Bot Run ${runId}`)} >/dev/null 2>&1 || true) && git rev-parse --short HEAD`,
          timeoutSeconds: 60,
        })
        .catch(() => null);
      commit = res?.exitCode === 0 ? res.stdout.trim().split("\n").pop() : undefined;
    }
    const status = a.cancelled
      ? a.cancelled === "budget"
        ? "timed_out"
        : "cancelled"
      : exitCode === 0 && (a.result?.ok ?? true)
        ? "succeeded"
        : exitCode === 124
          ? "timed_out"
          : "failed";
    await this.o.sink.done(runId, {
      status,
      exitCode,
      ...(a.agent && a.worktree ? { branch: codingRunBranch(runId) } : {}),
      ...(commit ? { commit } : {}),
      ...(a.result?.summary ? { summary: a.result.summary } : {}),
    });
  }
}
