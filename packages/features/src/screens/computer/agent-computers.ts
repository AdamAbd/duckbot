import type { CodingAgent, ComputerColor, ComputersView, DetectedAgent } from "@duckbot/domain";
import { AGENT_ORDER } from "./bridge";

/** One Desktop or cloud Computer, for each list that shows computers. */
export interface AgentComputer {
  /** The ID in the account, also for `?computer=<id>`. */
  id: string;
  kind: "desktop" | "cloud";
  /** The account of a cloud Computer. */
  account?: string;
  name: string;
  color?: ComputerColor | undefined;
  /** What the User sees when the computer is not ready: `Offline`, `Asleep`, `Paused`, or `Starting`. */
  state: string | null;
  agents: DetectedAgent[];
  checkedAt: string | null;
}

/** All computers of the account. The state is from the last check of the connection, not from a saved value. */
export function agentComputers(view: ComputersView): AgentComputer[] {
  const desktops = view.desktops.map((d): AgentComputer => ({
    id: d.id,
    kind: "desktop",
    name: d.name,
    color: d.color,
    state: d.presence === "online" ? null : d.presence === "asleep" ? "Asleep" : "Offline",
    agents: d.agents,
    checkedAt: d.agentsCheckedAt,
  }));
  const cloud = (view.sandboxes ?? [view.computer]).flatMap((box): AgentComputer[] =>
    box?.computer
      ? [
          {
            id: box.computer.id,
            kind: "cloud",
            account: box.account ?? "PRIMARY",
            name: box.computer.name,
            color: box.computer.color,
            // Without its key, or with a failed check, Duck Bot cannot reach the Computer. A paused one can wake.
            state:
              !box.hasKey || box.status === "error" || box.status === "none"
                ? "Offline"
                : box.status === "running"
                  ? null
                  : box.status === "paused"
                    ? "Paused"
                    : "Starting",
            agents: box.agents,
            checkedAt: box.checkedAt,
          },
        ]
      : [],
  );
  return [...desktops, ...cloud];
}

export interface AgentOnComputer {
  agent: CodingAgent;
  found: DetectedAgent;
  computer: AgentComputer;
}

/** One entry for each installed Coding Agent on each computer: first by Coding Agent, then by computer. */
export function agentsOnComputers(view: ComputersView): AgentOnComputer[] {
  const computers = agentComputers(view);
  return AGENT_ORDER.flatMap((agent) =>
    computers.flatMap((computer) => {
      const found = computer.agents.find((a) => a.agent === agent && a.installed);
      return found ? [{ agent, found, computer }] : [];
    }),
  );
}
