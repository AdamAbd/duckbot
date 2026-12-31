import {
  useSetBotBrain,
  useBots,
  useApps,
  useComputers,
  useMcpServers,
  useModelSlots,
  useSettingsOfBots,
  useVendors,
} from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  canonicalModelId,
  entryProvider,
  interactiveBrain,
  providerOf,
  type AdvancedSlot,
  type BrainOverrides,
  type ModelSlot,
  type ModelSlots,
} from "@duckbot/domain";
import { Text, ThreadCard, ErrorCard } from "@duckbot/ui";
import { useEffect } from "react";
import { agentComputers, chatAgents, slotComputer } from "../computer/agent-computers";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { dayKey, hm, shortDay, useTimezone } from "../desk/shared";
import { modelLabel, providerLabel, providerProblem } from "../settings/catalog";
import { settingsParams } from "../settings/settings-route";
import type { SettingsParams } from "../settings/settings-tab";
import type { TurnProblem } from "./thread-model";

/**
 * Why a Turn failed: one card with one button. The button repairs the problem first, if the User can
 * repair it. After that, or for all other problems, it is `Try again`.
 *
 * `onRetry` is only for the newest reply. Work that must not start again has none.
 */
export function ProblemCard({
  bot,
  problem,
  onRetry,
}: {
  /** The slug of the Bot. */
  bot: string;
  problem: TurnProblem;
  onRetry?: (() => void) | undefined;
}) {
  switch (problem.kind) {
    case "model-key":
      return <ModelKeyCard vendor={problem.vendor} onRetry={onRetry} />;
    case "app":
      return <AppSignInCard app={problem.app} name={problem.name} onRetry={onRetry} />;
    case "mcp":
      return <McpCard problem={problem} onRetry={onRetry} />;
    case "model-stopped":
      return <ModelStoppedCard bot={bot} problem={problem} onRetry={onRetry} />;
    case "agent-computer":
      if (problem.reason === "off" && !onRetry)
        return <Text className="text-sm text-muted-foreground">The coding agent was off. Nothing started.</Text>;
      return <AgentComputerCard bot={bot} problem={problem} />;
    case "model":
      return <Failed description={problem.description} onRetry={onRetry} />;
    case "failed":
      return <Failed description="Something went wrong on my side." onRetry={onRetry} />;
    case "failover":
      return (
        <ErrorCard
          title="Main model didn't answer"
          description="Your backup model is answering instead. Nothing was lost."
        />
      );
  }
}

export function useOpenSettings() {
  const setSearch = useSearchUpdater();
  return (tab: string, params?: SettingsParams) =>
    setSearch(Object.fromEntries(Object.entries(settingsParams(tab, params)).map(([k, v]) => [k, v ?? undefined])));
}

/** Opens the picker of one slot. `ownOf`: the slug of the Bot, when the Bot has its own Model there. */
export function useChooseModel() {
  const openSettings = useOpenSettings();
  const nav = useNavigation();
  return (slot: ModelSlot | AdvancedSlot, ownOf?: string) =>
    ownOf
      ? nav.navigate({ pathname: `/chat/${ownOf}`, search: { panel: "profile", view: "models" } })
      : openSettings("models", { slot });
}

const Failed = ({ description, onRetry }: { description: string; onRetry?: (() => void) | undefined }) => (
  <ErrorCard title="Couldn't finish" description={description} {...(onRetry ? { onRetry } : {})} />
);

/** The newest state: the cached list can be from before the failure. */
function useFresh(query: { refetch: () => unknown; isFetchedAfterMount: boolean }): boolean {
  const { refetch, isFetchedAfterMount } = query;
  useEffect(() => void refetch(), [refetch]);
  return isFetchedAfterMount;
}

function ModelKeyCard({ vendor, onRetry }: { vendor: string | null; onRetry?: (() => void) | undefined }) {
  const openSettings = useOpenSettings();
  const vendors = useVendors();
  const fresh = useFresh(vendors);
  const entry = vendors.data?.find((v) => entryProvider(v) === vendor);
  if (fresh && entry && !providerProblem(entry))
    return <Failed description={onRetry ? "The key works now." : "The model key did not work."} onRetry={onRetry} />;
  return (
    <ErrorCard
      title="Model key unavailable"
      description="Check the key for this provider."
      retryLabel="Update key"
      onRetry={() => openSettings("models", entry && { provider: entryProvider(entry) })}
    />
  );
}

