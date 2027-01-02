import {
  interactiveBrain,
  computerAssignment,
  type BotSettings,
  type ComputerView,
  type DesktopView,
  type ModelSlots,
  agentNeedsDesktop,
  CodingAgent,
  type DetectedAgent,
  type AgentChoice,
  type AgentPlace,
} from "@duckbot/domain";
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

function targetOf(id: string) {
  return id.startsWith("dsk_") ? "desktops" : "computers";
}

/**
 * A removal can read the D1 revision after a claim but before the Durable Object saves the Model.
 * Refuse that read. A read before the claim is safe because the claim changes the revision.
 */
export class AgentAssignmentGuard {
  private saving = false;

  assertIdle() {
    if (this.saving) throw codedError("conflict", "The Main model is changing. Check the Bots again.");
  }

  async save<T>(work: () => Promise<T>): Promise<T> {
    this.assertIdle();
    this.saving = true;
    try {
      return await work();
    } finally {
      this.saving = false;
    }
  }
}

/** Each Run or new Main model invalidates a concurrent removal on this computer. */
export async function claimAgent(db: D1Database, userId: string, id: string, agent: CodingAgent) {
  const table = targetOf(id);
  const result = await db
    .prepare(`UPDATE ${table} SET disabled_agents=json_set(disabled_agents, ?4, COALESCE(json_extract(disabled_agents, ?4),0)+1)
    WHERE id=?1 AND user_id=?2 ${table === "desktops" ? "AND revoked_at IS NULL" : ""}
    AND json_extract(disabled_agents, ?3) IS NULL
    AND (COALESCE(json_extract(disabled_agents, ?5||'.state'),'') NOT IN ('waiting','updating') OR json_extract(disabled_agents,?5||'.until') < unixepoch())`)
    .bind(id, userId, "$." + agent, "$.revision_" + agent, "$.update_" + agent)
    .run();
  return result.meta.changes === 1;
}

export async function assertAgentUnused(
  agent: CodingAgent,
  source: DesktopView | ComputerView,
  slots: ModelSlots,
  bots: { name: string; busy: boolean; settings: BotSettings }[],
  listDesktops: () => Promise<DesktopView[]>,
) {
  const busy = bots.find((b) => b.busy);
  if (busy) throw codedError("conflict", "Stop the Run of " + busy.name + " first.");
  // Main can move to another Desktop while the route reads Computers or checks the Bots.
  // Resolve the default from the same relay as a Main save, immediately before the revision check.
  const needsDefault =
    "presence" in source &&
    bots.some(({ settings }) => {
      if (settings.execution !== "desktop" || settings.desktopId) return false;
      const choice = interactiveBrain(slots, settings.brain);
      return choice.agent === agent && !choice.agentComputer;
    });
  const desktops = needsDefault ? await listDesktops() : [];
  const main = bots.find((b) => computerAssignment(b.settings, slots, source, desktops).agent === agent);
  if (main) throw codedError("conflict", "Choose another Main model for " + main.name + " first.");
}

/** Read the revision before checking the Bots. A Run can start during that check. */
export async function setAgentAdded(
  db: D1Database,
  userId: string,
  id: string,
  agent: CodingAgent,
  added: boolean,
  assertUnused: () => Promise<void>,
) {
  if (added) return changeAgent(db, userId, id, agent, "add");
  const table = targetOf(id);
  const row = await db
    .prepare(`SELECT COALESCE(json_extract(disabled_agents, ?3),0) AS revision FROM ${table}
    WHERE id=?1 AND user_id=?2 ${table === "desktops" ? "AND revoked_at IS NULL" : ""}`)
    .bind(id, userId, "$.revision_" + agent)
    .first<{ revision: number }>();
  if (!row) throw codedError("conflict", "This computer is not in your account.");
  await assertUnused();
  return changeAgent(db, userId, id, agent, "remove", row.revision);
}

/** A stale switch cannot add a removed Coding Agent. Add cannot override a later Turn off. */
async function changeAgent(
  db: D1Database,
  userId: string,
  id: string,
  agent: CodingAgent,
  action: "add" | "remove" | "on" | "off",
  revision?: number,
) {
  const update =
    action === "on" || action === "add"
      ? "json_remove(disabled_agents, ?3)"
      : action === "off"
        ? "json_set(disabled_agents, ?3, 1)"
        : "json_set(disabled_agents, ?3, 2)";
  const target = targetOf(id);
  const condition = action === "add" ? "= 2" : "!= 2";
  const sql = `UPDATE ${target} SET disabled_agents = ${update} WHERE id = ?1 AND user_id = ?2
      ${target === "desktops" ? "AND revoked_at IS NULL" : ""}
      AND COALESCE(json_extract(disabled_agents, ?3), 0) ${condition}
      AND (?4 IS NULL OR COALESCE(json_extract(disabled_agents, ?5),0)=?4)`;
  const result = await db
    .prepare(sql)
    .bind(id, userId, "$." + agent, revision ?? null, "$.revision_" + agent)
    .run();
  if (!result.meta.changes) {
    if (!(await agentPlace(db, userId, id))) throw codedError("conflict", "This computer is not in your account.");
    if (action === "remove")
      throw codedError("conflict", "A Run started or the coding agent changed. Check the Bots again.");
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
  if (!place) throw codedError("conflict", "This computer is not in your account. Choose another computer.");
  if (place.kind === "computer" && agentNeedsDesktop(agent))
    throw codedError("conflict", agent === "opencode" ? "OpenCode needs a Desktop." : "Antigravity needs a Desktop.");
  if (place.disabledAgents.includes(agent) || !(await claimAgent(db, userId, id, agent)))
    throw codedError("conflict", "This coding agent is off or updating. Choose another coding agent.");
}
