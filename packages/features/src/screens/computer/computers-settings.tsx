import { useComputerAction, useComputers, useDetectDesktopAgents, useRevokeDesktop } from "@duckbot/data";
import { SandboxFolder } from "@duckbot/domain";
import { DesktopFolders } from "./desktop-folders";
import type { CodingAgent, ComputerView, DesktopView, DetectedAgent } from "@duckbot/domain";
import { Box, Button, Icon, Input, ListSection, Text, toast, type ListSectionItem, InlineEmpty } from "@duckbot/ui";
import { Clock, Ellipsis, Laptop, Monitor } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, ErrorState, LoadingRows, Logo, errorMessage } from "../settings/parts";
import { AGENT_LOGOS, AGENT_NAMES, AGENT_ORDER, needsPairAgain, useBridge, useBridgeSessions } from "./bridge";

export interface ComputersSettingsProps {
  /** `Pair a Desktop` / `Pair again`: open F2 (`?settings=computers&pair=desktop`). */
  onPair: () => void;
  /** Missed Runs this week (Desk). The row shows only when more than 0. */
  missedRuns?: number;
  onOpenDesk?: () => void;
  /** Instabox `Connect` when the Instabox API key is not in Vault yet (open Vault). */
  onAddInstaboxKey?: (account: string) => void;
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
  if (computers.error) return <ErrorState error={computers.error} onRetry={() => computers.refetch()} />;
  const desktops = computers.data?.desktops ?? [];
  const boxes = computers.data?.sandboxes ?? [computers.data!.computer];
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
      <Box className="flex flex-col gap-2">
        <Box className="flex flex-row items-center justify-between">
          <Text as="h3" className="font-medium">
            Computers
          </Text>
          <Button variant="ghost" size="sm" onClick={onPair}>
            + Add Computers
          </Button>
        </Box>
        {desktops.length === 0 ? (
          <Box className="flex flex-col gap-1.5">
            {local && !local.status?.desktopId ? <DesktopFolders /> : null}
            <InlineEmpty title="No Desktop yet" description="Install the Duck Bot Desktop app, then pair it here." />
          </Box>
        ) : (
          desktops.map((d) => <DesktopSection key={d.id} desktop={d} />)
        )}
      </Box>
      <Box className="flex flex-col gap-3">
        <Box className="flex flex-row items-center justify-between">
          <Text as="h3" className="font-medium">
            Sandboxes
          </Text>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onAddInstaboxKey?.(boxes[0]?.hasKey || boxes[0]?.computer ? "" : "PRIMARY")}
          >
            + Add Sandboxes
          </Button>
        </Box>
        {boxes.map((view) => (
          <InstaboxSection
            key={view.account ?? "PRIMARY"}
            retry={() => computers.refetch()}
            view={view}
            onAddKey={() => onAddInstaboxKey?.(view.account ?? "PRIMARY")}
          />
        ))}
      </Box>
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
              loading={pending}
              loadingLabel="Stopping…"
              onClick={() => {
                setPending(true);
                stopAll()
                  .catch(() => toast.error("Could not stop all sessions. Try again."))
                  .finally(() => setPending(false));
              }}
            >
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
  availability: string,
  agent: CodingAgent,
  found: DetectedAgent | undefined,
  detect: () => void,
  pending: boolean,
  checking: boolean,
): ListSectionItem {
  const base = {
    id: `${desktopId}:${agent}`,
    media: <Logo app={AGENT_LOGOS[agent]} name={AGENT_NAMES[agent]} />,
    title: AGENT_NAMES[agent],
  };
  if (!found?.installed) return { ...base, description: "Not installed" };
  if (agent === "claude-code")
    return {
      ...base,
      description:
        found.login === "signed_in" && found.authMethods.includes("local_login")
          ? "CLI signed in · API key available as an option"
          : "Sign in with claude auth login or select API key in Brain.",
      actions: (
        <Text className="text-sm text-muted-foreground">
          {availability === "Ready" && found.login !== "signed_in" ? "Check login" : availability}
        </Text>
      ),
    };
  if (found.login === "signed_out")
    return {
      ...base,
      description: "Not signed in",
      // Duck Bot never signs in for the User or reads vendor tokens: the User signs in on the
      // Desktop, then `Sign in` checks again.
      actions: (
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          loading={checking}
          loadingLabel="Checking…"
          onClick={detect}
        >
          Sign in
        </Button>
      ),
    };
  return {
    ...base,
    description: found.login === "signed_in" ? "Signed in" : "Uses your API key",
    actions: (
      <Text as="span" className="text-sm text-muted-foreground">
        {availability}
      </Text>
    ),
  };
}

