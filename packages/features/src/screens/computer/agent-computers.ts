import {
  CODING_AGENT_LABELS,
  type AgentPlace,
  type BrainOverrides,
  type CodingAgent,
  type ComputerColor,
  type ComputersView,
  type DetectedAgent,
} from "@duckbot/domain";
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
  disabledAgents?: CodingAgent[] | undefined;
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
    disabledAgents: d.disabledAgents,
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
            disabledAgents: box.disabledAgents,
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

/** Antigravity needs a Desktop, so a Model Slot never offers it on a cloud Computer. */
export const chatAgents = (view: ComputersView) =>
  agentsOnComputers(view).filter(
    ({ agent, computer }) =>
      !computer.disabledAgents?.includes(agent) &&
      ((agent !== "agy" && agent !== "opencode") || computer.kind === "desktop"),
  );

export const agentPlaceOf = ({ id, kind, account }: AgentComputer): AgentPlace =>
  kind === "desktop" ? { id, kind } : { id, kind: "computer", account: account ?? "PRIMARY" };

/**
 * The computer of the Coding Agent in a Model Slot. `problem`: one line, when the Coding Agent cannot run anywhere that
 * the User selected. A slot from before M36 has no computer, so it only needs one computer with this Coding Agent.
 */
export function slotComputer(
  view: ComputersView | undefined,
  { agent, agentComputer }: Pick<BrainOverrides, "agent" | "agentComputer">,
): { computer?: AgentComputer; problem?: string } {
  if (!view || !agent) return {};
  const name = CODING_AGENT_LABELS[agent];
  if (!agentComputer)
    return chatAgents(view).some((a) => a.agent === agent) ? {} : { problem: `No computer has ${name}.` };
  const computer = agentComputers(view).find((c) => c.id === agentComputer);
  if (!computer) return { problem: `The computer of ${name} was removed.` };
  if (computer.disabledAgents?.includes(agent)) return { computer, problem: `${name} is off on this computer.` };
  const found = chatAgents(view).some((a) => a.agent === agent && a.computer.id === agentComputer);
  return found ? { computer } : { computer, problem: `${name} is not on this computer.` };
}
