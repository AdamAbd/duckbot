import { usePlatform, useComputerAction, useComputers, useDetectDesktopAgents, useModelSlots } from "@duckbot/data";
import {
  claudeCapabilities,
  ClaudeOptions,
  CODING_AGENT_LABELS,
  codexCapabilities,
  type AgentOptions,
  type CodingAgent,
  type DetectedAgent,
  type ModelSlots,
} from "@duckbot/domain";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Box,
  Button,
  ComputerDot,
  ComputerLabel,
  DetailHeader,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  useIsMobile,
  Icon,
  InlineEmpty,
  ListSection,
  LogoTile,
  SectionHeader,
  Text,
  useRetry,
  type ListSectionItem,
} from "@duckbot/ui";
import { Ellipsis, RefreshCw, TriangleAlert } from "lucide-react";
import { agentComputers, agentsOnComputers } from "../../computer/agent-computers";
import { AGENT_LOGOS } from "../../computer/bridge";
import { useTimezone } from "../../desk/shared";
import { modelLabel } from "../catalog";
import { useHeaderAction } from "../header";
import { Logo, NotReady, RetryButton, errorMessage } from "../parts";
import { ProviderRow, Rows } from "./model-rows";
import { checkedTime } from "./usage-limits";

const refreshIcon = <Icon as={RefreshCw} />;

const MAKER: Record<CodingAgent, string> = {
  "claude-code": "Anthropic",
  codex: "OpenAI",
  agy: "Google",
  opencode: "Anomaly",
};

/** The states come from the last answer, so an old answer says that it is old. */
function OldState() {
  const computers = useComputers();
  if (!computers.data || !computers.error) return null;
  return (
    <Alert>
      <Icon as={TriangleAlert} className="size-4" />
      <AlertTitle>Could not check your computers</AlertTitle>
      <AlertDescription>This is the last known state.</AlertDescription>
      <AlertAction>
        <RetryButton onRetry={() => computers.refetch()} />
      </AlertAction>
    </Alert>
  );
}

/** Settings → Models: one row for each Coding Agent on each computer (Figma 10.01 F30). */
export function CodingAgents({
  onOpenAgent,
  onOpenComputers,
}: {
  onOpenAgent: (agent: CodingAgent, computer: string) => void;
  onOpenComputers: () => void;
}) {
  const computers = useComputers();
  const rows = computers.data ? agentsOnComputers(computers.data) : [];
  const unchecked = computers.data && agentComputers(computers.data).some((c) => !c.checkedAt);
  return (
    <Box className="flex flex-col gap-1">
      <SectionHeader title="Coding agents" />
      <OldState />
      {!computers.data ? (
        <NotReady queries={[computers]} rows={1} />
      ) : rows.length > 0 ? (
        <Rows>
          {rows.map(({ agent, computer }) => (
            <ProviderRow
              key={`${agent}/${computer.id}`}
              logo={<Logo app={AGENT_LOGOS[agent]} name={CODING_AGENT_LABELS[agent]} size={20} />}
              title={CODING_AGENT_LABELS[agent]}
              description={
                <ComputerLabel
                  name={computer.name}
                  color={computer.color}
                  state={computer.disabledAgents?.includes(agent) ? "Off" : computer.state}
                />
              }
              onOpen={() => onOpenAgent(agent, computer.id)}
            />
          ))}
        </Rows>
      ) : (
        <InlineEmpty
          title="No coding agent yet"
          description={
            unchecked
              ? "A computer is not checked yet. Open it in Computers and refresh it."
              : "Pair a computer that has Claude Code, Codex, or Antigravity."
          }
        >
          <Button variant="outline" onClick={onOpenComputers}>
            Open Computers
          </Button>
        </InlineEmpty>
      )}
    </Box>
  );
}

function signInText({ login }: DetectedAgent): string {
  if (login === "signed_in") return "Signed in";
  return login === "signed_out" ? "Not signed in" : "Sign-in not known";
}

/** `5 effort levels · Fast` */
const optionsText = ({ efforts, fast }: AgentOptions) =>
  [efforts.length ? `${efforts.length} effort levels` : "No effort", fast ? "Fast" : null].filter(Boolean).join(" · ");

/** The Models that Duck Bot can ask for. No Coding Agent tells Duck Bot its own list. */
function agentModels(agent: CodingAgent, slots: ModelSlots | undefined): ListSectionItem[] {
  if (agent === "claude-code")
    return ClaudeOptions.shape.model.options.map((model) => ({
      id: model,
      title: modelLabel(model).replace(/^./, (c) => c.toUpperCase()),
      description: optionsText(claudeCapabilities(model)),
    }));
  if (agent === "opencode")
    return [
      {
        id: "anthropic/claude-sonnet-4-6",
        title: "Claude Sonnet 4.6",
        description: "Direct chat with your Anthropic key.",
      },
    ];
  const standard = {
    id: "default",
    title: "CLI default",
    description: `${CODING_AGENT_LABELS[agent]} selects the model.`,
  };
  const own = agent === "codex" ? slots?.codex?.model : undefined;
  return own ? [standard, { id: own, title: own, description: optionsText(codexCapabilities(own)) }] : [standard];
}

