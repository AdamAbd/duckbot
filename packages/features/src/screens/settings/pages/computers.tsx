import { usePlatform } from "@duckbot/data";
import { Box } from "@duckbot/ui";
import { InstaboxKeyDialog } from "./vault";
import { useCallback, useState } from "react";
import { ComputersSettings, DesktopFolders, PairDesktop } from "../../computer";
import { useHeaderAction } from "../header";

export interface ComputersPageProps {
  /** `?settings=computers&pair=desktop` (F2). */
  pair: boolean;
  onPair: () => void;
  onPaired: () => void;
}

/**
 * Computers (G6). Body: `ComputersSettings` (Desktops from `GET /api/desktops`, Instabox). In the
 * Desktop app it also shows `Folders` (F3) for this Desktop. `pair` opens F2 (`PairDesktop`).
 */
export function ComputersPage({ pair, onPair, onPaired }: ComputersPageProps) {
  const [addingKey, setAddingKey] = useState(false);
  const platform = usePlatform();
  const isDesktopApp = platform.kind === "desktop" && Boolean(platform.bridge);
  const openPair = useCallback(() => onPair(), [onPair]);
  useHeaderAction(pair ? null : { label: "Pair a Desktop", onAction: openPair });
  if (pair) return <PairDesktop onDone={onPaired} />;
  return (
    <Box className="flex flex-col gap-8">
      <ComputersSettings onPair={openPair} onAddInstaboxKey={() => setAddingKey(true)} />
      {addingKey ? <InstaboxKeyDialog onClose={() => setAddingKey(false)} /> : null}
      {isDesktopApp ? <DesktopFolders /> : null}
    </Box>
  );
}
