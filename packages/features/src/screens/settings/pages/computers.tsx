import { Box } from "@duckbot/ui";
import { InstaboxKeyDialog } from "./vault";
import { useCallback, useState } from "react";
import { ComputersSettings, PairDesktop } from "../../computer";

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
  const [addingKey, setAddingKey] = useState<string | null>(null);

  const openPair = useCallback(() => onPair(), [onPair]);

  if (pair) return <PairDesktop onDone={onPaired} />;
  return (
    <Box className="flex flex-col gap-8">
      <ComputersSettings onPair={openPair} onAddInstaboxKey={setAddingKey} />
      {addingKey !== null ? <InstaboxKeyDialog account={addingKey} onClose={() => setAddingKey(null)} /> : null}
    </Box>
  );
}
