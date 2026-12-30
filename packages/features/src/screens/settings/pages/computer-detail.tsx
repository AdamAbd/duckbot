import {
  useComputerAction,
  useRevokeDesktop,
  useActiveCodingRuns,
  useBots,
  useComputers,
  useModelSlots,
  useSettingsOfBots,
  useStopCodingRun,
} from "@duckbot/data";
import {
  interactiveBrain,
  isCodingRunActive,
  computerRunPath,
  type Bot,
  type CodingRun,
  type ComputersView,
  type DesktopView,
  type ComputerView,
} from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DetailHeader,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListSection,
  Text,
} from "@duckbot/ui";
import { ComputerIcon, NameColorDialog } from "../../computer/name-color";
import { Ellipsis, Pencil } from "lucide-react";
import { useState } from "react";
import { botCharacter } from "../../bots/contacts";
import { AgentSwitches } from "../../computer/agent-switches";
import { useBridge } from "../../computer/bridge";
import { CloudFolders } from "../../computer/cloud-folders";
import { desktopOf } from "../../computer/computer-name";
import { DESKTOP_SYSTEM, InstaboxSection, presenceText } from "../../computer/computers-settings";
import { DesktopFolders, folderRow } from "../../computer/desktop-folders";
import { useOneClick } from "../../computer/one-click";
import { useTimezone } from "../../desk/shared";
import { ErrorState, NotReady, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { InstaboxKeyDialog } from "./vault";

function Stop({ bot, run }: { bot: Bot; run: CodingRun }) {
  const stop = useStopCodingRun(bot.slug);
  const send = useOneClick(stop);
  return (
    <Box className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        loading={stop.isPending}
        loadingLabel="Stopping…"
        onClick={() => send(run.id)}
      >
        Stop
      </Button>
      {stop.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{errorMessage(stop.error)}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function ComputerDetail({ params, open }: SettingsPageProps) {
  const computers = useComputers();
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
  const settings = useSettingsOfBots(slugs);
  const local = useBridge();
  const zone = useTimezone();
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
  const assignments = bots.data.map((bot, i) => {
    const s = settings[i]?.data;
    const runsHere = desktop
      ? s?.execution === "desktop" && desktopOf(s, view.desktops)?.id === desktop.id
      : s?.execution === "computer" && (s.sandboxAccount ?? "PRIMARY") === account;
    const choice = s && slots.data && interactiveBrain(slots.data, s.brain);
    const agent = (choice?.agentComputer ? choice.agentComputer === machine.id : runsHere) ? choice?.agent : undefined;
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
  const presence = desktop ? presenceText(desktop, zone, new Date(), true) : "Instabox";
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
            className="relative size-12 rounded-full"
            aria-label="Name and color"
            onClick={() => onEdit(true)}
          >
            <ComputerIcon cloud={!!box} color={machine.color} />
            <Box className="absolute right-0 bottom-0 flex size-5 items-center justify-center rounded-full border border-border bg-background">
              <Icon as={Pencil} className="size-3" />
            </Box>
          </Button>
        }
        action={
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={`${machine.name} options`}>
                  <Icon as={Ellipsis} />
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit(true)}>Name and color</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onRemove(true)}>
                Remove{runs.length ? " · Stops " + runs.length + (runs.length === 1 ? " Run" : " Runs") : ""}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
              ? "It loses access now. Files stay on it. You can pair it again."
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
                media: <DuckAvatar character={botCharacter(bot)} size={32} />,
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
      <ListSection
        legend="Running now"
        items={
          runs.length
            ? runs.map(({ bot, run }) => ({
                id: run.id,
                media: <DuckAvatar character={botCharacter(bot)} size={32} />,
                title: run.title || bot.name,
                description: bot.name,
                actions: <Stop key={run.id} bot={bot} run={run} />,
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
        <ListSection
          legend="Folders"
          items={
            folders.length
              ? folders.map((f) => folderRow(f, folderUsers(f.path)))
              : [{ id: "none", title: "No access" }]
          }
        />
      )}
      <AgentSwitches
        machine={machine}
        source={desktop ?? box!}
        assignments={assignments}
        ready={!!slots.data && settings.every((s) => !!s.data)}
        onModels={(agent) => open({ agent, computer: machine.id }, { tab: "models" })}
      />
      {!slots.data && slots.error ? <NotReady queries={[slots]} /> : null}
      <ListSection
        legend="Information"
        items={[
          {
            id: "system",
            title: "System",
            value: desktop ? DESKTOP_SYSTEM[desktop.platform] : "Linux · Instabox",
          },
          {
            id: "date",
            title: desktop ? "Paired" : "Created",
            value: date.toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: zone }),
          },
          {
            id: "bots",
            title: "Bots",
            description: settings.some((s) => !s.data) ? "Checking…" : users.map((b) => b.name).join(", ") || "None",
          },
        ]}
      />
      {settings.some((s) => !s.data && (s.isError || s.isPaused)) ? <NotReady queries={settings} /> : null}
    </Box>
  );
}
