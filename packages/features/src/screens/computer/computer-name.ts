import { DesktopId, settingsOnComputer, type BotSettings, type ComputersView, type DesktopView } from "@duckbot/domain";
import { agentComputers } from "./agent-computers";

/** The Desktop that a Bot uses: the selected one, or the first one that is online. */
export function desktopOf(settings: Pick<BotSettings, "desktopId">, desktops: DesktopView[]): DesktopView | undefined {
  return settings.desktopId
    ? desktops.find((d) => d.id === settings.desktopId)
    : (desktops.find((d) => d.presence === "online") ?? desktops[0]);
}

/**
 * Where the Bot runs its next work. Null: its computer does not exist now. `agentComputer`: the computer that the User
 * selected with the Coding Agent.
 */
export function computerNameOf(
  settings: Pick<BotSettings, "execution" | "desktopId" | "sandboxAccount">,
  view: ComputersView,
  agentComputer?: string,
): string | null {
  if (agentComputer) return agentComputers(view).find((c) => c.id === agentComputer)?.name ?? null;
  if (settings.execution === "cloud") return "Duck Bot cloud";
  if (settings.execution === "desktop") return desktopOf(settings, view.desktops)?.name ?? null;
  const account = settings.sandboxAccount ?? "PRIMARY";
  const box = (view.sandboxes ?? [view.computer]).find((b) => (b.account ?? "PRIMARY") === account);
  return box?.computer?.name ?? null;
}

/** The settings of a Bot for its Coding Agent on a Desktop. Null: the Coding Agent does not run on a Desktop. */
export function agentDesktopOf(settings: BotSettings | undefined, agentComputer: string | undefined) {
  if (!settings) return null;
  if (!agentComputer) return settings.execution === "desktop" ? settings : null;
  const id = DesktopId.safeParse(agentComputer);
  return id.success ? settingsOnComputer(settings, { id: id.data, kind: "desktop" }) : null;
}
