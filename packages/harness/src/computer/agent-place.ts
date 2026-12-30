import { CodingAgent, type AgentChoice, type AgentPlace } from "@duckbot/domain";
import { codedError } from "../hub/errors";

export function disabledAgents(value: string = "{}"): CodingAgent[] {
  const flags = JSON.parse(value) as Record<string, number>;
  return CodingAgent.options.filter((agent) => flags[agent] === 1);
}

/** Change only this switch, even when another Surface changes a different one at the same time. */
export async function setAgentEnabled(
  db: D1Database,
  userId: string,
  id: string,
  agent: CodingAgent,
  enabled: boolean,
) {
  const update = enabled ? "json_remove(disabled_agents, ?3)" : "json_set(disabled_agents, ?3, 1)";
  const sql = id.startsWith("dsk_")
    ? `UPDATE desktops SET disabled_agents = ${update} WHERE id = ?1 AND user_id = ?2 AND revoked_at IS NULL`
    : `UPDATE computers SET disabled_agents = ${update} WHERE id = ?1 AND user_id = ?2`;
  const result = await db
    .prepare(sql)
    .bind(id, userId, "$." + agent)
    .run();
  if (!result.meta.changes) throw codedError("conflict", "This computer is not in your account.");
}

/**
 * The computer with this ID, if it is in the account of this User now. The ID comes from an app, so a removed computer
 * and one of a different User both give null.
 */
export async function agentPlace(
  db: D1Database,
  userId: string,
  id: string,
): Promise<(AgentPlace & { disabledAgents: CodingAgent[] }) | null> {
  const row = await db
    .prepare(
      `SELECT id, disabled_agents, NULL AS account FROM desktops WHERE id = ?1 AND user_id = ?2 AND revoked_at IS NULL
       UNION ALL SELECT id, disabled_agents, account FROM computers WHERE id = ?1 AND user_id = ?2`,
    )
    .bind(id, userId)
    .first<{ id: string; disabled_agents: string; account: string | null }>();
  if (!row) return null;
  const disabled = disabledAgents(row.disabled_agents);
  return row.account === null
    ? { id: row.id, disabledAgents: disabled, kind: "desktop" }
    : { id: row.id, disabledAgents: disabled, kind: "computer", account: row.account };
}

/**
 * Refuse a Model Slot with a computer that is not in the account. A slot that keeps its computer from `saved` stays
 * valid, so the User can change the other slots after the computer is gone. The start of each Run checks it again.
 */
export async function assertAgentComputer(
  db: D1Database,
  userId: string,
  next: AgentChoice,
  saved: AgentChoice,
): Promise<void> {
  const { agent, agentComputer: id } = next;
  if (!agent || !id || (id === saved.agentComputer && agent === saved.agent)) return;
  const place = await agentPlace(db, userId, id);
  if (!place && id !== saved.agentComputer)
    throw codedError("conflict", "This computer is not in your account. Choose another computer.");
  if (place?.disabledAgents.includes(agent))
    throw codedError("conflict", "This coding agent is off. Choose another coding agent.");
  if (agent === "opencode" && place?.kind === "computer") throw codedError("conflict", "OpenCode needs a Desktop.");
  if (agent === "agy" && place?.kind === "computer") throw codedError("conflict", "Antigravity needs a Desktop.");
}
