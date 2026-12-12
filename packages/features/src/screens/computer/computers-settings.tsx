import { useComputerAction, useComputers, useDetectDesktopAgents, useRevokeDesktop } from "@duckbot/data";
import type { CodingAgent, ComputerView, DesktopView, DetectedAgent } from "@duckbot/domain";
import { Box, Button, Icon, Input, ListSection, Spinner, Text, type ListSectionItem } from "@duckbot/ui";
import { Clock, Ellipsis, Laptop, Monitor } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, EmptyState, ErrorState, LoadingRows, Logo, errorMessage } from "../settings/parts";
import { AGENT_LOGOS, AGENT_NAMES, AGENT_ORDER, needsPairAgain, useBridge, useBridgeSessions } from "./bridge";

export interface ComputersSettingsProps {
  /** `Pair a Desktop` / `Pair again`: open F2 (`?settings=computers&pair=desktop`). */
  onPair: () => void;
  /** Missed Runs this week (Desk). The row shows only when more than 0. */
  missedRuns?: number;
  onOpenDesk?: () => void;
  /** Instabox `Connect` when the Instabox API key is not in Vault yet (open Vault). */
  onAddInstaboxKey?: () => void;
}

const PRESENCE: Record<DesktopView["presence"], string> = {
  online: "Online now",
  asleep: "Asleep",
  offline: "Offline",
};

/**
 * Settings > Computers body (G6, F1 empty state). The page title, description and the header
 * action `Pair a Desktop` belong to the Settings host (F2 owns `settings/pages/computers.tsx`).
 * Web and mobile read `GET /api/desktops` (via `useComputers`); the Desktop app also reads the
 * local daemon (`platform.bridge`) for `Pair again` and the kill switch.
 */
