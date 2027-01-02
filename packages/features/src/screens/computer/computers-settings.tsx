import {
  ApiError,
  useComputerAction,
  useComputers,
  useDetectDesktopAgents,
  useMe,
  usePlatform,
  useRevokeDesktop,
} from "@duckbot/data";
import { SandboxFolder } from "@duckbot/domain";
import { AgentUpdates, useCheckAgents } from "./agent-updates";
import { DesktopFolders } from "./desktop-folders";
import type { CodingAgent, ComputerView, DesktopView, DetectedAgent } from "@duckbot/domain";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Box,
  Button,
  Icon,
  InlineEmpty,
  Input,
  ListSection,
  SectionHeader,
  Text,
  type ListSectionItem,
} from "@duckbot/ui";
import { Clock, Plus, Folder, Laptop, Monitor, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { hm } from "../desk/shared";
import { useHeaderAction } from "../settings/header";
import { ConfirmDialog, LoadingRows, Logo, RetryButton, TextField, errorMessage } from "../settings/parts";
import { useUnsaved } from "../settings/unsaved";
import { AGENT_LOGOS, FOLDER_ERROR, AGENT_NAMES, AGENT_ORDER, needsPairAgain, useBridge } from "./bridge";
import { useOneClick } from "./one-click";
import { ComputerIcon } from "./name-color";
import { AddDesktop, ComputerTile, tileGrid } from "./computer-tiles";
import { PauseAllRuns } from "./pause-all";

const refreshIcon = <Icon as={RefreshCw} />;

export const DESKTOP_SYSTEM = { macos: "macOS", windows: "Windows", linux: "Linux" };

export interface ComputersSettingsProps {
  onOpen?: ((params: Record<string, string>) => void) | undefined;
  /** `Pair a Desktop` / `Pair again`: open F2 (`?settings=computers&pair=desktop`). */
  onPair: () => void;
  /** Missed Runs this week (Desk). The row shows only when more than 0. */
  missedRuns?: number;
  onOpenDesk?: () => void;
  /** Connect Instabox, or one more account (`?settings=computers&add=cloud`). */
  onAddCloud?: () => void;
  /** This account has a Computer, but its key is missing or Instabox did not accept it. */
  onFixKey?: (account: string) => void;
}

/** Add the date for earlier days in the User time zone. */
export function presenceText(
  desktop: Pick<DesktopView, "presence" | "lastSeenAt">,
  timeZone: string,
  now = new Date(),
) {
  if (desktop.presence === "online") return "Online now";
  const label = desktop.presence === "asleep" ? "Asleep since" : "Offline since";
  if (!desktop.lastSeenAt) return "Offline · Not connected yet";
  const seen = new Date(desktop.lastSeenAt);
  const day = (at: Date, year?: "numeric") =>
    new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year }).format(at);
  if (day(seen, "numeric") === day(now, "numeric")) return `${label} ${hm(seen, timeZone)}`;
  const sameYear = day(seen, "numeric").slice(-4) === day(now, "numeric").slice(-4);
  return `${label} ${day(seen, sameYear ? undefined : "numeric")} · ${hm(seen, timeZone)}`;
}

/**
 * Settings > Computers body (G6, F1 empty state). Web and mobile read `GET /api/computers`; the
 * Desktop app also reads the local daemon (`platform.bridge`) for `Pair again` and its own Runs.
 */
