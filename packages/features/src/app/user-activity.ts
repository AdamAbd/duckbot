import type { ApiClient } from "@duckbot/data";
import { HOUR_MS } from "@duckbot/domain";

const visits = new Map<string, number | "pending">();

/** A notification link and a Surface open can arrive together. Share their request. */
export async function reportUserActivity(api: ApiClient, userId: string): Promise<void> {
  const last = visits.get(userId);
  const now = Date.now();
  if (last === "pending" || (last !== undefined && now - last < HOUR_MS)) return;
  visits.set(userId, "pending");
  try {
    await api.userActivity();
    visits.set(userId, now);
  } catch {
    visits.delete(userId);
  }
}