function DesktopSection({ desktop }: { desktop: DesktopView }) {
  const local = useBridge();
  const detect = useDetectDesktopAgents();
  const revoke = useRevokeDesktop();
  const [confirm, setConfirm] = useState(false);
  const [checked, setChecked] = useState<CodingAgent | null>(null);
  const items: ListSectionItem[] = [
    {
      id: desktop.id,
      media: <Icon as={Laptop} className="size-4" />,
      title: desktop.name,
      description:
        desktop.folders.length === 0 ? `${PRESENCE[desktop.presence]} · Bot folder only` : PRESENCE[desktop.presence],
      actions: (
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${desktop.name}`} onClick={() => setConfirm(true)}>
          <Icon as={Ellipsis} className="size-4" />
        </Button>
      ),
    },
    ...AGENT_ORDER.map((a) =>
      agentRow(
        desktop.id,
        desktop.presence !== "online" ? PRESENCE[desktop.presence] : "Ready",
        a,
        desktop.agents.find((x) => x.agent === a),
        () => {
          setChecked(a);
          detect.mutate(desktop.id);
        },
        detect.isPending,
        detect.isPending && checked === a,
      ),
    ),
  ];
  return (
    <>
      <ListSection items={items} />
      {local?.status?.desktopId === desktop.id ? <DesktopFolders /> : null}
      {local?.status?.desktopId !== desktop.id ? (
        <ListSection
          items={[
            {
              id: "folders",
              title: "Folder access",
              description:
                desktop.folders.map((f) => f.name).join(", ") ||
                "Allow project folders on this Computer. Chat uses a private Bot folder.",
            },
          ]}
        />
      ) : null}
      {detect.error ? <Text className="text-sm text-destructive">{errorMessage(detect.error)}</Text> : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Remove ${desktop.name}?`}
        description="Runs on this Desktop stop, and Bots can no longer use it. Pair it again in the Desktop app."
        confirmLabel="Remove"
        pendingLabel="Removing…"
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

function InstaboxSection({
  view,
  onAddKey,
  retry,
}: {
  retry: () => Promise<unknown>;
  view: ComputerView;
  onAddKey?: () => void;
}) {
  const action = useComputerAction();
  const [retrying, setRetrying] = useState(false);
  const [machine, setMachine] = useState("");
  const account = view.account ?? "PRIMARY";
  const [draft, setDraft] = useState<string | null>(null);
  const folder = draft ?? view.folder ?? "work";
  const run = (a: "create" | "wake" | "pause" | "detect") => action.mutate({ action: a, account });
  const sent = action.isPending ? action.variables : null;
  /** The action that waits for the server. */
  const running = typeof sent === "string" ? sent : sent?.action;
  let button: { label: string; onClick?: () => void; waits?: string; loadingLabel?: string } | null = null;
  if (!view.hasKey) button = { label: "Connect", onClick: onAddKey };
  else if (view.status === "error")
    button = {
      label: "Retry",
      onClick: () => {
        setRetrying(true);
        void retry().finally(() => setRetrying(false));
      },
      loadingLabel: "Checking…",
    };
  else if (view.status === "none")
    button = { label: "Create Computer", onClick: () => run("create"), waits: "create", loadingLabel: "Creating…" };
  else if (view.status === "paused")
    button = { label: "Wake", onClick: () => run("wake"), waits: "wake", loadingLabel: "Waking…" };
  else if (view.status === "running")
    button = { label: "Pause", onClick: () => run("pause"), waits: "pause", loadingLabel: "Pausing…" };
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend={account === "PRIMARY" ? undefined : account}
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
                loading={retrying || (running !== undefined && running === button.waits)}
                loadingLabel={button.loadingLabel}
                onClick={button.onClick}
              >
                {button.label}
              </Button>
            ) : undefined,
          },
        ]}
      />
      {view.computer ? (
        <Box className="flex flex-col gap-1.5">
          <Text className="text-sm font-medium">Working folder</Text>
          <Box className="flex flex-row items-center gap-2">
            <Input
              aria-label={`Working folder for ${view.computer.name}`}
              value={folder}
              onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={
                action.isPending || !SandboxFolder.safeParse(folder).success || folder === (view.folder ?? "work")
              }
              loading={running === "folder"}
              loadingLabel="Saving…"
              onClick={() => action.mutate({ action: "folder", account, folder }, { onSuccess: () => setDraft(null) })}
            >
              Save
            </Button>
          </Box>
          <Text className="text-sm text-muted-foreground">
            {SandboxFolder.safeParse(folder).success
              ? "Relative to each Bot’s directory on this Sandbox."
              : "Use a relative folder such as projects/app. The runs directory is reserved."}
          </Text>
        </Box>
      ) : null}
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
              loading={running === "attach"}
              loadingLabel="Linking…"
              onClick={() =>
                action.mutate({ action: "attach", ...(view.account ? { account } : {}), machine: machine.trim() })
              }
            >
              Link Computer
            </Button>
          </Box>
        </Box>
      ) : null}
      {view.hasKey && view.status === "running" ? (
        <ListSection
          legend="Instabox Coding Agents"
          items={[
            {
              id: "detect",
              title: "Check Coding Agents on Instabox",
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={action.isPending}
                  loading={running === "detect"}
                  loadingLabel="Checking…"
                  onClick={() => run("detect")}
                >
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
