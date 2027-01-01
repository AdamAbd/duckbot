import { OpenScreen } from "../../computer/screen-view";
import {
  useComputerAction,
  usePlatform,
  useRefreshAgentAssignments,
  useRevokeDesktop,
  useActiveCodingRuns,
  useCodingRunLists,
  useBots,
  useComputers,
  useModelSlots,
  useSettingsOfBots,
} from "@duckbot/data";
import {
  computerAssignment,
  isCodingRunActive,
  computerRunPath,
  type ComputersView,
  type DesktopView,
  type ComputerView,
} from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DetailHeader,
  Drawer,
  DrawerContent,
  DrawerTitle,
  useIsMobile,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListSection,
  SectionHeader,
  Text,
  useRetry,
} from "@duckbot/ui";
import { ComputerWindow, RunOutputDialog } from "../../computer/run-output";
import { ComputerIcon, NameColorDialog } from "../../computer/name-color";
import { Ellipsis, KeyRound, Monitor, Pencil, RefreshCw, SquareTerminal, Trash2 } from "lucide-react";
import { useState } from "react";
import { botCharacter } from "../../bots/contacts";
import { AgentSwitches, Stop, runDescription } from "../../computer/agent-switches";
import { useBridge } from "../../computer/bridge";
import { CloudFolders } from "../../computer/cloud-folders";
import { DESKTOP_SYSTEM, InstaboxSection, presenceText } from "../../computer/computers-settings";
import { DesktopFolders, folderRow } from "../../computer/desktop-folders";
import { useOneClick } from "../../computer/one-click";
import { useNow, useTimezone } from "../../desk/shared";
import { useHeaderAction } from "../header";
import { ErrorState, NotReady, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { InstaboxKeyDialog } from "./vault";

const refreshIcon = <Icon as={RefreshCw} />;

export function ComputerDetail({ params, open }: SettingsPageProps) {
  const computers = useComputers();
  const refresh = useRetry(useRefreshAgentAssignments());
  useHeaderAction({
    label: "Refresh",
    media: refreshIcon,
    variant: "icon",
    loading: refresh.waiting,
    loadingLabel: "Checking…",
    onAction: refresh.retry,
  });
  const cloud = useComputerAction();
  const revoke = useRevokeDesktop();
  const removeCloud = useOneClick(cloud);
  const removeDesktop = useOneClick(revoke);
  const view = computers.data;
  if (!view) return <NotReady queries={[computers]} />;
  const desktop = view.desktops.find((d) => d.id === params["desktop"]);
  const box = (view.sandboxes ?? [view.computer]).find((v) => v.computer && v.computer.id === params["computer"]);
  if (!desktop && !box)
    return (
      <InlineEmpty title="Computer not found" description="Choose another computer.">
        <Button variant="outline" onClick={() => open({}, { replace: true })}>
          Back to Computers
        </Button>
      </InlineEmpty>
    );
  const back = () => open({}, { replace: true });
  const removal = desktop ? revoke : cloud;
  const target: SettingsPageProps["params"] = desktop ? { desktop: desktop.id } : { computer: box!.computer!.id };
  return (
    <Details
      removing={params["remove"] === "1"}
      onRemove={(show) => {
        removal.reset();
        open(show ? { ...target, remove: "1" } : target, { replace: true });
      }}
      pending={removal.isPending}
      error={removal.error ? errorMessage(removal.error) : null}
      confirm={() =>
        desktop
          ? removeDesktop(desktop.id, back)
          : removeCloud({ action: "remove", computerId: box!.computer!.id, account: box!.account ?? "PRIMARY" }, back)
      }
      key={`${desktop?.id ?? box?.computer?.id}-${params["remove"] === "1"}`}
      desktop={desktop}
      box={box}
      view={view}
      open={open}
      editing={params["edit"] === "name" && params["remove"] !== "1"}
      onEdit={(editing) =>
        open(
          {
            ...target,
            ...(editing ? { edit: "name" } : {}),
          },
          { replace: true },
        )
      }
      retry={() => computers.refetch()}
    />
  );
}

type DetailsProps = {
  open: SettingsPageProps["open"];
  desktop: DesktopView | undefined;
  box: ComputerView | undefined;
  view: ComputersView;
  removing: boolean;
  onRemove: (show: boolean) => void;
  pending: boolean;
  error: string | null;
  confirm: () => void;
  editing: boolean;
  onEdit: (editing: boolean) => void;
  retry: () => Promise<unknown>;
};

function RecentOutput({
  bots,
  computerId,
  open,
}: {
  bots: string[];
  computerId: string;
  open: (selection: { bot: string; runId: string }) => void;
}) {
  const lists = useCodingRunLists(bots, computerId);
  const last = lists
    .flatMap((list, i) =>
      (list.data ?? [])
        .filter((run) => run.executor === "computer" && run.computerId === computerId)
        .map((run) => ({ run, bot: bots[i]! })),
    )
    .sort((a, b) => Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt))[0];
  const failed = lists.find((list) => list.isError);
  if (failed) return <ErrorState error={failed.error} onRetry={() => failed.refetch()} />;
  return (
    <Button
      size="action"
      className="rounded-full px-5"
      disabled={!last || lists.some((list) => list.isPending)}
      onClick={() => last && open({ bot: last.bot, runId: last.run.id })}
    >
      See output
    </Button>
  );
}