export function ComputersSettings({
  onOpen,
  onPair,
  missedRuns = 0,
  onOpenDesk,
  onAddCloud,
  onFixKey,
}: ComputersSettingsProps) {
  const computers = useComputers();
  const openDetails = onOpen;
  const zone = useMe().data?.user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = useBridge();
  const { waiting, retry } = useCheckAgents(computers.data, computers.refetch);
  /** `Refresh` also forgets a failed action, for example a full Instabox plan. */
  const [checks, setChecks] = useState(0);
  const data = computers.data;
  useHeaderAction(
    data
      ? {
          label: "Refresh",
          variant: "icon",
          media: refreshIcon,
          loading: waiting,
          loadingLabel: "Checking…",
          onAction: () => {
            setChecks((n) => n + 1);
            retry();
          },
        }
      : null,
  );
  if (!data) {
    // `Pause all Runs` stays: the Desktop app can stop its own Runs without the server. The `key` keeps
    // an open dialog when the list arrives.
    return (
      <Box className="flex flex-col gap-6">
        <PauseAllRuns key="pause-all" />
        {computers.error ? (
          <InlineEmpty title="Could not load your computers" description={loadProblem(computers.error)}>
            <RetryButton onRetry={() => computers.refetch()} />
          </InlineEmpty>
        ) : (
          <LoadingRows />
        )}
      </Box>
    );
  }
  const desktops = data.desktops;
  const boxes = data.sandboxes ?? [data.computer];
  const listed = openDetails ? boxes.filter(isListedCloud) : [];
  const setup = openDetails ? boxes.filter((box) => !isListedCloud(box)) : boxes;
  const pairButton = (
    <Button variant="outline" size="sm" onClick={onPair}>
      Pair a Desktop
    </Button>
  );
  return (
    <Box className="flex flex-col gap-6">
      <AgentUpdates view={data} />
      {computers.error ? (
        <Alert>
          <Icon as={TriangleAlert} className="size-4" />
          <AlertTitle>Could not refresh</AlertTitle>
          <AlertDescription>This is the last known state. Check your connection.</AlertDescription>
          <AlertAction>
            <RetryButton onRetry={() => computers.refetch()} />
          </AlertAction>
        </Alert>
      ) : null}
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
      {!openDetails ? <PauseAllRuns key="pause-all" /> : null}
      {openDetails ? (
        <Box className="flex flex-col gap-2 md:pt-1">
          <SectionHeader title="Desktops" />
          {desktops.length ? (
            <Box className={tileGrid}>
              {desktops.map((d) => (
                <ComputerTile
                  key={d.id}
                  name={d.name}
                  color={d.color}
                  agents={d.agents}
                  disabled={d.disabledAgents}
                  state={d.presence === "online" ? null : presenceText(d, zone)}
                  onOpen={() => openDetails({ desktop: d.id })}
                />
              ))}
            </Box>
          ) : null}
          <AddDesktop empty={desktops.length === 0} onPair={onPair} onOpen={openDetails} />
          {!desktops.length && local && !local.status?.desktopId ? <DesktopFolders /> : null}
        </Box>
      ) : (
        <Box className="flex flex-col gap-3">
          <SectionHeader title="Desktops" action={!onOpen && desktops.length > 0 ? pairButton : undefined} />
          {onOpen ? <AddDesktop empty={!desktops.length} onPair={onPair} onOpen={onOpen} /> : null}
          {desktops.length === 0 && !onOpen ? (
            <>
              {local && !local.status?.desktopId ? <DesktopFolders /> : null}
              <InlineEmpty
                title="No Desktop yet"
                description="Install the Duck Bot Desktop app on your computer and sign in. Then pair it here."
              >
                {pairButton}
              </InlineEmpty>
            </>
          ) : (
            desktops.map((d) => <DesktopSection key={d.id} desktop={d} onOpen={onOpen} />)
          )}
        </Box>
      )}
      <Box
        className={!openDetails ? "flex flex-col gap-3" : listed.length ? "flex flex-col gap-1" : "flex flex-col gap-2"}
      >
        <SectionHeader
          title="Cloud computers"
          action={
            openDetails && onAddCloud ? (
              <Button variant="outline" size="icon" aria-label="Add account" onClick={onAddCloud}>
                <Icon as={Plus} className="size-4" />
              </Button>
            ) : data.computer.hasKey || data.computer.computer ? (
              <Button variant="outline" size="sm" onClick={onAddCloud}>
                Add account
              </Button>
            ) : undefined
          }
        />
        {openDetails && listed.length ? (
          <Box className={tileGrid}>
            {listed.map((box) => (
              <ComputerTile
                key={box.computer.id}
                name={box.computer.name}
                cloud
                color={box.computer.color}
                agents={box.agents}
                disabled={box.disabledAgents}
                state={box.status === "running" ? null : COMPUTER_STATUS[box.status]}
                onOpen={() => openDetails({ computer: box.computer.id })}
              />
            ))}
          </Box>
        ) : null}
        {setup.map((view) => (
          <InstaboxSection
            key={view.account ?? "PRIMARY"}
            checks={checks}
            onOpen={onOpen}
            retry={() => computers.refetch()}
            view={view}
            onAddKey={view.computer || view.hasKey ? () => onFixKey?.(view.account ?? "PRIMARY") : onAddCloud}
          />
        ))}
      </Box>
      {openDetails ? <PauseAllRuns key="pause-all" compact /> : null}
    </Box>
  );
}

function isListedCloud(view: ComputerView): view is ComputerView & { computer: NonNullable<ComputerView["computer"]> } {
  return (
    !!view.computer &&
    // Older servers use the inline working folder editor.
    !!view.folders &&
    view.hasKey &&
    view.status !== "error" &&
    view.status !== "none" &&
    view.problem !== "key_rejected"
  );
}

