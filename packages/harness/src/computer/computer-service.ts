import {
  availableCapabilities,
  INSTABOX_DEFAULT_API,
  ComputerColor,
  ComputerFolders,
  selectedComputerFolder,
  type ComputerAction,
  DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES,
  type ComputerStatus,
  type ComputerView,
  type DetectedAgent,
} from "@duckbot/domain";
import { checkRelease, cloudAgents } from "./agent-updates";
import { ExecutorError } from "../coding/executors";
import { logEvent } from "../observability/log";
import { disabledAgents, removedAgents, visibleAgents } from "./agent-place";
import { freeColor } from "./computer-color";
import { computerStatusOf, InstaboxClient, InstaboxError, isKeyRejected } from "./instabox";
import { detectScript, parseDetect } from "../coding/vendors";

/**
 * One Instabox machine per User and account, BYOK. The `computers` row in D1 holds the machine id
 * and last status; the User's Instabox API key stays in Vault (`INSTABOX_API_KEY`, bound to the
 * Instabox API host). Default idle auto-pause: 30 minutes. Org Secrets are selected on the
 * machine (`secrets: "all"`), so Coding Agents see placeholders, never values.
 */

export interface ComputerServiceDeps {
  db: D1Database;
  kv: KVNamespace;
  userId: string;
  account?: string;
  /** The Instabox key from Vault, or null when not saved. Never logged. */
  apiKey: () => Promise<string | null>;
  baseUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
}

interface ComputerRow {
  disabled_agents: string;
  folders: string | null;
  folder_revision: number;
  folder: string;
  id: string;
  external_id: string;
  name: string;
  color?: string | null;
  status: string;
  auto_pause_minutes: number;
  created_at: number;
}

type FolderChange = Extract<ComputerAction, { action: "folder" | "add-folder" | "remove-folder" }>;
type FolderUse = { name: string; paths: string[]; legacy?: string };

function folderList(row: ComputerRow) {
  const path = row.folder ?? "work";
  return row.folders ? ComputerFolders.parse(JSON.parse(row.folders)) : [{ id: path, path }];
}

const TEMPLATES = ["universal", "agent-browser"];

export async function unlinkComputer(db: D1Database, userId: string, account: string, id: string): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM computers WHERE user_id=?1 AND account=?2 AND id=?3")
    .bind(userId, account, id)
    .run();
  return result.meta.changes > 0;
}

export class ComputerService {
  constructor(private readonly d: ComputerServiceDeps) {}

  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private async row(): Promise<ComputerRow | null> {
    return (
      (await this.d.db
        .prepare("SELECT * FROM computers WHERE user_id = ?1 AND account = ?2 LIMIT 1")
        .bind(this.d.userId, this.d.account ?? "PRIMARY")
        .first<ComputerRow>()) ?? null
    );
  }

  /** Unlink the exact Computer. Its machine, files and key stay with the User. */
  async remove(id: string): Promise<boolean> {
    return unlinkComputer(this.d.db, this.d.userId, this.d.account ?? "PRIMARY", id);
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
    return `computer-agents:${this.d.userId}${this.d.account && this.d.account !== "PRIMARY" ? ":" + this.d.account : ""}`;
  }

  async view(refresh = true): Promise<ComputerView> {
    const client = await this.client();
    const row = await this.row();
    let status: ComputerStatus = row ? (row.status as ComputerStatus) : "none";
    let problem: ComputerView["problem"];
    if (client && row && refresh) {
      try {
        const m = await client.getMachine(row.external_id);
        status = computerStatusOf(m.state);
        if (status !== row.status) {
          await this.setStatus(row.id, status);
          if (status === "running") await this.scan(client, row.external_id, row.id).catch(() => undefined);
        }
      } catch (error) {
        // Keep the last known state in D1 so a transient failure does not disable future Runs.
        status = "error";
        problem = isKeyRejected(error) ? "key_rejected" : "unreachable";
      }
    }
    const saved = await this.d.kv
      .get<{ computerId?: string; agents: DetectedAgent[]; checkedAt: string }>(this.agentsKey(), "json")
      .catch(() => null);
    // Older checks lack an ID. Never use a check from before this link.
    const cached =
      row && saved && (saved.computerId ? saved.computerId === row.id : Date.parse(saved.checkedAt) > row.created_at)
        ? saved
        : null;
    const folders = row ? folderList(row) : [];
    return {
      account: this.d.account ?? "PRIMARY",
      folder: row ? folders[0]?.path : "work",
      folders,
      folderRevision: row?.folder_revision,
      legacyBotFolders: !!row && !row.folders,
      hasKey: client !== null,
      capabilities: availableCapabilities(),
      status,
      ...(problem ? { problem } : {}),
      computer: row
        ? {
            id: row.id,
            name: row.name,
            color: ComputerColor.safeParse(row.color).data,
            autoPauseMinutes: row.auto_pause_minutes,
            createdAt: new Date(row.created_at).toISOString(),
          }
        : null,
      disabledAgents: disabledAgents(row?.disabled_agents),
      ...visibleAgents(
        cloudAgents(cached?.agents ?? [], row?.disabled_agents, cached ? Date.parse(cached.checkedAt) : 0),
        removedAgents(row?.disabled_agents),
      ),
      checkedAt: cached?.checkedAt ?? null,
    };
  }

