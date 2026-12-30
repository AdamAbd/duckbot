import { disabledAgents, removedAgents } from "./agent-place";
import { ComputerColor, type CodingAgent, type EditComputer, type DesktopView } from "@duckbot/domain";

/**
 * The color of each Desktop and Computer, saved in D1. Both tables share the eight colors. A removed Desktop frees
 * its color at once (`revoked_at`), and a deleted `computers` row does too.
 */

/**
 * SQL for the color of a new computer: the one that the computers of this User use least, then the first in the list.
 * It is a part of the INSERT or UPDATE: D1 runs one write at a time, so two new computers never get the same free color.
 * `user` is a placeholder such as `?2`, never a value.
 */
export const freeColor = (user: `?${number}`) => `(
  SELECT palette.value FROM json_each('${JSON.stringify(ComputerColor.options)}') AS palette
  LEFT JOIN (
    SELECT color FROM desktops WHERE user_id = ${user} AND revoked_at IS NULL
    UNION ALL SELECT color FROM computers WHERE user_id = ${user}
  ) AS used ON used.color = palette.value
  GROUP BY palette.key, palette.value ORDER BY count(used.color), palette.key LIMIT 1
)`;

export interface SavedComputer {
  disabledAgents: CodingAgent[];
  removedAgents: CodingAgent[];
  name: string;
  /** Absent: a color of a newer server version. */
  color: ComputerColor | undefined;
}

/**
 * The name and color of each computer in the account, by its ID. A removed Desktop is not in it. A computer from an earlier server version gets its color
 * here. One statement for each computer, so that each one sees the colors before it. A second run changes nothing.
 */
export async function savedComputers(db: D1Database, userId: string): Promise<Map<string, SavedComputer>> {
  const read = async () =>
    (
      await db
        .prepare(
          `SELECT id, name, disabled_agents, color, 'desktops' AS source, paired_at AS added FROM desktops WHERE user_id = ?1 AND revoked_at IS NULL
           UNION ALL SELECT id, name, disabled_agents, color, 'computers', created_at FROM computers WHERE user_id = ?1 ORDER BY added, id`,
        )
        .bind(userId)
        .all<{
          id: string;
          disabled_agents: string;
          name: string;
          color: string | null;
          source: "desktops" | "computers";
        }>()
    ).results;
  let rows = await read();
  const missing = rows.filter((row) => row.color === null);
  for (const { id, source } of missing) {
    await db
      .prepare(`UPDATE ${source} SET color = ${freeColor("?1")} WHERE id = ?2 AND user_id = ?1 AND color IS NULL`)
      .bind(userId, id)
      .run();
  }
  // Another request can have been first.
  if (missing.length > 0) rows = await read();
  return new Map(
    rows.map(({ id, name, color, disabled_agents }) => [
      id,
      {
        name,
        removedAgents: removedAgents(disabled_agents),
        disabledAgents: disabledAgents(disabled_agents),
        color: ComputerColor.safeParse(color).data,
      },
    ]),
  );
}

/** Save both values together. A revoked Desktop cannot receive a change. */
export async function editComputer(db: D1Database, userId: string, edit: EditComputer): Promise<boolean> {
  const sql =
    edit.kind === "desktop"
      ? "UPDATE desktops SET name = ?1, color = ?2, custom_name = 1 WHERE id = ?3 AND user_id = ?4 AND revoked_at IS NULL"
      : "UPDATE computers SET name = ?1, color = ?2 WHERE id = ?3 AND user_id = ?4";
  const result = await db.prepare(sql).bind(edit.name, edit.color, edit.id, userId).run();
  return result.meta.changes === 1;
}

/** A new platform can arrive with the old device name. Check the flag in the same write. */
export async function saveReportedDevice(
  db: D1Database,
  id: string,
  name?: string,
  platform?: DesktopView["platform"],
) {
  await db
    .prepare(`UPDATE desktops SET
    name = CASE WHEN custom_name THEN name ELSE COALESCE(?1, name) END,
    platform = COALESCE(?2, platform)
    WHERE id = ?3 AND revoked_at IS NULL AND ((NOT custom_name AND name <> ?1) OR platform <> ?2)`)
    .bind(name ?? null, platform ?? null, id)
    .run();
}
