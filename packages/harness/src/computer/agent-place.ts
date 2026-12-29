import type { AgentPlace, BrainOverrides } from "@duckbot/domain";
import { codedError } from "../hub/errors";

/**
 * The computer with this ID, if it is in the account of this User now. The ID comes from an app, so a removed computer
 * and one of a different User both give null.
 */
export async function agentPlace(db: D1Database, userId: string, id: string): Promise<AgentPlace | null> {
  const row = await db
    .prepare(
      `SELECT id, NULL AS account FROM desktops WHERE id = ?1 AND user_id = ?2 AND revoked_at IS NULL
       UNION ALL SELECT id, account FROM computers WHERE id = ?1 AND user_id = ?2`,
    )
    .bind(id, userId)
    .first<{ id: string; account: string | null }>();
  if (!row) return null;
  return row.account === null
    ? { id: row.id, kind: "desktop" }
    : { id: row.id, kind: "computer", account: row.account };
}

/**
 * Refuse a Model Slot with a computer that is not in the account. A slot that keeps its computer from `saved` stays
 * valid, so the User can change the other slots after the computer is gone. The start of each Run checks it again.
 */
export async function assertAgentComputer(
  db: D1Database,
  userId: string,
  next: BrainOverrides["agentComputer"],
  saved: BrainOverrides["agentComputer"],
): Promise<void> {
  if (next && next !== saved && !(await agentPlace(db, userId, next)))
    throw codedError("conflict", "This computer is not in your account. Choose another computer.");
}