function loadProblem(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error) : "Check your connection and try again.";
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
  if (availability === "Off") return { ...base, description: "Off" };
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
          disabled={pending || availability !== "Ready"}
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

function DesktopSection({ desktop, onOpen }: { desktop: DesktopView; onOpen: ComputersSettingsProps["onOpen"] }) {
  const local = useBridge();
  const detect = useDetectDesktopAgents();
  const revoke = useRevokeDesktop();
  const remove = useOneClick(revoke);
  const timeZone = useMe().data?.user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const presence = presenceText(desktop, timeZone);
  const here = local?.status?.desktopId === desktop.id;
  const [confirm, setConfirm] = useState(false);
  const [checked, setChecked] = useState<CodingAgent | null>(null);
  const items: ListSectionItem[] = [
    {
      id: desktop.id,
      media: <ComputerIcon color={desktop.color} />,
      title: onOpen ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto max-w-full truncate px-0"
          onClick={() => onOpen({ desktop: desktop.id })}
        >
          {desktop.name}
        </Button>
      ) : (
        desktop.name
      ),
      description: presence,
      value: DESKTOP_SYSTEM[desktop.platform],
      actions: (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Remove ${desktop.name}`}
          onClick={() => (onOpen ? onOpen({ desktop: desktop.id, remove: "1" }) : setConfirm(true))}
        >
          Remove
          {desktop.activeRuns ? " · Stops " + desktop.activeRuns + (desktop.activeRuns === 1 ? " Run" : " Runs") : ""}
        </Button>
      ),
    },
    {
      id: "folders",
      media: <Icon as={Folder} className="size-4" />,
      title: "Folder access",
      description:
        desktop.folders.map((f) => f.name).join(", ") ||
        (here
          ? "Bots use only their private folders."
          : "Bots use only their private folders. Allow a project in the Desktop app."),
      value: desktop.folders.length > 0 ? "Read and write" : "No access",
    },
    ...AGENT_ORDER.filter((a) => !desktop.availableAgents?.includes(a)).map((a) =>
      agentRow(
        desktop.id,
        desktop.disabledAgents?.includes(a)
          ? "Off"
          : desktop.presence === "online"
            ? "Ready"
            : desktop.presence === "asleep"
              ? "Asleep"
              : "Offline",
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
      {here && !onOpen ? <DesktopFolders /> : null}
      {detect.error ? <Text className="text-sm text-destructive">{errorMessage(detect.error)}</Text> : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={(open) => {
          revoke.reset();
          setConfirm(open);
        }}
        title={`Remove ${desktop.name}?`}
        description="Its Runs stop now, and Bots can no longer work on it. Your files stay there. You can pair it again later."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={revoke.isPending}
        error={revoke.error ? errorMessage(revoke.error) : null}
        onConfirm={() => remove(desktop.id, () => setConfirm(false))}
      />
    </>
  );
}

const COMPUTER_STATUS: Record<ComputerView["status"], string> = {
  none: "Runs commands and coding agents in the cloud",
  creating: "Starting",
  running: "Running",
  paused: "Paused",
  error: "Could not connect",
};

export function InstaboxSection({
  onOpen,
  detail,
  view,
  onAddKey,
  retry,
  checks,
}: {
  /** A new number is a new `Refresh`. It forgets a failed action and keeps the typed text. */
  checks: number;
  onOpen?: ComputersSettingsProps["onOpen"];
  detail?: boolean;
  retry: () => Promise<unknown>;
  view: ComputerView;
  onAddKey?: () => void;
}) {
  const action = useComputerAction();
  const [retrying, setRetrying] = useState(false);
  const [machine, setMachine] = useState("");
  const power = usePlatform().kind !== "desktop" && detail;
  const account = view.account ?? "PRIMARY";
  const [draft, setDraft] = useState<string | null>(null);
  const saved = view.folder ?? "work";
  const folder = draft ?? saved;
  const folderValid = SandboxFolder.safeParse(folder).success;
  const { question, release } = useUnsaved(folder !== saved || machine !== "");
  const send = useOneClick(action);
  const connected = (result: ComputerView) => {
    setMachine("");
    if (result?.computer && onOpen) {
      release();
      onOpen({ computer: result.computer.id, edit: "name" });
    }
  };
  const run = (a: "create" | "wake" | "pause" | "detect") =>
    send({ action: a, account }, a === "create" ? connected : undefined);
  const reason = action.error instanceof ApiError ? action.error.details.reason : undefined;
  /** Instabox refused one more Computer. It stays while the User links one that already exists. */
  const [full, setFull] = useState(false);
  const forget = useEffectEvent(() => {
    action.reset();
    setFull(false);
  });
  useEffect(() => {
    if (checks > 0) forget();
  }, [checks]);
  if (reason === "quota_reached" && !full) setFull(true);
  const rejected = view.problem === "key_rejected" || reason === "key_rejected";
  const sent = action.isPending ? action.variables : null;
  /** The action that waits for the server. */
  const running = typeof sent === "string" ? sent : sent?.action;
  let button: { label: string; onClick?: () => void; waits?: string; loadingLabel?: string } | null = null;
  if (!view.hasKey) button = { label: "Connect", onClick: onAddKey };
  else if (rejected)
    button = {
      label: "Fix",
      onClick: () => {
        action.reset();
        onAddKey?.();
      },
    };
  else if (view.status === "error")
    button = {
      label: "Try again",
      onClick: () => {
        setRetrying(true);
        void retry().finally(() => setRetrying(false));
      },
      loadingLabel: "Checking…",
    };
  else if (view.status === "none" && !full)
    button = { label: "Create Computer", onClick: () => run("create"), waits: "create", loadingLabel: "Creating…" };
  else if (view.status === "paused")
    button = { label: "Wake", onClick: () => run("wake"), waits: "wake", loadingLabel: "Waking…" };
  else if (view.status === "running")
    button = { label: "Pause", onClick: () => run("pause"), waits: "pause", loadingLabel: "Pausing…" };
  const problem = rejected ? "Key was rejected" : view.hasKey && view.status === "error" ? COMPUTER_STATUS.error : null;
  const delay =
    power && view.hasKey && !problem && view.status === "running" ? view.computer?.autoPauseMinutes : undefined;
  const state = !view.hasKey
    ? view.computer
      ? "Add your Instabox key to use it again"
      : "It works when your Desktops are off."
    : full && view.status === "none"
      ? "Your Instabox plan is full. Link a Computer that you already have."
      : full && view.status === "paused"
        ? "Your Instabox plan is full. Pause another box."
        : COMPUTER_STATUS[view.status];
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend={power ? "Power" : account === "PRIMARY" ? undefined : account}
        items={[
          {
            id: "instabox",
            media:
              !detail && (view.computer || onOpen) ? (
                <ComputerIcon color={view.computer?.color ?? "cyan"} cloud />
              ) : (
                <Icon as={power ? Clock : Monitor} className="size-4" />
              ),
            title: power ? (
              delay ? (
                `Sleeps after ${delay} ${delay === 1 ? "minute" : "minutes"}`
              ) : problem ? (
                "Instabox"
              ) : (
                state
              )
            ) : detail ? (
              "Power"
            ) : view.computer ? (
              onOpen ? (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto max-w-full truncate px-0"
                  onClick={() => onOpen({ computer: view.computer!.id })}
                >{`Instabox · ${view.computer.name}`}</Button>
              ) : (
                `Instabox · ${view.computer.name}`
              )
            ) : view.hasKey ? (
              "Instabox"
            ) : (
              "No cloud computer yet"
            ),
            description: problem ? (
              <Text className="text-sm text-destructive">{problem}</Text>
            ) : delay ? (
              "It wakes up when a Bot needs it."
            ) : power ? undefined : (
              state
            ),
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
      {view.computer && !detail && !view.folders ? (
        <Box className="flex flex-col gap-1.5">
          <TextField
            id={`folder-${account}`}
            label="Working folder"
            name={`Working folder for ${view.computer.name}`}
            value={folder}
            error={folderValid ? null : FOLDER_ERROR}
            hint="Relative to each Bot’s directory on this Computer."
            onChange={setDraft}
            action={
              <Button
                size="sm"
                variant="outline"
                disabled={action.isPending || !folderValid || folder === saved}
                loading={running === "folder"}
                loadingLabel="Saving…"
                onClick={() =>
                  send(
                    {
                      action: "folder",
                      account,
                      folder,
                      computerId: view.computer!.id,
                      folderRevision: view.folderRevision ?? 0,
                      folderId: saved,
                      previous: saved,
                    },
                    () => setDraft(null),
                  )
                }
              >
                Save
              </Button>
            }
          />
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
                send({ action: "attach", ...(view.account ? { account } : {}), machine: machine.trim() }, connected)
              }
            >
              Link Computer
            </Button>
          </Box>
        </Box>
      ) : null}
      {!detail && view.hasKey && view.status === "running" ? (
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
              description: view.disabledAgents?.includes(item.agent)
                ? "Off"
                : !item.installed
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
      {action.error && !reason ? <Text className="text-sm text-destructive">{errorMessage(action.error)}</Text> : null}
      {question}
    </Box>
  );
}
