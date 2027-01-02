const key = "duckbot:backup-lease";
export type Lease = { id: string; until: number };
export type Page = { tables: { name: string; rows: Record<string, unknown>[] }[]; next?: string };

export function activeBackup(storage: DurableObjectStorage) {
  const lease = storage.kv.get<Lease & { alarm?: number | null }>(key);
  return lease && lease.until > Date.now() ? lease : undefined;
}
export function pause(storage: DurableObjectStorage, lease: Lease, alarm?: number | null) {
  const current = activeBackup(storage);
  if ((current && current.id !== lease.id) || lease.until <= Date.now() || lease.until > Date.now() + 90000)
    throw new Error("Backup unavailable");
  storage.kv.put(key, { ...lease, alarm });
}
export function resume(storage: DurableObjectStorage, id: string) {
  if (storage.kv.get<Lease>(key)?.id === id) storage.kv.delete(key);
}
export async function waitForBackup(storage: DurableObjectStorage) {
  while (activeBackup(storage)) await new Promise((resolve) => setTimeout(resolve, 250));
}

// A cursor belongs to one lease. No application table changes while it is open.
export async function backupPage(storage: DurableObjectStorage, id: string, cursor?: string): Promise<Page> {
  const lease = activeBackup(storage);
  if (!lease || lease.id !== id) throw new Error("Backup expired");
  const alarm = lease.alarm === undefined ? await storage.getAlarm() : lease.alarm;
  const { sql, kv } = storage;
  const tables: Page["tables"] = [];
  const state: { table: number; after?: number; kv?: string } = cursor ? JSON.parse(cursor) : { table: 0 };
  const names = sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name",
    )
    .toArray()
    .map((r) => r.name)
    .filter(
      (name) =>
        name !== "messages_fts" &&
        !name.startsWith("messages_fts_") &&
        ![
          "push_subscriptions",
          "mcp_sign_ins",
          "pairing_tries",
          "data_downloads",
          "data_download_entries",
          "data_download_parts",
        ].includes(name),
    );
  let size = 0;
  const more = () => ({ tables, next: JSON.stringify(state) });
  for (; state.table < names.length; state.table++) {
    const name = names[state.table]!;
    if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error("Unknown table");
    const rows: Record<string, unknown>[] = [];
    tables.push({ name, rows });
    // The SDK owns tables without rowid and can use composite primary keys.
    // Seek through long application histories. Scan SDK tables in primary key order.
    const seek = [
      "messages",
      "turn_chunks",
      "turns",
      "work_steps",
      "activity_log",
      "coding_run_output",
      "group_messages",
      "channel_posts",
    ].includes(name);
    const statement = seek
      ? 'SELECT rowid AS __position,* FROM "' + name + '" WHERE rowid>? ORDER BY rowid'
      : 'SELECT * FROM "' + name + '" LIMIT -1 OFFSET ?';
    for (const { __position, ...row } of sql.exec(statement, state.after ?? (seek ? Number.MIN_SAFE_INTEGER : 0))) {
      state.after = seek ? Number(__position) : (state.after ?? 0) + 1;
      if (name === "settings" && row.key === "openDesktops") continue;
      if (name === "cf_agents_jobs" && row.fn === "deliverWaitingChat") continue;
      rows.push(row);
      size += JSON.stringify(row).length;
      if (size >= 512000 || rows.length >= 1000) return more();
    }
    delete state.after;
  }
  const rows: Record<string, unknown>[] = [];
  tables.push({ name: "@kv", rows });
  for (const [k, value] of kv.list({ startAfter: state.kv })) {
    if (k === key || k === state.kv || k.startsWith("duckbot:waiting:")) continue;
    rows.push({ key: k, value });
    state.kv = k;
    size += JSON.stringify(value)?.length ?? 0;
    if (size >= 512000) return more();
  }
  tables.push({ name: "@alarm", rows: [{ alarm }] });
  return { tables };
}

export type BackupObject = {
  pauseBackup(lease: Lease): Promise<void>;
  readBackup(id: string, cursor?: string): Promise<Page>;
  resumeBackup(id: string): Promise<void>;
};

// Keep native async signatures for Agent RPC. Hooks that initialize the object must still run on wake.
export function gateBackup(prototype: object) {
  for (const name of Object.getOwnPropertyNames(prototype)) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
    const fn = descriptor?.value;
    if (
      !descriptor ||
      fn?.constructor?.name !== "AsyncFunction" ||
      name.endsWith("Backup") ||
      name === "onStart" ||
      name === "onMessage"
    )
      continue;
    Object.defineProperty(prototype, name, {
      ...descriptor,
      value: async function (this: { ctx: DurableObjectState; env: { BACKUPS?: R2Bucket } }, ...args: unknown[]) {
        if (this.env?.BACKUPS && activeBackup(this.ctx.storage)) await waitForBackup(this.ctx.storage);
        return fn.apply(this, args);
      },
    });
  }
}
