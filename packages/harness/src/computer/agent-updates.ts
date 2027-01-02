import type { CodingAgent, DetectedAgent } from "@duckbot/domain";
import type { InstaboxClient } from "./instabox";

function version(text: string) {
  return text.match(/(?:^|[^0-9.])(\d{1,9}\.\d{1,9}\.\d{1,9})(?![0-9.])/u)?.[1];
}

function newer(candidate: string, old: string) {
  return candidate.localeCompare(old, "en", { numeric: true }) > 0;
}

export async function checkRelease(item: DetectedAgent, read: typeof fetch) {
  if (!item.installed || !item.version || !["claude-code", "codex"].includes(item.agent)) return;
  const current = version(item.version);
  if (!current) return;
  item.version = current;
  // The official npm packages. GitHub permits only 60 requests per hour and address, and Workers share addresses.
  const name = item.agent === "codex" ? "@openai/codex" : "@anthropic-ai/claude-code";
  const res = await read(`https://registry.npmjs.org/${name}/latest`, {
    headers: { "User-Agent": "DuckBot" },
    signal: AbortSignal.timeout(4000),
    redirect: "manual",
  });
  if (!res.ok) return;
  const data = (await res.json()) as { version?: unknown };
  const latest = typeof data.version === "string" ? version(data.version) : null;
  if (latest && newer(latest, current)) item.latestVersion = latest;
}

export async function updateInstalled(client: InstaboxClient, machine: string, agent: CodingAgent) {
  if (agent !== "claude-code" && agent !== "codex") return null;
  const check = async () => {
    const r = await client.exec(machine, {
      cmd: agent === "codex" ? "codex --version" : "claude --version",
      timeoutSeconds: 5,
    });
    return r.exitCode === 0 && !r.timedOut && !r.truncated ? version(r.stdout) : null;
  };
  const old = await check();
  if (!old) return null;
  const result = await client.exec(machine, {
    cmd: agent === "codex" ? "codex update >/dev/null 2>&1" : "claude update >/dev/null 2>&1",
    timeoutSeconds: 120,
  });
  if (result.exitCode !== 0 || result.timedOut) return null;
  const after = await check();
  return after && newer(after, old) ? after : null;
}

// The same D1 row serializes claimAgent and the update reservation. The Run is visible before its claim.
export class CloudUpdate {
  private readonly path: string;
  constructor(
    private db: D1Database,
    private user: string,
    private id: string,
    agent: CodingAgent,
  ) {
    this.path = "$.update_" + agent;
  }
  async queue(revision: number) {
    const result = await this.db
      .prepare(`UPDATE computers SET disabled_agents=json_set(disabled_agents,?3,json_object('revision',?4+1,'state','waiting'))
      WHERE id=?1 AND user_id=?2 AND COALESCE(json_extract(disabled_agents,?3||'.revision'),0)=?4
      AND (COALESCE(json_extract(disabled_agents,?3||'.state'),'') NOT IN ('waiting','updating')
        OR json_extract(disabled_agents,?3||'.until') < unixepoch())`)
      .bind(this.id, this.user, this.path, revision)
      .run();
    return result.meta.changes === 1;
  }
  async resume(busy: () => Promise<boolean>, execute: () => Promise<string | null>) {
    const pending = await this.db
      .prepare(
        "SELECT json_extract(disabled_agents,?3||'.revision') AS revision FROM computers WHERE id=?1 AND user_id=?2 AND json_extract(disabled_agents,?3||'.state')='waiting'",
      )
      .bind(this.id, this.user, this.path)
      .first<{ revision: number }>();
    if (!pending) return;
    const transition = async (from: string, to: string, installed: string | null = null) => {
      const result = await this.db
        .prepare(`UPDATE computers SET disabled_agents=json_set(disabled_agents,?3||'.state',?6,?3||'.version',?7,?3||'.until',unixepoch()+180,?3||'.finished',?8)
        WHERE id=?1 AND user_id=?2 AND json_extract(disabled_agents,?3||'.state')=?4 AND json_extract(disabled_agents,?3||'.revision')=?5`)
        .bind(this.id, this.user, this.path, from, pending.revision, to, installed, Date.now())
        .run();
      return result.meta.changes === 1;
    };
    try {
      if (await busy()) return;
    } catch {
      await transition("waiting", "failed");
      return;
    }
    if (!(await transition("waiting", "updating"))) return;
    const result = await execute().catch(() => null);
    await transition("updating", result ? "done" : "failed", result);
  }
}

export function cloudAgents(agents: DetectedAgent[], flags = "{}", checkedAt = 0) {
  const updates = JSON.parse(flags) as Record<
    string,
    {
      revision: number;
      state: DetectedAgent["updateState"] | "done";
      version?: string;
      until?: number;
      finished?: number;
    }
  >;
  return agents.map((item) => {
    const u = updates["update_" + item.agent];
    if (!u) return item;
    const next = { ...item, updateRevision: u.revision };
    if (u.state !== "done")
      next.updateState = u.state === "updating" && u.until && u.until * 1000 < Date.now() ? "failed" : u.state;
    else if (u.version && item.version && (u.finished ?? 0) > checkedAt && newer(u.version, item.version)) {
      next.version = u.version;
      if (!item.latestVersion || !newer(item.latestVersion, u.version)) delete next.latestVersion;
    }
    return next;
  });
}
