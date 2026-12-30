import { CodingAgent, type DetectedAgent, type AgentChoice, type AgentPlace } from "@duckbot/domain";
import { codedError } from "../hub/errors";

export function disabledAgents(value: string = "{}"): CodingAgent[] {
  const flags = JSON.parse(value) as Record<string, number>;
  return CodingAgent.options.filter((agent) => flags[agent] === 1 || flags[agent] === 2);
}

/** Missing means added and on. Earlier switches use 1 for off. A removed Coding Agent (2) also blocks Runs. */
export function removedAgents(value = "{}"): CodingAgent[] {
  const flags = JSON.parse(value) as Record<string, number>;
  return CodingAgent.options.filter((agent) => flags[agent] === 2);
}

/** Detection never adds a removed Coding Agent again. Only Add needs to know which ones are still installed. */
export function visibleAgents(agents: DetectedAgent[], removed: CodingAgent[]) {
  return {
    agents: agents.filter((a) => !removed.includes(a.agent)),
    availableAgents: agents.filter((a) => a.installed && removed.includes(a.agent)).map((a) => a.agent),
  };
}

export function setAgentEnabled(db: D1Database, userId: string, id: string, agent: CodingAgent, enabled: boolean) {
  return changeAgent(db, userId, id, agent, enabled ? "on" : "off");
}

export function setAgentAdded(db: D1Database, userId: string, id: string, agent: CodingAgent, added: boolean) {
  return changeAgent(db, userId, id, agent, added ? "add" : "remove");
}

/** A stale switch cannot add a removed Coding Agent. Add cannot override a later Turn off. */
async function changeAgent(
  db: D1Database,
  userId: string,
  id: string,
  agent: CodingAgent,
  action: "add" | "remove" | "on" | "off",
) {
  const update =
    action === "on" || action === "add"
      ? "json_remove(disabled_agents, ?3)"
      : action === "off"
        ? "json_set(disabled_agents, ?3, 1)"
        : "json_set(disabled_agents, ?3, 2)";
  const target = id.startsWith("dsk_") ? "desktops" : "computers";
  const condition = action === "add" ? "= 2" : "!= 2";
  const sql = `UPDATE ${target} SET disabled_agents = ${update} WHERE id = ?1 AND user_id = ?2
      ${target === "desktops" ? "AND revoked_at IS NULL" : ""}
      AND COALESCE(json_extract(disabled_agents, ?3), 0) ${condition}`;
  const result = await db
    .prepare(sql)
    .bind(id, userId, "$." + agent)
    .run();
  if (!result.meta.changes) {
    if (!(await agentPlace(db, userId, id))) throw codedError("conflict", "This computer is not in your account.");
    throw codedError(
      "conflict",
      action === "add" ? "This coding agent is already on the list." : "This coding agent was removed.",
    );
  }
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
