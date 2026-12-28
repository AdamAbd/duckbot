import type { BotSettings, ComputersView, DesktopView } from "@duckbot/domain";

/** The Desktop that a Bot uses: the selected one, or the first one that is online. */
export function desktopOf(settings: Pick<BotSettings, "desktopId">, desktops: DesktopView[]): DesktopView | undefined {
  return settings.desktopId
    ? desktops.find((d) => d.id === settings.desktopId)
    : (desktops.find((d) => d.presence === "online") ?? desktops[0]);
}

/** Where the Bot runs its next work. Null: its computer does not exist now. */
export function computerNameOf(
  settings: Pick<BotSettings, "execution" | "desktopId" | "sandboxAccount">,
  view: ComputersView,
): string | null {
  if (settings.execution === "cloud") return "Duck Bot cloud";
  if (settings.execution === "desktop") return desktopOf(settings, view.desktops)?.name ?? null;
  const account = settings.sandboxAccount ?? "PRIMARY";
  const box = (view.sandboxes ?? [view.computer]).find((b) => (b.account ?? "PRIMARY") === account);
  return box?.computer?.name ?? null;
}
