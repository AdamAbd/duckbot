import { useAgents, useRevokeAgent } from "@duckbot/data";
import { SCOPE_LABELS, type ControlPlaneClient } from "@duckbot/domain";
import { Button, Icon, ListSection } from "@duckbot/ui";
import { Terminal } from "lucide-react";
import { useState } from "react";
import { LoadFailure } from "../desk/load-failure";
import { ConfirmDialog, errorMessage, failedToLoad } from "../settings/parts";

/**
 * Settings → Apps → `Agents with access` (M7): Coding Agents connected to the MCP Control Plane.
 * `Remove` deletes the consent and the tokens; the agent loses access at once.
 */
export function AgentsSection() {
  const agents = useAgents();
  const revoke = useRevokeAgent();
  const [confirm, setConfirm] = useState<ControlPlaneClient | null>(null);
  if (failedToLoad(agents)) return <LoadFailure subject="Agents with access" onRetry={() => agents.refetch()} />;
  const list = agents.data ?? [];
  if (list.length === 0) return null;
  return (
    <>
      <ListSection
        legend="Agents with access"
        items={list.map((a) => ({
          id: a.clientId,
          media: <Icon as={Terminal} className="size-4" />,
          title: a.name,
          description: a.scopes
            .filter((s) => s !== "offline_access")
            .map((s) => SCOPE_LABELS[s] ?? s)
            .join(" · "),
          actions: (
            <Button variant="outline" size="sm" onClick={() => setConfirm(a)}>
              Remove
            </Button>
          ),
        }))}
      />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title={`Remove ${confirm?.name ?? ""}?`}
        description="It loses access to Duck Bot at once. Connect it again to give access back."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={revoke.isPending}
        error={revoke.error ? errorMessage(revoke.error) : null}
        onConfirm={() => confirm && revoke.mutate(confirm.clientId, { onSuccess: () => setConfirm(null) })}
      />
    </>
  );
}
