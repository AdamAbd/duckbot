import { useComputers } from "@duckbot/data";
import { useState } from "react";
import { ComputersSettings, PairDesktop } from "../../computer";
import { InstaboxKeyDialog } from "./vault";

export interface ComputersPageProps {
  /** `?settings=computers&pair=desktop` (F2). */
  pair: boolean;
  onPair: () => void;
  onPaired: () => void;
  /** `?settings=computers&add=cloud`: connect Instabox, or one more account. */
  addCloud?: boolean;
  onAddCloud?: (open: boolean) => void;
}

/**
 * Computers (G6). Body: `ComputersSettings` (Desktops, cloud computers, and `Pause all Runs`). In the
 * Desktop app it also shows `Folders` (F3) for this Desktop. `pair` opens F2 (`PairDesktop`).
 */
export function ComputersPage({ pair, onPair, onPaired, addCloud = false, onAddCloud }: ComputersPageProps) {
  /** The account that needs its key again. */
  const [fixing, setFixing] = useState<string | null>(null);

  if (pair) return <PairDesktop onDone={onPaired} />;
  return (
    <>
      <ComputersSettings onPair={onPair} onAddCloud={() => onAddCloud?.(true)} onFixKey={setFixing} />
      {fixing !== null ? <InstaboxKeyDialog account={fixing} onClose={() => setFixing(null)} /> : null}
      {addCloud ? <AddCloud onClose={() => onAddCloud?.(false)} /> : null}
    </>
  );
}

/** The first key is the primary account. After that, each key needs an account name. */
function AddCloud({ onClose }: { onClose: () => void }) {
  const first = useComputers().data?.computer;
  if (!first) return null;
  return <AddCloudDialog account={first.hasKey || first.computer ? "" : "PRIMARY"} onClose={onClose} />;
}

/** Keeps its first account: after the save, the list has the key before this dialog closes. */
function AddCloudDialog({ account, onClose }: { account: string; onClose: () => void }) {
  const [initial] = useState(account);
  return <InstaboxKeyDialog account={initial} onClose={onClose} />;
}
