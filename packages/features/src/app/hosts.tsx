import { useMemo, type ReactNode } from "react";
import { useNavigation } from "../navigation";
import { BotPanelHost, botPanelParams } from "../screens/bot";
import { MemoryDrillView } from "../screens/memory";
import {
  OverlayNavigationProvider,
  SettingsHost,
  applyParams,
  useOverlayNavigation,
  type OverlayNavigation,
} from "../screens/settings";

/** Bridge the shared navigation to F2's overlay seam (Settings Modal, Bot Panel). */
function useOverlayBridge(): OverlayNavigation {
  const nav = useNavigation();
  return useMemo(() => {
    const search = new URLSearchParams(nav.search as Record<string, string>);
    return {
      pathname: nav.pathname,
      search,
      hash: nav.hash,
      setParams(update, options = {}) {
        const query = applyParams(search.toString(), update);
        const hash = options.hash === undefined ? nav.hash : (options.hash ?? "");
        nav.navigate(
          `${nav.pathname}${query}${hash ? `#${hash}` : ""}`,
          options.replace ? { replace: true } : undefined,
        );
      },
      navigate: (to) => nav.navigate(to),
      guard: nav.guard,
    };
  }, [nav]);
}

export function OverlayBridge({ children }: { children: ReactNode }) {
  return <OverlayNavigationProvider value={useOverlayBridge()}>{children}</OverlayNavigationProvider>;
}

export function SettingsOverlay() {
  const nav = useNavigation();
  return <SettingsHost onSignedOut={() => nav.navigate("/sign-in", { replace: true })} />;
}

export function BotPanelOverlay() {
  const overlay = useOverlayNavigation();
  return (
    <BotPanelHost
      renderMemory={(drill, bot, open) => (
        <MemoryDrillView
          drill={drill}
          bot={bot}
          open={open}
          onClose={() => overlay.setParams(botPanelParams("memory"))}
        />
      )}
    />
  );
}