export function ComputersSettings({ onPair, missedRuns = 0, onOpenDesk, onAddInstaboxKey }: ComputersSettingsProps) {
  const computers = useComputers();
  const local = useBridge();
  const sessions = useBridgeSessions(local?.bridge ?? null);
  if (computers.isLoading) return <LoadingRows />;
  if (computers.error) return <ErrorState error={computers.error} onRetry={() => void computers.refetch()} />;
  const desktops = computers.data?.desktops ?? [];
  return (
    <Box className="flex flex-col gap-6">
      {missedRuns > 0 ? (
        <ListSection
          items={[
            {
              id: "missed",
              media: <Icon as={Clock} className="size-4" />,
              title: missedRuns === 1 ? "1 Missed Run this week" : `${missedRuns} Missed Runs this week`,
              description: "Your Desktop was offline",
              actions: onOpenDesk ? (
                <Button variant="outline" size="sm" onClick={onOpenDesk}>
                  Open Desk
                </Button>
              ) : undefined,
            },
          ]}
        />
      ) : null}
      {local && needsPairAgain(local.status) ? (
        <ListSection
          legend="This Desktop"
          items={[
            {
              id: "pair-again",
              media: <Icon as={Laptop} className="size-4" />,
              title: local.status?.deviceName ?? "This Desktop",
              description: "Removed from your account",
              actions: (
                <Button variant="outline" size="sm" onClick={onPair}>
                  Pair again
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      {local && sessions.length > 0 ? (
        <StopAllRow count={sessions.length} stopAll={() => local.bridge.stopAll()} />
      ) : null}
      {desktops.length === 0 ? (
        <Box className="flex flex-col gap-1.5">
          <Text as="h3" className="text-sm font-medium">
            Desktops
          </Text>
          <EmptyState title="No Desktop yet" description="Install the Duck Bot Desktop app, then pair it here." />
        </Box>
      ) : (
        desktops.map((d) => <DesktopSection key={d.id} desktop={d} />)
      )}
      <InstaboxSection
        retry={() => void computers.refetch()}
        view={computers.data!.computer}
        onAddKey={onAddInstaboxKey}
      />
    </Box>
  );
}

function StopAllRow({ count, stopAll }: { count: number; stopAll: () => Promise<unknown> }) {
  const [pending, setPending] = useState(false);
  return (
    <ListSection
      items={[
        {
          id: "stop-all",
          media: <Icon as={Laptop} className="size-4" />,
          title: count === 1 ? "1 Run on this Desktop" : `${count} Runs on this Desktop`,
          actions: (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                setPending(true);
                void stopAll().finally(() => setPending(false));
              }}
            >
              {pending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Stop all
            </Button>
          ),
        },
      ]}
    />
  );
}

function agentRow(
  desktopId: string,
  agent: CodingAgent,
  found: DetectedAgent | undefined,
  detect: () => void,
  pending: boolean,
): ListSectionItem {
  const base = {
    id: `${desktopId}:${agent}`,
    media: <Logo app={AGENT_LOGOS[agent]} name={AGENT_NAMES[agent]} />,
    title: AGENT_NAMES[agent],
  };
  if (!found?.installed) return { ...base, description: "Not installed" };
  if (found.login === "signed_out")
    return {
      ...base,
      description: "Not signed in",
      // Duck Bot never signs in for the User or reads vendor tokens: the User signs in on the
      // Desktop, then `Sign in` checks again.
      actions: (
        <Button variant="outline" size="sm" disabled={pending} onClick={detect}>
          Sign in
        </Button>
      ),
    };
  return {
    ...base,
    description: found.login === "signed_in" ? "Signed in" : "Uses your API key",
    actions: (
      <Text as="span" className="text-sm text-muted-foreground">
        Ready
      </Text>
    ),
  };
}

function DesktopSection({ desktop }: { desktop: DesktopView }) {
  const detect = useDetectDesktopAgents();
  const revoke = useRevokeDesktop();
  const [confirm, setConfirm] = useState(false);
  const runDetect = () => detect.mutate(desktop.id);
  const items: ListSectionItem[] = [
    {
      id: desktop.id,
      media: <Icon as={Laptop} className="size-4" />,
      title: desktop.name,
      description:
        desktop.folders.length === 0 ? `${PRESENCE[desktop.presence]} · No access` : PRESENCE[desktop.presence],
      actions: (
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${desktop.name}`} onClick={() => setConfirm(true)}>
          <Icon as={Ellipsis} className="size-4" />
        </Button>
      ),
    },
    ...AGENT_ORDER.map((a) =>
      agentRow(
        desktop.id,
        a,
        desktop.agents.find((x) => x.agent === a),
        runDetect,
        detect.isPending,
      ),
    ),
  ];
  return (
    <>
      <ListSection legend="Desktops" items={items} />
      {detect.error ? <Text className="text-sm text-destructive">{errorMessage(detect.error)}</Text> : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${desktop.name}?`}
        description="Runs on this Desktop stop, and Bots can no longer use it. Pair it again in the Desktop app."
        confirmLabel="Remove"
        pending={revoke.isPending}
        error={revoke.error ? errorMessage(revoke.error) : null}
        onConfirm={() => revoke.mutate(desktop.id, { onSuccess: () => setConfirm(false) })}
      />
    </>
  );
}

const COMPUTER_STATUS: Record<ComputerView["status"], string> = {
  none: "Runs commands and coding agents in the cloud",
  creating: "Starting",
  running: "Running",
  paused: "Paused",
  error: "Could not reach Instabox",
};

function InstaboxSection({ view, onAddKey, retry }: { retry: () => void; view: ComputerView; onAddKey?: () => void }) {
  const action = useComputerAction();
  const [machine, setMachine] = useState("");
  const run = (a: "create" | "wake" | "pause") => action.mutate(a);
  let button: { label: string; onClick?: () => void } | null = null;
  if (!view.hasKey) button = { label: "Connect", onClick: onAddKey };
  else if (view.status === "error") button = { label: "Retry", onClick: retry };
  else if (view.status === "none") button = { label: "Create Computer", onClick: () => run("create") };
  else if (view.status === "paused") button = { label: "Wake", onClick: () => run("wake") };
  else if (view.status === "running") button = { label: "Pause", onClick: () => run("pause") };
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend="Computers"
        items={[
          {
            id: "instabox",
            media: <Icon as={Monitor} className="size-4" />,
            title: view.computer ? `Instabox · ${view.computer.name}` : "Instabox",
            description: !view.hasKey ? "Add your Instabox API key to Vault" : COMPUTER_STATUS[view.status],
            actions: button ? (
              <Button
                variant="outline"
                size="sm"
                disabled={action.isPending || !button.onClick}
                onClick={button.onClick}
              >
                {action.isPending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                {button.label}
              </Button>
            ) : undefined,
          },
        ]}
      />
      {view.hasKey && view.status === "none" ? (
        <Box className="flex flex-col gap-2 py-2">
          <Text className="text-sm font-medium">Link an existing Computer</Text>
          <Text className="text-sm text-muted-foreground">
            Bots can run commands and access files on this Computer.
          </Text>
          <Box className="flex flex-row items-center gap-2">
            <Input
              aria-label="Instabox name or ID"
              placeholder="Instabox name or ID"
              value={machine}
              onChange={(e: { target: { value: string } }) => setMachine(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending || !machine.trim()}
              onClick={() => action.mutate({ action: "attach", machine: machine.trim() })}
            >
              Link Computer
            </Button>
          </Box>
        </Box>
      ) : null}
      {view.hasKey && view.status === "running" ? (
        <ListSection
          legend="Coding Agents"
          items={[
            {
              id: "detect",
              title: "Check installed Coding Agents",
              actions: (
                <Button variant="outline" size="sm" disabled={action.isPending} onClick={() => action.mutate("detect")}>
                  Check now
                </Button>
              ),
            },
            ...view.agents.map((item) => ({
              id: item.agent,
              title: AGENT_NAMES[item.agent],
              description: !item.installed
                ? "Not installed"
                : item.login === "signed_in"
                  ? "Signed in"
                  : item.login === "signed_out"
                    ? "Not signed in"
                    : "Installed",
            })),
          ]}
        />
      ) : null}
      {action.error ? <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text> : null}
      {view.hasKey && onAddKey && (view.status === "error" || action.isError) ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            action.reset();
            onAddKey();
          }}
        >
          Update Instabox key
        </Button>
      ) : null}
    </Box>
  );
}