function Details({
  open,
  desktop,
  box,
  view,
  retry,
  editing,
  onEdit,
  removing,
  onRemove,
  pending,
  error,
  confirm,
}: DetailsProps) {
  const bots = useBots();
  const slots = useModelSlots();
  const slugs = bots.data?.map((b) => b.slug) ?? [];
  const lists = useActiveCodingRuns(slugs);
  const now = useNow(lists.some((list) => list.data?.length) ? 30_000 : null);
  const settings = useSettingsOfBots(slugs);
  const local = useBridge();
  const zone = useTimezone();
  const { kind } = usePlatform();
  const mobile = kind === "mobile";
  const narrow = useIsMobile();
  const compact = narrow && kind !== "desktop";
  const [menu, setMenu] = useState(false);
  const [screenOpen, setScreenOpen] = useState(false);
  const [output, setOutput] = useState<{ bot: string; runId: string } | null>(null);
  const [fix, setFix] = useState(false);
  const unavailable = removing && lists.find((list) => list.isError || list.isPaused);
  if (unavailable) return <ErrorState error={unavailable.error} onRetry={() => unavailable.refetch()} />;
  if (!bots.data || lists.some((list) => !list.data || (removing && !list.isFetchedAfterMount)))
    return <NotReady queries={[bots, ...lists]} />;
  const account = box?.account ?? "PRIMARY";
  const machine = desktop ?? box!.computer!;
  const runs = lists.flatMap((list, i) =>
    list
      .data!.filter(
        (run) =>
          isCodingRunActive(run.status) &&
          (desktop
            ? run.executor === "desktop" && run.desktopId === desktop.id
            : run.executor === "computer" && run.computerId === machine.id),
      )
      .map((run) => ({ bot: bots.data![i]!, run })),
  );
  const screenBot = box?.capabilities?.screenView
    ? bots.data.find((_, i) => {
        const current = settings[i]?.data;
        return (
          current?.execution === "computer" &&
          (current.sandboxAccount ?? "PRIMARY") === account &&
          current.policy.levels.read === "allow"
        );
      })
    : undefined;
  const headless = box && !box.capabilities?.screenView;
  const editLabel = (
    <>
      <Icon as={Pencil} />
      {mobile ? <Text className="text-sm font-medium">Name and color</Text> : "Name and color"}
    </>
  );
  const removeLabel = (
    <>
      <Icon as={Trash2} />
      <Box className="flex flex-col items-start">
        <Text className={runs.length ? "text-sm" : "text-sm text-destructive"}>Remove</Text>
        {runs.length ? (
          <Text className={compact ? "text-sm font-normal! text-muted-foreground!" : "text-sm text-muted-foreground"}>
            {"Stops " + runs.length + (runs.length === 1 ? " Run" : " Runs")}
          </Text>
        ) : null}
      </Box>
    </>
  );
  const single = headless && runs.length === 1 ? runs[0] : undefined;
  const outputAction = headless ? (
    <>
      {single ? (
        <Button
          size="action"
          className="rounded-full px-5"
          onClick={() => setOutput({ bot: single.bot.slug, runId: single.run.id })}
        >
          See output
        </Button>
      ) : null}
      {!runs.length ? <RecentOutput bots={slugs} computerId={machine.id} open={setOutput} /> : null}
    </>
  ) : null;
  const assignments = bots.data.map((bot, i) => {
    const s = settings[i]?.data;
    const { runsHere, agent } = s
      ? computerAssignment(s, slots.data, desktop ?? box!, view.desktops)
      : { runsHere: false, agent: undefined };
    const active = runs.filter((r) => r.bot.id === bot.id);
    return { bot, agent, active, uses: runsHere || !!agent || active.length > 0 };
  });
  const users = assignments.filter((a) => a.uses).map((a) => a.bot);
  const folderUsers = (path: string) => {
    const base = path.replace(/\/+$/, "");
    return runs
      .filter(({ run, bot }) => {
        const folder = desktop ? (run.folder ?? run.projectDir) : computerRunPath(bot.id, run.folder);
        return (!desktop && !folder) || folder === base || folder?.startsWith(base + "/");
      })
      .map(({ bot }) => bot);
  };
  const date = new Date(desktop?.pairedAt ?? box!.computer!.createdAt);
  const presence = desktop
    ? presenceText(desktop, zone, undefined, mobile ? "Offline since" : undefined)
    : box?.status === "running"
      ? "Running in the cloud"
      : "Instabox";
  const folders = desktop?.folders ?? [];
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        title={machine.name}
        description={presence}
        media={
          <Button
            size="icon-lg"
            variant="ghost"
            className={compact ? "relative size-14 rounded-full p-0" : "relative size-[60px] rounded-full p-0"}
            aria-label="Name and color"
            onClick={() => onEdit(true)}
          >
            <ComputerIcon large compact={compact} cloud={!!box} instabox={!!box && !mobile} color={machine.color} />
            <Box
              className={`absolute flex items-center justify-center rounded-full border border-border bg-background ${kind !== "desktop" ? "-right-0.5 -bottom-0.5 size-6 shadow-solid-raised" : "right-0 bottom-0 size-5"}`}
            >
              <Icon as={Pencil} className="size-3" />
            </Box>
          </Button>
        }
        action={
          narrow ? (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={machine.name + " options"}
                onClick={() => setMenu(true)}
              >
                <Icon as={Ellipsis} />
              </Button>
              <Drawer open={menu} onOpenChange={setMenu}>
                <DrawerContent aria-describedby={undefined}>
                  <DrawerTitle className="sr-only">{machine.name} options</DrawerTitle>
                  <Box className="flex flex-col p-4" role="menu">
                    <Button
                      variant="ghost"
                      role="menuitem"
                      className="h-12 justify-start gap-3 px-0 font-medium"
                      onClick={() => {
                        setMenu(false);
                        onEdit(true);
                      }}
                    >
                      {editLabel}
                    </Button>
                    <Button
                      variant="ghost"
                      role="menuitem"
                      className="h-17 justify-start gap-3 px-0"
                      onClick={() => {
                        setMenu(false);
                        onRemove(true);
                      }}
                    >
                      {removeLabel}
                    </Button>
                  </Box>
                </DrawerContent>
              </Drawer>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`${machine.name} options`}>
                    <Icon as={Ellipsis} />
                  </Button>
                }
              />
              <DropdownMenuContent
                align="end"
                sideOffset={30}
                className={
                  kind === "web"
                    ? "w-70 rounded-[16px]! border border-border p-1.5 ring-0"
                    : "w-70 border border-border p-1.5 ring-0"
                }
              >
                <DropdownMenuItem
                  className={kind === "web" ? "h-9 gap-3 px-2.5 font-medium" : "h-9 gap-3 px-2.5"}
                  onSelect={() => onEdit(true)}
                >
                  {editLabel}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={runs.length ? "h-14 gap-3 px-2.5" : "h-9 gap-3 px-2.5"}
                  onSelect={() => onRemove(true)}
                >
                  {removeLabel}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      />
      {removing ? (
        <ActionDialog
          open
          danger
          wide
          onOpenChange={onRemove}
          title={`Remove ${machine.name}?`}
          description={
            desktop
              ? "It loses access now. Files stay on it."
              : "Duck Bot loses access now. The Computer and its files stay at Instabox. Your key stays in Vault."
          }
          primaryAction={{
            label: runs.length ? "Stop Runs and remove" : "Remove",
            loading: pending,
            loadingLabel: "Removing…",
            onAction: confirm,
          }}
          error={error}
        >
          {runs.length ? (
            <ListSection
              items={runs.map(({ bot, run }) => ({
                id: run.id,
                media: <DuckAvatar character={botCharacter(bot)} size={kind !== "desktop" ? 36 : 32} />,
                title: bot.name,
                description: `Stops: ${run.title || run.id}${run.status === "waiting" ? " · Waiting for Approval" : ""}`,
              }))}
            />
          ) : null}
        </ActionDialog>
      ) : null}
      {editing ? <NameColorDialog view={view} id={machine.id} onClose={() => onEdit(false)} /> : null}
      {box ? <InstaboxSection view={box} checks={0} retry={retry} onAddKey={() => setFix(true)} detail /> : null}
      {fix ? <InstaboxKeyDialog account={account} onClose={() => setFix(false)} /> : null}
      {screenBot ? <OpenScreen bot={screenBot.slug} targetId={machine.id} /> : null}
      {headless ? (
        <InlineEmpty
          title="This Computer has no screen"
          description="Your Bots can still run commands and use files."
          icon={<Icon as={Monitor} className="size-6" />}
        >
          <Box className="flex flex-row flex-wrap items-center justify-center gap-2">
            {!mobile ? (
              <Button variant="outline" onClick={() => setScreenOpen(true)}>
                View screen
              </Button>
            ) : null}
            {outputAction}
          </Box>
        </InlineEmpty>
      ) : null}
      {headless && screenOpen && !output ? (
        <ComputerWindow
          title="Computer"
          owner={single?.bot}
          label={machine.name}
          description={single ? "Working" : "Cloud computer"}
          onClose={() => setScreenOpen(false)}
          actions={
            <>
              <Box />
              <Box>{outputAction}</Box>
            </>
          }
        >
          <Box className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto bg-popover px-6 pb-9 text-center">
            <Icon as={Monitor} className="size-6" />
            <Text className="text-2xl font-semibold">This Computer has no screen</Text>
            <Text className="text-sm text-muted-foreground">Your Bots can still run commands and use files.</Text>
            {runs.length > 1 ? (
              <Box className="flex max-h-1/2 w-full max-w-md flex-col gap-2 overflow-auto">
                {runs.map(({ bot, run }) => (
                  <Box key={run.id} className="flex flex-row items-center justify-between gap-2">
                    <Text className="truncate text-sm">
                      {bot.name} · {run.title || run.id}
                    </Text>
                    <Button onClick={() => setOutput({ bot: bot.slug, runId: run.id })}>See output</Button>
                  </Box>
                ))}
              </Box>
            ) : null}
          </Box>
        </ComputerWindow>
      ) : null}
      {output ? <RunOutputDialog {...output} store={null} onClose={() => setOutput(null)} /> : null}
      <ListSection
        legend="Running now"
        items={
          runs.length
            ? runs.map(({ bot, run }) => ({
                id: run.id,
                media: <DuckAvatar character={botCharacter(bot)} size={kind !== "desktop" ? 36 : 32} />,
                title: run.title || bot.name,
                description: runDescription(bot.name, run.startedAt, now),
                actions: (
                  <Box className="flex flex-row flex-wrap items-center gap-2">
                    {!single ? (
                      <Button
                        aria-label={mobile ? "See output" : undefined}
                        size={compact ? "icon-sm" : "sm"}
                        variant={headless ? "default" : "outline"}
                        onClick={() => setOutput({ bot: bot.slug, runId: run.id })}
                      >
                        {compact ? (
                          <>
                            <Icon as={SquareTerminal} />
                            {mobile ? null : <Text className="sr-only">See output</Text>}
                          </>
                        ) : (
                          "See output"
                        )}
                      </Button>
                    ) : null}
                    <Stop key={run.id} bot={bot} run={run} />
                  </Box>
                ),
              }))
            : [{ id: "none", title: "No active Runs" }]
        }
      />
      {box ? (
        <CloudFolders
          view={box}
          inUse={folderUsers}
          legacy={settings.flatMap((s) => s.data?.sandboxFolders?.[account] ?? [])}
        />
      ) : desktop && local?.status?.desktopId === desktop.id ? (
        <DesktopFolders
          inUse={folderUsers}
          refreshRuns={() => {
            for (const list of lists) void list.refetch();
          }}
        />
      ) : (
        <Box className="flex flex-col gap-2">
          <ListSection
            legend="Folders"
            items={
              folders.length
                ? folders.map((f) => folderRow(f, folderUsers(f.path), undefined, kind !== "desktop" ? 28 : 24))
                : [{ id: "none", title: "No access" }]
            }
          />
          {folders.length ? (
            <Text className="text-sm text-muted-foreground">
              Bots can use these folders and everything inside them.
            </Text>
          ) : null}
        </Box>
      )}
      <AgentSwitches
        machine={machine}
        source={desktop ?? box!}
        assignments={assignments}
        ready={!!slots.data && settings.every((s) => !!s.data)}
        onModels={(agent) => open({ agent, computer: machine.id }, { tab: "models" })}
      />
      {!slots.data && slots.error ? <NotReady queries={[slots]} /> : null}
      {kind !== "desktop" && box?.hasKey ? (
        <ListSection
          legend="Key"
          items={[
            {
              id: "instabox-key",
              media: <Icon as={KeyRound} className="size-4" />,
              title: "Instabox key",
              actions: (
                <Button variant="outline" size="sm" onClick={() => setFix(true)}>
                  Replace
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      <Box className="flex flex-col">
        <SectionHeader title="Information" />
        <Box className="flex min-h-11 flex-row items-center border-b border-border py-2">
          <Text className={mobile ? "w-32 mr-4 text-sm text-muted-foreground" : "w-1/4 text-sm text-muted-foreground"}>
            Used by
          </Text>
          <Box
            className={
              mobile ? "flex min-w-0 flex-1 flex-col gap-2" : "flex min-w-0 flex-1 flex-row flex-wrap gap-x-4 gap-y-2"
            }
          >
            {settings.some((s) => !s.data) ? (
              <Text className="text-sm">Checking…</Text>
            ) : users.length ? (
              users.map((bot) => (
                <Box key={bot.id} className="flex max-w-full flex-row items-center gap-2">
                  <DuckAvatar character={botCharacter(bot)} size={24} />
                  <Text className="min-w-0 text-sm [overflow-wrap:anywhere]">{bot.name}</Text>
                </Box>
              ))
            ) : (
              <Text className="text-sm">None</Text>
            )}
          </Box>
        </Box>
        <Box className="flex min-h-11 flex-row items-center border-b border-border">
          <Text className={mobile ? "w-32 mr-4 text-sm text-muted-foreground" : "w-1/4 text-sm text-muted-foreground"}>
            System
          </Text>
          <Text className="text-sm">{desktop ? DESKTOP_SYSTEM[desktop.platform] : "Linux · Instabox"}</Text>
        </Box>
        {desktop?.protocol === 1 ? (
          <Text className="py-2 text-sm text-muted-foreground">Update Desktop for remote access.</Text>
        ) : null}
        <Box className="flex min-h-11 flex-row items-center">
          <Text className={mobile ? "w-32 mr-4 text-sm text-muted-foreground" : "w-1/4 text-sm text-muted-foreground"}>
            {kind !== "desktop" ? "Added" : desktop ? "Paired" : "Created"}
          </Text>
          <Text className="text-sm">{date.toLocaleDateString("en-GB", { dateStyle: "long", timeZone: zone })}</Text>
        </Box>
      </Box>
      {settings.some((s) => !s.data && (s.isError || s.isPaused)) ? <NotReady queries={settings} /> : null}
    </Box>
  );
}