  /** Verify access with the User's key. Linking does not wake or change the machine. */
  async attach(machine: string): Promise<ComputerView> {
    const client = await this.client();
    if (!client) throw new Error("[conflict] Add your Instabox API key first");
    if (await this.row()) throw new Error("[conflict] You already have a Computer");
    const m = await client.getMachine(machine);
    if (!m.id || !m.name || !m.state) throw new Error("[conflict] Check the Computer name or ID");
    await this.record(
      m.id,
      m.name,
      computerStatusOf(m.state),
      m.autoSuspendAfterSeconds === undefined
        ? DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES
        : Math.round(m.autoSuspendAfterSeconds / 60),
    );
    return this.view(false);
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
        if (error instanceof InstaboxError) {
          if (error.status === 403 && error.code === "template_not_allowed" && templateId !== TEMPLATES.at(-1))
            continue;
          throw error;
        }
        throw new Error("[conflict] Instabox did not create the Computer");
      }
    }
    if (!op?.machineId || op.state === "failed") throw new Error("[conflict] Instabox did not create the Computer");
    await this.record(op.machineId, name, "creating", DEFAULT_COMPUTER_AUTO_PAUSE_MINUTES);
    logEvent("info", "computer.created", { userId: this.d.userId });
    return this.view();
  }

  private async record(machineId: string, name: string, status: ComputerStatus, minutes: number) {
    const result = await this.d.db
      .prepare(
        `INSERT INTO computers (id,user_id,provider,external_id,name,status,auto_pause_minutes,created_at,account,color,folders) SELECT ?1,?2,'instabox',?3,?4,?5,?6,?7,?8,${freeColor("?2")},?9 WHERE NOT EXISTS (SELECT 1 FROM computers WHERE user_id = ?2 AND account = ?8)`,
      )
      .bind(
        `cmp_${crypto.randomUUID()}`,
        this.d.userId,
        machineId,
        name,
        status,
        minutes,
        this.now(),
        this.d.account ?? "PRIMARY",
        JSON.stringify([{ id: crypto.randomUUID(), path: "work" }]),
      )
      .run();
    if (result.meta.changes === 0) throw new Error("[conflict] You already have a Computer");
  }

  /** Read the revision before the active Runs. A new Run must change it before launch. */
  async editFolder(input: FolderChange, usage: (computerId: string, legacy: boolean) => Promise<FolderUse[]>) {
    const row = await this.row();
    if (!row) throw new Error("[conflict] Link a Computer first");
    if (row.id !== input.computerId || row.folder_revision !== input.folderRevision)
      throw new Error("[conflict] The Computer or folders changed. Refresh Computers.");
    const folders = folderList(row);
    const bots = await usage(row.id, !row.folders);
    // Before the first edit, a Bot can have its own Working folder outside the default.
    if (!row.folders)
      for (const { legacy } of bots) {
        if (legacy && !folders.some((f) => f.path === legacy)) folders.push({ id: legacy, path: legacy });
      }
    const target =
      input.action === "remove-folder" ? input.folder : input.action === "folder" ? input.previous : undefined;
    const check = (users: FolderUse[]) => {
      if (!target) return;
      const busy = users.find((b) => b.paths.some((path) => path === target || path.startsWith(target + "/")));
      if (busy) throw new Error("[conflict] In use by " + busy.name + ". Stop the Run first.");
    };
    check(bots);
    if (input.action !== "remove-folder" && folders.some((f) => f.path === input.folder))
      throw new Error("[conflict] This folder is already in the list.");
    if (input.action !== "add-folder") {
      const index = folders.findIndex((f) => f.id === input.folderId && f.path === target);
      if (index === -1) throw new Error("[conflict] The folder changed. Refresh Computers.");
      if (input.action === "remove-folder") folders.splice(index, 1);
      else folders[index]!.path = input.folder;
    } else folders.push({ id: crypto.randomUUID(), path: input.folder });
    const result = await this.d.db
      .prepare(
        "UPDATE computers SET folder=?1, folders=?2, folder_revision=folder_revision+1 WHERE user_id=?3 AND id=?4 AND folder_revision=?5",
      )
      .bind(folders[0]?.path ?? "work", JSON.stringify(folders), this.d.userId, row.id, row.folder_revision)
      .run();
    if (!result.meta.changes) {
      check(await usage(row.id, false));
      throw new Error("[conflict] A Run started or the folders changed. Refresh Computers.");
    }
    return this.view(false);
  }

  async folderId(path: string, expectedId: string | undefined) {
    const row = await this.row();
    if (!row) return;
    // Only legacy Computers accept a path alone. A new folder can reuse a removed folder's path.
    if (row.folders !== null && expectedId === undefined) return;
    return folderList(row).find((f) => f.path === path && (expectedId === undefined || f.id === expectedId))?.id;
  }

  async wake(): Promise<ComputerView> {
    const running = await this.ensureRunning();
    if (!running) throw new Error("[conflict] The Computer is not ready. Check its status.");
    await this.scan(running.client, running.machineId, running.computerId).catch(() => undefined);
    return this.view(false);
  }

  async pause(): Promise<ComputerView> {
    const client = await this.client();
    const row = await this.row();
    if (!client || !row) throw new Error("[conflict] Set up a Computer first");
    const current = await client.getMachine(row.external_id);
    if (current.state === "running") await client.waitForSuccess(await client.suspend(row.external_id));
    const updated = await this.view();
    if (updated.status !== "paused") throw new Error("[conflict] The Computer did not pause. Check its status.");
    return updated;
  }

  /** Install and login detection (versions and status commands only, never token files). */
  async detect(wake = true): Promise<ComputerView> {
    if (!wake) {
      // The state of the machine now, not the one that the Surface or D1 has.
      const view = await this.view();
      if (view.status !== "running") return view;
    }
    const running = await this.ensureRunning();
    if (!running) throw new Error("[conflict] Set up a Computer first");
    await this.scan(running.client, running.machineId, running.computerId);
    return this.view();
  }

  private async scan(client: InstaboxClient, machineId: string, computerId: string) {
    const checkedAt = new Date(this.now()).toISOString();
    const res = await client.exec(machineId, { cmd: detectScript(), timeoutSeconds: 60 });
    if (res.exitCode !== 0 || res.timedOut || res.truncated) {
      throw new Error("[conflict] The Computer could not check Coding Agents. Try again.");
    }
    const agents = parseDetect(res.stdout) as DetectedAgent[];
    if (this.d.baseUrl === INSTABOX_DEFAULT_API)
      await Promise.allSettled(agents.map((a) => checkRelease(a, this.d.fetch ?? fetch)));
    await this.d.kv.put(this.agentsKey(), JSON.stringify({ computerId, agents, checkedAt }));
  }

  /** Machine ready for a Run: wakes it when paused. Null when no Computer or no key. */
  async ensureRunning(wake = true): Promise<{
    client: InstaboxClient;
    machineId: string;
    computerId: string;
    folder: string;
    name: string;
  } | null> {
    const client = await this.client();
    const row = await this.row();
    if (!client || !row) return null;
    const m = await client.getMachine(row.external_id);
    let status = computerStatusOf(m.state);
    if (wake && status === "paused" && m.state !== "suspending") {
      const op = m.state === "stopped" ? await client.start(row.external_id) : await client.resume(row.external_id);
      await client.waitForSuccess(op);
      status = computerStatusOf((await client.getMachine(row.external_id)).state);
    }
    if (status !== row.status) await this.setStatus(row.id, status);
    if (status !== "running") return null;
    return { client, machineId: row.external_id, computerId: row.id, folder: row.folder ?? "work", name: row.name };
  }

  /** Name and folder of the Computer (no network call, no wake). */
  async describe(legacy?: string, id?: string) {
    const row = await this.row();
    if (!row) return null;
    const folder = !row.folders && legacy ? legacy : selectedComputerFolder(folderList(row), legacy, id)?.path;
    if (!folder) throw new ExecutorError("folder_not_allowed", "Add a folder to this Computer first.");
    return {
      computerId: row.id,
      name: row.name,
      folder,
      // The Bot has already saved a starting Run. An edit either sees it, loses the revision
      // check, or wins first. In that last case, never launch with the old list.
      confirm: async () => {
        const result = await this.d.db
          .prepare(
            "UPDATE computers SET folder_revision=folder_revision+1 WHERE user_id=?1 AND id=?2 AND folders IS ?3 AND folder=?4",
          )
          .bind(this.d.userId, row.id, row.folders, row.folder)
          .run();
        if (!result.meta.changes)
          throw new ExecutorError(
            "folder_not_allowed",
            "The Computer folders changed. Check the folder and try again.",
          );
      },
    };
  }

  /** A Computer exists and the key is saved (no network call, no wake). */
  async available(): Promise<boolean> {
    const row = await this.row();
    if (!row || row.status === "error") return false;
    return (await this.d.apiKey().catch(() => null)) !== null;
  }
}
