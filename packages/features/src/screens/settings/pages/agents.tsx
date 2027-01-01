import { useAgents, useRevokeAgent } from "@duckbot/data";
import { SCOPE_LABELS, type ControlPlaneClient } from "@duckbot/domain";
import { Box, Button, Icon, InlineEmpty, ListSection, PLATFORM, Text } from "@duckbot/ui";
import { Terminal } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, NotReady, errorMessage } from "../parts";

/**
 * Settings → Account → `Agents with access` (M7): Coding Agents connected to the MCP Control Plane.
 * `Remove` deletes the consent and the tokens; the agent loses access at once.
 */
export function AgentsPage() {
  const agents = useAgents();
  const revoke = useRevokeAgent();
  const [confirm, setConfirm] = useState<ControlPlaneClient | null>(null);
  if (!agents.data) return <NotReady queries={[agents]} rows={2} />;
  return (
    <Box className={(PLATFORM as string) === "web" ? "flex flex-col gap-6" : "flex flex-col gap-3"}>
      {agents.data.length === 0 ? (
        <InlineEmpty
          tile
          icon={<Icon as={Terminal} className="size-6" />}
          title="No agents have access"
          description="A coding agent shows here after you allow it."
        />
      ) : (
        <ListSection
          items={agents.data.map((a) => ({
            id: a.clientId,
            media: <Icon as={Terminal} className="size-4" />,
            title: a.name,
            description: a.scopes
              .filter((s) => s !== "offline_access")
              .map((s) => SCOPE_LABELS[s] ?? s)
              .join(" · "),
            actions: (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Remove ${a.name}`}
                onClick={() => {
                  revoke.reset();
                  setConfirm(a);
                }}
              >
                Remove
              </Button>
            ),
          }))}
        />
      )}
      <Text className="text-sm text-muted-foreground">
        These coding agents work with your Tasks and Channels. They never see your Secrets.
      </Text>
      <ConfirmDialog
        wide
        open={confirm !== null}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title={`Remove ${confirm?.name ?? ""}?`}
        description="This agent loses access to your Tasks and Channels."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={revoke.isPending}
        error={revoke.error ? errorMessage(revoke.error) : null}
        onConfirm={() => confirm && revoke.mutate(confirm.clientId, { onSuccess: () => setConfirm(null) })}
      />
    </Box>
  );
}