/** The Model of a slot now, and where the User changes it. An empty Background Model is the Main Model. */
function slotNow(slots: ModelSlots, brain: BrainOverrides, slot: ModelSlot) {
  if (slot === "main" && interactiveBrain(slots, brain).agent) return null;
  const used = slot === "background" && !brain.background && !slots.background ? "main" : slot;
  const model = (brain[used] ?? slots[used])?.model;
  return model ? { slot: used, model, own: Boolean(brain[used]) } : null;
}

function ModelStoppedCard({
  bot,
  problem: { vendor, model, slot, day, backup },
  onRetry,
}: {
  bot: string;
  problem: Extract<TurnProblem, { kind: "model-stopped" }>;
  onRetry?: (() => void) | undefined;
}) {
  const choose = useChooseModel();
  const slots = useModelSlots().data;
  const vendors = useVendors().data;
  const brain = useSettingsOfBots([bot])[0]?.data?.brain;
  const now = slots && brain ? slotNow(slots, brain, slot) : undefined;
  const same = now?.model.vendor === vendor && canonicalModelId(vendor, now.model.model) === model;
  if (now !== undefined && !same) {
    if (backup) return null;
    if (onRetry) return <Failed description="You chose a different model." onRetry={onRetry} />;
  }
  const name = modelLabel(model);
  const provider = providerLabel(providerOf({ vendor, model }), vendors);
  const reason = day ? `${provider} stopped ${name} on ${day}.` : `${provider} does not offer ${name} now.`;
  return (
    <ErrorCard
      title="Model not available"
      description={backup ? `${reason} Your backup model answered.` : reason}
      {...(same ? { retryLabel: "Choose Model", onRetry: () => choose(now.slot, now.own ? bot : undefined) } : {})}
    />
  );
}

/** No `Try again`: a message for one computer never starts again on a different one. */
function AgentComputerCard({
  bot,
  problem: { agent, reason, backup },
}: {
  bot: string;
  problem: Extract<TurnProblem, { kind: "agent-computer" }>;
}) {
  const choose = useChooseModel();
  const slots = useModelSlots().data;
  const computers = useComputers().data;
  const brain = useSettingsOfBots([bot])[0]?.data?.brain;
  if (reason === "changed")
    return <ErrorCard title="The computer changed" description="Nothing started. Choose the project again." />;
  const now = slots && brain && interactiveBrain(slots, brain);
  // The User selected a different Model or computer after this Turn.
  const repaired = now?.agentComputer && computers && !slotComputer(computers, now).problem;
  if (reason === "off") {
    if (now && (now.agent !== agent || repaired))
      return <Text className="text-sm text-muted-foreground">Send your message again to use the current model.</Text>;
    return (
      <AgentChoiceCard
        bot={bot}
        name={agent ? CODING_AGENT_LABELS[agent] : "This coding agent"}
        id={now?.agentComputer}
      />
    );
  }
  if (backup && now && (now.agent !== agent || repaired)) return null;
  const name = agent ? CODING_AGENT_LABELS[agent] : "The coding agent";
  return (
    <ErrorCard
      title={`${name} has no computer`}
      description={`Its computer is not in your account.${backup ? " Your provider model answered." : ""}`}
      retryLabel="Choose Model"
      onRetry={() => choose("main", brain?.agent || brain?.main ? bot : undefined)}
    />
  );
}

