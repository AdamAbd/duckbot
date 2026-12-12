import {
  DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES,
  type ComputerStatus,
  type ComputerView,
  type DetectedAgent,
} from "@duckbot/domain";
import { logEvent } from "../observability/log";
import { computerStatusOf, InstaboxClient, InstaboxError } from "./instabox";
import { detectScript, parseDetect } from "../coding/vendors";

/**
 * One Computer (Instabox machine) per User, BYOK. The `computers` row in D1 holds the machine id
 * and last status; the User's Instabox API key stays in Vault (`INSTABOX_API_KEY`, bound to the
 * Instabox API host). Default idle auto-pause: 30 minutes. Org Secrets are selected on the
 * machine (`secrets: "all"`), so Coding Agents see placeholders, never values.
 */

export interface ComputerServiceDeps {
  db: D1Database;
  kv: KVNamespace;
  userId: string;
  /** The Instabox key from Vault, or null when not saved. Never logged. */
  apiKey: () => Promise<string | null>;
  baseUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
}

interface ComputerRow {
  id: string;
  external_id: string;
  name: string;
  status: string;
  auto_pause_minutes: number;
  created_at: number;
}

const TEMPLATES = ["universal", "agent-browser"];

export class ComputerService {
  constructor(private readonly d: ComputerServiceDeps) {}

  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private async row(): Promise<ComputerRow | null> {
    return (
      (await this.d.db
        .prepare("SELECT * FROM computers WHERE user_id = ?1 ORDER BY created_at LIMIT 1")
        .bind(this.d.userId)
        .first<ComputerRow>()) ?? null
    );
  }

  private async setStatus(id: string, status: string): Promise<void> {
    await this.d.db.prepare("UPDATE computers SET status = ?1 WHERE id = ?2").bind(status, id).run();
  }

  async client(): Promise<InstaboxClient | null> {
    const apiKey = await this.d.apiKey();
    if (!apiKey) return null;
    return new InstaboxClient({ apiKey, baseUrl: this.d.baseUrl, ...(this.d.fetch ? { fetch: this.d.fetch } : {}) });
  }

  private agentsKey(): string {
    return `computer-agents:${this.d.userId}`;
  }

  async view(refresh = true): Promise<ComputerView> {
    const client = await this.client();
    const row = await this.row();
    let status: ComputerStatus = row ? (row.status as ComputerStatus) : "none";
    if (client && row && refresh) {
      try {
        const m = await client.getMachine(row.external_id);
        status = computerStatusOf(m.state);
        if (status !== row.status) await this.setStatus(row.id, status);
      } catch (error) {
        if (error instanceof InstaboxError && error.status === 404) status = "error";
      }
    }
    const cached = await this.d.kv
      .get<{ agents: DetectedAgent[]; checkedAt: string }>(this.agentsKey(), "json")
      .catch(() => null);
    return {
      hasKey: client !== null,
      status,
      computer: row
        ? {
            id: row.id,
            name: row.name,
            autoPauseMinutes: row.auto_pause_minutes,
            createdAt: new Date(row.created_at).toISOString(),
          }
        : null,
      agents: cached?.agents ?? [],
      checkedAt: cached?.checkedAt ?? null,
    };
  }

  /** Create the one Computer of this User (or return the existing one). */
  async create(): Promise<ComputerView> {
    const client = await this.client();
    if (!client) throw new Error("[conflict] Add your Instabox API key first");
    const existing = await this.row();
    if (existing) return this.view();
    const name = `duckbot-${
      this.d.userId
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 12) || "computer"
    }`;
    let op: Awaited<ReturnType<InstaboxClient["createMachine"]>> | null = null;
    for (const templateId of TEMPLATES) {
      try {
        op = await client.createMachine({
          name,
          templateId,
          autoSuspendAfterSeconds: DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES * 60,
          metadata: { app: "duckbot" },
          secrets: "all",
        });
        break;
      } catch (error) {
        // The free plan creates only some templates (`403 template_not_allowed`).
        if (error instanceof InstaboxError && error.status === 403 && templateId !== TEMPLATES.at(-1)) continue;
        throw new Error("[conflict] Instabox did not create the Computer");
      }
    }
    if (!op) throw new Error("[conflict] Instabox did not create the Computer");
    const id = `cmp_${crypto.randomUUID()}`;
    await this.d.db
      .prepare(
        "INSERT INTO computers (id, user_id, provider, external_id, name, status, auto_pause_minutes, created_at) VALUES (?1, ?2, 'instabox', ?3, ?4, 'creating', ?5, ?6)",
      )
      .bind(id, this.d.userId, op.machineId, name, DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES, this.now())
      .run();
    logEvent("info", "computer.created", { userId: this.d.userId });
    return this.view();
  }

  async wake(): Promise<ComputerView> {
    const client = await this.client();
    const row = await this.row();
    if (!client || !row) throw new Error("[conflict] Set up a Computer first");
    const m = await client.getMachine(row.external_id);
    if (computerStatusOf(m.state) !== "running") {
      const op = await client.resume(row.external_id);
      await client.operation(op.id, 25).catch(() => undefined);
    }
    return this.view();
  }

  async pause(): Promise<ComputerView> {
    const client = await this.client();
    const row = await this.row();
    if (!client || !row) throw new Error("[conflict] Set up a Computer first");
    const op = await client.suspend(row.external_id);
    await client.operation(op.id, 25).catch(() => undefined);
    return this.view();
  }

  /** Install and login detection (versions and status commands only, never token files). */
  async detect(): Promise<ComputerView> {
    const running = await this.ensureRunning();
    if (!running) throw new Error("[conflict] Set up a Computer first");
    const res = await running.client.exec(running.machineId, { cmd: detectScript(), timeoutSeconds: 60 });
    const agents = parseDetect(res.stdout) as DetectedAgent[];
    await this.d.kv.put(this.agentsKey(), JSON.stringify({ agents, checkedAt: new Date(this.now()).toISOString() }));
    return this.view();
  }

  /** Machine ready for a Run: wakes it when paused. Null when no Computer or no key. */
  async ensureRunning(): Promise<{ client: InstaboxClient; machineId: string; computerId: string } | null> {
    const client = await this.client();
    const row = await this.row();
    if (!client || !row) return null;
    const m = await client.getMachine(row.external_id);
    let status = computerStatusOf(m.state);
    if (status === "paused") {
      const op = await client.resume(row.external_id);
      await client.operation(op.id, 25).catch(() => undefined);
      status = "running";
    }
    if (status !== row.status) await this.setStatus(row.id, status);
    if (status === "error") return null;
    return { client, machineId: row.external_id, computerId: row.id };
  }

  /** A Computer exists and the key is saved (no network call, no wake). */
  async available(): Promise<boolean> {
    const row = await this.row();
    if (!row || row.status === "error") return false;
    return (await this.d.apiKey().catch(() => null)) !== null;
  }
}