/** One Coding Agent on one computer (Figma 10.01 G47 and 10.08 M51). */
export function CodingAgentPage({
  agent,
  computer: id,
  onBack,
  onOpenComputers,
}: {
  agent: string;
  computer: string | undefined;
  onBack: () => void;
  onOpenComputers: () => void;
}) {
  const { kind } = usePlatform();
  const desktop = kind === "desktop";
  const narrow = useIsMobile();
  const computers = useComputers();
  const slots = useModelSlots();
  const detect = useDetectDesktopAgents();
  const action = useComputerAction();
  const timeZone = useTimezone();
  const { waiting, retry } = useRetry(() => computers.refetch());
  const entry =
    computers.data && agentsOnComputers(computers.data).find((a) => a.agent === agent && a.computer.id === id);
  const checking = waiting || detect.isPending || action.isPending;
  const refresh = () => {
    if (!entry || checking) return;
    detect.reset();
    action.reset();
    const { computer } = entry;
    // A check never wakes a Computer: that can cost money. The server looks at its state again.
    if (computer.state !== null) retry();
    else if (computer.kind === "desktop") detect.mutate(computer.id);
    else action.mutate({ action: "detect", account: computer.account, wake: false });
  };
  useHeaderAction(
    entry
      ? {
          label: "Refresh",
          ...(!desktop ? { media: refreshIcon, variant: "icon" as const } : {}),
          loading: checking,
          loadingLabel: "Checking…",
          onAction: refresh,
        }
      : null,
  );
  if (!computers.data) return <NotReady queries={[computers]} rows={4} />;
  // The same text for a wrong address, a removed computer, and a computer of a different User.
  if (!entry)
    return (
      <InlineEmpty title="Coding agent not found" description="This address does not open a coding agent of yours.">
        <Button variant="outline" onClick={onBack}>
          Back to Models
        </Button>
      </InlineEmpty>
    );
  const { computer, found } = entry;
  const label = CODING_AGENT_LABELS[entry.agent];
  const error = detect.error ?? action.error;
  const information = [
    { id: "use", title: "Used for", value: "Chat only" },
    { id: "approvals", title: "Approvals", value: "Each Bot’s Policy" },
    ...(found.version ? [{ id: "version", title: "Version", value: found.version }] : []),
    {
      id: "checked",
      title: "Last check",
      value: computer.checkedAt ? checkedTime(computer.checkedAt, Date.now(), timeZone) : "Not checked yet",
    },
  ];
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        layout={!desktop && narrow ? "stacked" : "row"}
        media={<LogoTile app={AGENT_LOGOS[entry.agent]} name={label} size={!desktop && !narrow ? 60 : 56} />}
        action={
          !desktop ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={kind === "mobile" ? "self-center" : undefined}
                render={
                  <Button
                    variant={narrow ? "outline" : "ghost"}
                    size={narrow ? "icon-lg" : "icon"}
                    aria-label={label + " options"}
                  >
                    <Icon as={Ellipsis} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onOpenComputers}>Open Computers</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
        title={label}
        description={`Coding agent from ${MAKER[entry.agent]}`}
      />
      <OldState />
      <Box className="flex flex-col gap-1.5">
        <ListSection
          legend="Computer"
          items={[
            {
              id: computer.id,
              ...(computer.color ? { media: <ComputerDot color={computer.color} /> } : {}),
              title: computer.name,
              description: [computer.state, computer.disabledAgents?.includes(entry.agent) ? "Off" : signInText(found)]
                .filter(Boolean)
                .join(" · "),
              chevron: true,
              onSelect: onOpenComputers,
            },
          ]}
        />
        {entry.agent === "opencode" ? (
          <Text className="text-sm text-muted-foreground">
            {found.version === "2.7.0"
              ? "Use your Anthropic key in Vault. OpenCode has no sandbox. Commands can read the key."
              : "Install OpenCode 2.7.0 and select Refresh."}
          </Text>
        ) : found.login === "signed_out" ? (
          <Text className="text-sm text-muted-foreground">
            {`Sign in to ${label} on this computer. Then select Refresh.`}
          </Text>
        ) : null}
        {error ? <Text className="text-sm text-destructive">{errorMessage(error)}</Text> : null}
      </Box>
      <Box className="flex flex-col gap-1.5">
        <ListSection legend="Models" items={agentModels(entry.agent, slots.data)} />
        {desktop && entry.agent === "codex" ? (
          <Text className="text-sm text-muted-foreground">You can enter a different model in Main model.</Text>
        ) : null}
      </Box>
      {!desktop ? (
        <Box className="flex flex-col">
          <SectionHeader title="Information" />
          {information.map((item, index) => (
            <Box
              key={item.id}
              className={`flex min-h-11 flex-row items-center gap-4 py-2 ${index ? "border-t border-border" : ""}`}
            >
              <Text className="w-32 text-sm text-muted-foreground">{item.title}</Text>
              <Text className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{item.value}</Text>
            </Box>
          ))}
        </Box>
      ) : (
        <ListSection legend="Information" items={information} />
      )}
    </Box>
  );
}
