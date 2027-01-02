import { useComputerAction, useApiClient } from "@duckbot/data";
import type { ComputersView, DetectedAgent } from "@duckbot/domain";
import { useRetry, Box, Button, COMPUTER_COLOR, ListSection, Spinner, Text } from "@duckbot/ui";
import { Logo } from "../settings/parts";
import { agentComputers } from "./agent-computers";
import { AGENT_LOGOS, AGENT_NAMES } from "./bridge";

const labels = { waiting: "After this Run", updating: "Updating", failed: "Update failed" };

export function updateLabel(item: DetectedAgent) {
  return item.updateState ? labels[item.updateState] : undefined;
}

function canStart(item: DetectedAgent) {
  return !item.updateState || item.updateState === "failed";
}

function request(id: string, item: DetectedAgent) {
  return { action: "update-agent" as const, id, agent: item.agent, revision: item.updateRevision ?? 0 };
}

export function UpdateButton({ id, item, disabled = false }: { id: string; item: DetectedAgent; disabled?: boolean }) {
  const update = useComputerAction();
  if (!item.latestVersion || item.updateState === "waiting") return null;
  if (item.updateState === "updating" || update.isPending) return <Spinner className="size-4 text-muted-foreground" />;
  return (
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => update.mutate(request(id, item))}>
      {item.updateState === "failed" || update.error ? "Try again" : "Update"}
    </Button>
  );
}

export function AgentUpdates({ view }: { view: ComputersView }) {
  const update = useComputerAction();
  const rows = agentComputers(view).flatMap((computer) =>
    computer.state
      ? []
      : computer.agents
          .filter((found) => found.installed && found.latestVersion)
          .map((found) => ({ found, agent: found.agent, computer })),
  );
  if (!rows.length) return null;
  const ready = rows.filter(({ found }) => canStart(found));
  return (
    <ListSection
      legend="Updates"
      action={
        ready.length >= 2 ? (
          <Button
            variant="outline"
            size="sm"
            loading={update.isPending}
            loadingLabel="Updating"
            onClick={() => {
              for (const { computer, found } of ready) update.mutate(request(computer.id, found));
            }}
          >
            Update all
          </Button>
        ) : undefined
      }
      items={rows.map(({ agent, found, computer }) => {
        const label = AGENT_NAMES[agent];
        return {
          id: computer.id + agent,
          title: label,
          media: <Logo app={AGENT_LOGOS[agent]} name={label} />,
          description: (
            <Box className="flex flex-row flex-wrap items-center gap-1.5">
              <Box className={`size-2 rounded-full ${COMPUTER_COLOR[computer.color ?? "violet"]}`} />
              <Text className="shrink text-sm text-muted-foreground">{computer.name}</Text>
              {found.updateState ? (
                <Text
                  className={
                    found.updateState === "failed" ? "text-sm text-destructive" : "text-sm text-muted-foreground"
                  }
                >
                  · {updateLabel(found)}
                </Text>
              ) : null}
            </Box>
          ),
          actions: <UpdateButton id={computer.id} item={found} disabled={update.isPending} />,
        };
      })}
    />
  );
}

export function useCheckAgents(view: ComputersView | undefined, refetch: () => Promise<unknown>) {
  const api = useApiClient();
  return useRetry(async () => {
    if (view)
      await Promise.allSettled([
        ...view.desktops.map((d) => api.detectDesktopAgents(d.id)),
        ...(view.sandboxes ?? [view.computer])
          .filter((b) => b.computer && b.hasKey)
          .map((b) => api.computerAction({ action: "detect", account: b.account ?? "PRIMARY", wake: false })),
      ]);
    await refetch();
  });
}