/** Choose for this Bot only. Never replay a message after a change. */
function AgentChoiceCard({ bot, name, id }: { bot: string; name: string; id: string | undefined }) {
  const choose = useChooseModel();
  const change = useSetBotBrain(bot);
  const computers = useComputers();
  const choices = computers.data ? chatAgents(computers.data) : [];
  const other = choices.find(
    (a) =>
      a.computer.id === id &&
      a.found.login === "signed_in" &&
      a.computer.state === null &&
      a.agent !== "opencode" &&
      (a.agent !== "claude-code" || (a.computer.kind === "desktop" && a.found.authMethods.includes("local_login"))),
  );
  const owner = useBots().data?.find((item) => item.slug === bot);
  const machine = computers.data && agentComputers(computers.data).find((item) => item.id === id);
  const where = machine ? " on " + machine.name : "";
  return (
    <ThreadCard
      className="rounded-2xl bg-subtle"
      title={<Text className="text-sm font-semibold">Choose a coding agent</Text>}
      description={`${owner?.name ?? "This Bot"} used ${name}. You turned it off${where}.`}
      primaryAction={
        other
          ? {
              label: "Use " + CODING_AGENT_LABELS[other.agent],
              disabled: change.isPending,
              onAction: () =>
                change.mutate(({ advanced: _advanced, ...saved }) => ({
                  ...saved,
                  agent: other.agent,
                  agentComputer: other.computer.id,
                  ...(other.agent === "claude-code"
                    ? { claude: { model: "sonnet", desktopAuth: "local_login", effort: "medium" } }
                    : {}),
                })),
            }
          : undefined
      }
      secondaryAction={{ label: "Choose another", disabled: change.isPending, onAction: () => choose("main", bot) }}
    >
      {change.error ? (
        <Text className="text-sm text-destructive">Could not save this choice. Choose another coding agent.</Text>
      ) : null}
    </ThreadCard>
  );
}

function AppSignInCard({ app, name, onRetry }: { app: string; name: string; onRetry?: (() => void) | undefined }) {
  const openSettings = useOpenSettings();
  const apps = useApps();
  const fresh = useFresh(apps);
  if (fresh && apps.data?.connections.some((a) => a.toolkit === app && a.status === "connected"))
    return onRetry ? <Failed description={`${name} is connected again.`} onRetry={onRetry} /> : null;
  return (
    <ErrorCard
      title={`${name} is disconnected`}
      description={`Your ${name} sign-in expired.`}
      retryLabel={`Reconnect ${name}`}
      onRetry={() => openSettings("apps", { show: "connected", app })}
    />
  );
}

function McpCard({
  problem: { server, name, reason, resetsAt },
  onRetry,
}: {
  problem: Extract<TurnProblem, { kind: "mcp" }>;
  onRetry?: (() => void) | undefined;
}) {
  const zone = useTimezone();
  if (reason === "sign-in") return <McpSignInCard server={server} name={name} onRetry={onRetry} />;
  if (reason === "not-connected") return <McpNotConnectedCard server={server} name={name} onRetry={onRetry} />;
  const key = resetsAt && dayKey(resetsAt, zone);
  const day = key && key !== dayKey(new Date(), zone) ? `${shortDay(key)}, ` : "at ";
  return (
    <ErrorCard
      title={`${name} reached its limit`}
      description={
        resetsAt ? `It works again ${day}${hm(resetsAt, zone)}.` : `${name} did not say when it works again.`
      }
    />
  );
}

/** An App without its key, or a server that does not work. */
function McpNotConnectedCard({
  server,
  name,
  onRetry,
}: {
  server: string;
  name: string;
  onRetry?: (() => void) | undefined;
}) {
  const openSettings = useOpenSettings();
  const servers = useMcpServers();
  useFresh(servers);
  const row = servers.data?.find((s) => s.id === server);
  if (row?.app && row.status === "needs-sign-in" && !row.signedIn)
    return (
      <ErrorCard
        title={`${name} did not connect`}
        description={`${name} needs a new key.`}
        retryLabel="Add key"
        onRetry={() => openSettings("apps", { app: row.app! })}
      />
    );
  return (
    <ErrorCard
      title={`${name} did not connect`}
      description="The server did not answer correctly."
      {...(onRetry ? { onRetry } : {})}
    />
  );
}

function McpSignInCard({
  server,
  name,
  onRetry,
}: {
  server: string;
  name: string;
  onRetry?: (() => void) | undefined;
}) {
  const openSettings = useOpenSettings();
  const servers = useMcpServers();
  const fresh = useFresh(servers);
  if (fresh && servers.data?.some((s) => s.id === server && s.status === "connected"))
    return onRetry ? <Failed description={`${name} is connected again.`} onRetry={onRetry} /> : null;
  return (
    <ErrorCard
      title={`${name} did not connect`}
      description={`Your ${name} sign-in expired.`}
      retryLabel={`Reconnect ${name}`}
      onRetry={() => openSettings("apps", { mcp: server })}
    />
  );
}
