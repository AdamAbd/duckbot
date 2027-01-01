import type { ApiClient } from "@duckbot/data";
import { HOUR_MS } from "@duckbot/domain";

const visits = new WeakMap<ApiClient, Map<string, number | "pending">>();

/** A notification link and a Surface open can arrive together. Share their request. */
export async function reportUserActivity(api: ApiClient, userId: string): Promise<void> {
  const users = visits.get(api) ?? new Map<string, number | "pending">();
  const last = users.get(userId);
  const now = Date.now();
  if (last === "pending" || (last !== undefined && now - last < HOUR_MS)) return;
  visits.set(api, users);
  users.set(userId, "pending");
  try {
    await api.userActivity();
    users.set(userId, now);
  } catch {
    users.delete(userId);
  }
}
