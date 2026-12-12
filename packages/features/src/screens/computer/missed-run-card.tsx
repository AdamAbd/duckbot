import { DeskCard, type DuckCharacter } from "@duckbot/ui";

export interface MissedRunCardProps {
  bot: string;
  character: DuckCharacter;
  /** Routine name, for example `Nightly test check`. */
  routine: string;
  /** `desktop-offline`, `computer-unavailable`, `vendor-blocked` or `no-executor`. */
  reason: string;
  onSkip?: () => void;
  onRunNow?: () => void;
}

const REASONS: Record<string, string> = {
  "desktop-offline": "Your Desktop was offline.",
  "computer-unavailable": "Your Computer was not available.",
  "vendor-blocked": "This coding agent is turned off for scheduled Runs.",
  "no-executor": "No Desktop or Computer was available.",
};

/**
 * Missed coding agent Run on Desk (E6): `Nightly test check didn’t run`, `<Bot> could not run the
 * nightly test check. Your Desktop was offline.`, Skip + Run now (Catch-up).
 */
export function MissedRunCard({ bot, character, routine, reason, onSkip, onRunNow }: MissedRunCardProps) {
  const lower = routine.charAt(0).toLowerCase() + routine.slice(1);
  return (
    <DeskCard
      kind="needs-you"
      bot={bot}
      character={character}
      source={`${routine} · Missed`}
      title={`${routine} didn’t run`}
      body={`${bot} could not run the ${lower}. ${REASONS[reason] ?? REASONS["no-executor"]}`}
      secondaryAction={{ label: "Skip", onAction: onSkip }}
      primaryAction={{ label: "Run now", onAction: onRunNow }}
    />
  );
}
