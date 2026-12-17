import {
  queryKeys,
  useApps,
  useBotSettings,
  useComputers,
  useMcpServers,
  useModelSlots,
  useSetBotBrain,
  useSkills,
  useUpdateBotSettings,
  useUpdatePolicy,
  useVendors,
} from "@duckbot/data";
import type {
  ActionClass,
  Bot,
  BotSettings,
  BrainOverrides,
  ComputersView,
  ModelSlot,
  PolicyLevel,
  SlotAssignment,
} from "@duckbot/domain";
import {
  Box,
  Button,
  ChoiceSection,
  Field,
  FieldLabel,
  Icon,
  Input,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  type ListSectionItem,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  BookOpen,
  BrainCircuit,
  Calendar,
  CircleMinus,
  Clock,
  CreditCard,
  Download,
  Eye,
  Folder,
  History,
  Laptop,
  Link2,
  Monitor,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  User,
} from "lucide-react";
import type { ReactNode } from "react";
import { appLogo, modelLabel } from "../settings/catalog";
import { interactiveBrain } from "@duckbot/domain";
import { CodexControls, ClaudeControls, DEFAULT_VALUE, EffortSelect, ModelPicker } from "../settings/model-picker";
import { Drill, ErrorState, Legend, LoadingRows, Logo, errorMessage, isConflict } from "../settings/parts";
import {
  ACTION_CLASS_LABELS,
  LEVEL_LABELS,
  PRESET_OPTIONS,
  policyRows,
  presetValue,
  type OfferedPreset,
} from "./policy-model";

/** Bot Panel lists: one card per row (J1–J9), with an optional legend. */
function Cards({ legend, items, action }: { legend?: string; items: ListSectionItem[]; action?: ReactNode }) {
  return (
    <Box className="flex flex-col gap-2">
      {legend || action ? <Legend action={action}>{legend}</Legend> : null}
      {items.map((item) => (
        <ListSection key={item.id} items={[item]} />
      ))}
    </Box>
  );
}

function Lead({ children }: { children: ReactNode }) {
  return <Text className="text-sm text-muted-foreground">{children}</Text>;
}

/** Harmless toggles update the cache first and roll back on error. */
function useOptimisticSettings(bot: string) {
  const qc = useQueryClient();
  const update = useUpdateBotSettings(bot);
  return {
    update: (patch: Partial<BotSettings>, body: Parameters<typeof update.mutate>[0]) => {
      const key = queryKeys.botSettings(bot);
      const previous = qc.getQueryData<BotSettings>(key);
      if (previous) qc.setQueryData<BotSettings>(key, { ...previous, ...patch });
      update.mutate(body, { onError: () => qc.setQueryData(key, previous) });
    },
    error: update.error,
  };
}

function useSettings(bot: string) {
  const settings = useBotSettings(bot);
  return settings;
}

// --------------------------------------------------------------------- Profile (J1)

export function ProfileTab({
  bot,
  onDrill,
  onOpenRoutines,
}: {
  bot: Bot;
  onDrill: (view: "brain" | "apps" | "skills" | "computer") => void;
  onOpenRoutines: () => void;
}) {
  const settings = useSettings(bot.slug);
  const skills = useSkills();
  const apps = useApps();
  const overrides = settings.data ? Object.keys(settings.data.brain).length : 0;
  const disabledApps = new Set(settings.data?.disabledApps ?? []);
  const disabledSkills = new Set(settings.data?.disabledSkills ?? []);
  const onApps = (apps.data?.connections ?? []).filter((c) => !disabledApps.has(c.toolkit));
  const onSkills = (skills.data ?? []).filter((s) => !disabledSkills.has(s.slug)).length;
  return (
    <Box className="flex flex-col gap-5">
      {/* Name and instructions are read-only until the API can change them. */}
      <Field>
        <FieldLabel htmlFor="bot-name">Name</FieldLabel>
        <Input id="bot-name" value={bot.name} readOnly aria-readonly />
      </Field>
      <Field>
        <FieldLabel htmlFor="bot-instructions">Instructions</FieldLabel>
        <Textarea
          id="bot-instructions"
          value={bot.description}
          readOnly
          aria-readonly
          placeholder="No instructions yet"
          className="min-h-16 resize-none"
        />
      </Field>
      <Cards
        legend="Works with"
        items={[
          {
            id: "brain",
            media: <Icon as={BrainCircuit} className="size-4" />,
            title: "Brain",
            actions: (
              <Drill>
                {overrides > 0 ? `${overrides} own ${overrides === 1 ? "model" : "models"}` : "Default models"}
              </Drill>
            ),
            onSelect: () => onDrill("brain"),
          },
          {
            id: "apps",
            media: <Icon as={Link2} className="size-4" />,
            title: "Apps",
            actions: (
              <Drill>
                {onApps.length > 0 ? (
                  <Text as="span" className="flex items-center gap-1">
                    {onApps.slice(0, 3).map((c) => (
                      <Logo key={c.toolkit} app={appLogo(c.toolkit)} name={c.name} />
                    ))}
                  </Text>
                ) : (
                  "None yet"
                )}
              </Drill>
            ),
            onSelect: () => onDrill("apps"),
          },
          {
            id: "skills",
            media: <Icon as={BookOpen} className="size-4" />,
            title: "Skills",
            actions: <Drill>{`${onSkills} ${onSkills === 1 ? "skill" : "skills"}`}</Drill>,
            onSelect: () => onDrill("skills"),
          },
          {
            id: "computer",
            media: <Icon as={Laptop} className="size-4" />,
            title: "Computer",
            actions: <Drill>Cloud</Drill>,
            onSelect: () => onDrill("computer"),
          },
          {
            id: "routines",
            media: <Icon as={Calendar} className="size-4" />,
            title: "Routines",
            actions: <Drill>See schedule</Drill>,
            onSelect: onOpenRoutines,
          },
        ]}
      />
    </Box>
  );
}

// ---------------------------------------------------------------------- Policy (J2, J3)

const CLASS_ICONS: Record<ActionClass, ReactNode> = {
  read: <Icon as={Eye} className="size-4" />,
  write: <Icon as={Pencil} className="size-4" />,
  send: <Icon as={Send} className="size-4" />,
  execute: <Icon as={Terminal} className="size-4" />,
  spend: <Icon as={CreditCard} className="size-4" />,
  destructive: <Icon as={Trash2} className="size-4" />,
};

const PRESET_ICONS: Record<OfferedPreset, ReactNode> = {
  "ask-for-changes": <Icon as={ShieldCheck} />,
  "act-freely": <Icon as={Sparkles} />,
  "ask-everything": <Icon as={Eye} />,
};

export function heartbeatLine(s: BotSettings): string {
  if (!s.heartbeat.enabled) return "Off";
  return `Every 4 hours · quiet ${s.heartbeat.quietHours.start}–${s.heartbeat.quietHours.end}`;
}

export function PolicyTab({
  bot,
  advanced,
  onModeChange,
  onRuns,
}: {
  bot: string;
  /** From `&mode=`; `null` = use the saved Mode. */
  advanced: boolean | null;
  onModeChange: (advanced: boolean) => void;
  onRuns: () => void;
}) {
  const settings = useSettings(bot);
  const policy = useUpdatePolicy(bot);
  const optimistic = useOptimisticSettings(bot);
  const qc = useQueryClient();
  if (settings.isPending) return <LoadingRows rows={4} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const s = settings.data;
  const isAdvanced = advanced ?? s.mode === "advanced";

  const setLevel = (actionClass: ActionClass, level: PolicyLevel) =>
    policy.mutate(
      { levels: { [actionClass]: level } },
      // A refused change (409) leaves the server state: refetch it so the control snaps back.
      { onError: () => void qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) }) },
    );

  return (
    <Box className="flex flex-col gap-5">
      <Box className="flex flex-col gap-2">
        <Box className="flex flex-row items-center justify-between gap-2">
          <Text as="h3" className="text-sm font-medium">
            Before it acts
          </Text>
          <ToggleGroup
            type="single"
            size="sm"
            value={isAdvanced ? "advanced" : "simple"}
            onValueChange={(v: string) => {
              if (!v) return;
              const next = v === "advanced";
              onModeChange(next);
              optimistic.update({ mode: next ? "advanced" : "simple" }, { mode: next ? "advanced" : "simple" });
            }}
            aria-label="Policy mode"
          >
            <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
            <ToggleGroupItem value="advanced">Advanced</ToggleGroupItem>
          </ToggleGroup>
        </Box>
        {isAdvanced ? (
          policyRows(s.policy).map((row) => (
            <ListSection
              key={row.actionClass}
              items={[
                {
                  id: row.actionClass,
                  media: CLASS_ICONS[row.actionClass],
                  title: ACTION_CLASS_LABELS[row.actionClass],
                  description:
                    row.actionClass === "spend"
                      ? "Ask requires your Approval. Deny blocks spending without a prompt."
                      : undefined,
                  actions: (
                    <Select
                      value={row.level}
                      onValueChange={(v: string) => setLevel(row.actionClass, v as PolicyLevel)}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={`${ACTION_CLASS_LABELS[row.actionClass]} level`}
                        className="rounded-control"
                      >
                        <SelectValue>{LEVEL_LABELS[row.level]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        {row.options.map((o) => (
                          <SelectItem key={o} value={o}>
                            {LEVEL_LABELS[o]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
              ]}
            />
          ))
        ) : (
          <ChoiceSection
            legend="Preset"
            className="[&>legend]:sr-only"
            value={presetValue(s.policy)}
            onValueChange={(preset: string) => policy.mutate({ preset: preset as OfferedPreset })}
            options={PRESET_OPTIONS.map((o) => ({ ...o, icon: PRESET_ICONS[o.value] }))}
          />
        )}
        {s.policy.preset === "read-only" && !isAdvanced ? <Lead>It only reads until you pick one.</Lead> : null}
        {s.policy.preset === "act-freely" && !isAdvanced ? (
          <ListSection
            items={[
              {
                id: "auto-review",
                title: "Double-check risky steps",
                description: "The Background model checks a step before it runs.",
                actions: (
                  <Switch
                    aria-label="Double-check risky steps"
                    checked={s.policy.autoReview}
                    onCheckedChange={(on: boolean) => policy.mutate({ autoReview: on })}
                  />
                ),
              },
            ]}
          />
        ) : null}
        {policy.error ? (
          <Text className="text-sm text-destructive">
            {isConflict(policy.error)
              ? "Choose Ask or Deny for Spend and Destructive. Allow is unavailable."
              : errorMessage(policy.error)}
          </Text>
        ) : null}
      </Box>
      <Cards
        legend="On its own"
        items={[
          isAdvanced
            ? {
                id: "heartbeat",
                media: <Icon as={Clock} className="size-4" />,
                title: "Heartbeat",
                description: s.heartbeat.enabled ? "Every 4 hours" : "Off",
                actions: (
                  <Switch
                    aria-label="Heartbeat"
                    checked={s.heartbeat.enabled}
                    onCheckedChange={(on: boolean) =>
                      optimistic.update(
                        { heartbeat: { ...s.heartbeat, enabled: on } },
                        { heartbeat: { ...s.heartbeat, enabled: on } },
                      )
                    }
                  />
                ),
              }
            : {
                id: "heartbeat",
                media: <Icon as={Clock} className="size-4" />,
                title: "Heartbeat",
                description: heartbeatLine(s),
                actions: <Drill />,
                onSelect: onRuns,
              },
          {
            id: "pause",
            media: <Icon as={CircleMinus} className="size-4" />,
            title: "Pause this Bot",
            description: "Stops Routines and Heartbeats",
            // No per-Bot pause API yet (only the global kill switch).
            actions: <Switch aria-label="Pause this Bot" checked={false} disabled />,
          },
        ]}
      />
    </Box>
  );
}

// ------------------------------------------------------------------------- Runs (J9)

const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
const RUN_OPTIONS = [10, 25, 50, 100, 200];
const MINUTE_OPTIONS = [15, 30, 60, 120, 240];

function SmallSelect({
  label,
  value,
  options,
  onChange,
  render = (v: string) => v,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  render?: (v: string) => string;
}) {
  const all = options.includes(value) ? options : [value, ...options];
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className="rounded-control">
        <SelectValue>{render(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="max-h-64">
        {all.map((o) => (
          <SelectItem key={o} value={o}>
            {render(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function RunsView({ bot, timezone }: { bot: Bot; timezone: string }) {
  const settings = useSettings(bot.slug);
  const update = useUpdateBotSettings(bot.slug);
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending) return <LoadingRows rows={4} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const s = settings.data;
  const quiet = s.heartbeat.quietHours;
  return (
    <Box className="flex flex-col gap-5">
      <Lead>When {bot.name} works on its own.</Lead>
      <Box className="flex flex-col gap-2">
        <Legend>Heartbeat</Legend>
        <ListSection
          items={[
            {
              id: "heartbeat",
              media: <Icon as={Moon} className="size-4" />,
              title: "Heartbeat",
              description: "Every 4 hours it looks over your calendar, email, Tasks and Desk.",
              actions: (
                <Switch
                  aria-label="Heartbeat"
                  checked={s.heartbeat.enabled}
                  onCheckedChange={(on: boolean) =>
                    optimistic.update(
                      { heartbeat: { ...s.heartbeat, enabled: on } },
                      { heartbeat: { ...s.heartbeat, enabled: on } },
                    )
                  }
                />
              ),
            },
          ]}
        />
        <ListSection
          items={[
            {
              id: "quiet",
              stackActionsOnMobile: true,
              title: "Quiet hours",
              actions: (
                <Box className="flex flex-row flex-wrap items-center gap-2">
                  <SmallSelect
                    label="Quiet hours start"
                    value={quiet.start}
                    options={HOURS}
                    onChange={(start) =>
                      update.mutate({ heartbeat: { ...s.heartbeat, quietHours: { ...quiet, start } } })
                    }
                  />
                  <SmallSelect
                    label="Quiet hours end"
                    value={quiet.end}
                    options={HOURS}
                    onChange={(end) => update.mutate({ heartbeat: { ...s.heartbeat, quietHours: { ...quiet, end } } })}
                  />
                </Box>
              ),
            },
          ]}
        />
        <Lead>{timezone} · uses Background model</Lead>
      </Box>
      <Box className="flex flex-col gap-2">
        <Legend>Limits</Legend>
        <ListSection
          items={[
            {
              id: "runs",
              stackActionsOnMobile: true,
              title: "Runs per day",
              description: "Routines, Triggers and Heartbeats",
              actions: (
                <SmallSelect
                  label="Runs per day"
                  value={String(s.runLimit.runsPerDay)}
                  options={RUN_OPTIONS.map(String)}
                  onChange={(v) => update.mutate({ runLimit: { ...s.runLimit, runsPerDay: Number(v) } })}
                />
              ),
            },
          ]}
        />
        <ListSection
          items={[
            {
              id: "minutes",
              stackActionsOnMobile: true,
              title: "Coding agent time limit",
              description: "Stops a Run that runs too long",
              actions: (
                <SmallSelect
                  label="Coding agent time limit"
                  value={String(s.runLimit.codingAgentMinutes)}
                  options={MINUTE_OPTIONS.map(String)}
                  render={(v) => `${v} min`}
                  onChange={(v) => update.mutate({ runLimit: { ...s.runLimit, codingAgentMinutes: Number(v) } })}
                />
              ),
            },
          ]}
        />
        <Lead>Resets at midnight, your time. Usage shows what each Bot used.</Lead>
        {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
      </Box>
    </Box>
  );
}

// ------------------------------------------------------------------------- Brain (J5)

const BRAIN_ROWS: { slot: ModelSlot; title: string; icon: ReactNode }[] = [
  { slot: "main", title: "Main model", icon: <Icon as={BrainCircuit} className="size-4" /> },
  { slot: "background", title: "Background model", icon: <Icon as={Clock} className="size-4" /> },
  { slot: "backup", title: "Backup model", icon: <Icon as={RotateCcw} className="size-4" /> },
];

function agentHint(settings: BotSettings, computers?: ComputersView) {
  const { agent } = settings.brain;
  if (settings.policy.levels.execute === "deny") return "Allow code execution in Policy to use this agent.";
  if (settings.execution === "cloud") return "Choose a Desktop or Instabox in Computer.";
  if (!computers) return "Check availability in Settings → Computers.";
  if (settings.execution === "computer") {
    if (agent === "agy") return "Antigravity needs a Desktop.";
    const box = settings.sandboxAccount
      ? (computers.sandboxes ?? [computers.computer]).find((v) => (v.account ?? "PRIMARY") === settings.sandboxAccount)
      : computers.computer;
    if (!box?.hasKey || !["running", "paused"].includes(box.status)) return "Connect Instabox in Settings → Computers.";
    return box.agents.some((a) => a.agent === agent && a.installed && (agent !== "codex" || a.login === "signed_in"))
      ? "Instabox uses its own credentials."
      : "Check installed agents in Settings → Computers → Instabox.";
  }
  const desktop = computers.desktops.find(
    (d) => d.presence === "online" && (!settings.desktopId || settings.desktopId === d.id),
  );
  if (!desktop) return "Bring your paired Desktop online.";
  if (settings.workingFolder && !desktop.folders.some((f) => f.path === settings.workingFolder))
    return "Choose an allowed working folder in Computer.";
  const detected = desktop.agents.find((a) => a.agent === agent);
  if (agent === "claude-code" && detected?.installed) {
    if (settings.brain.claude?.desktopAuth !== "local_login")
      return "Uses your Anthropic API key from Models or Vault.";
    return detected.login === "signed_in" && detected.authMethods.includes("local_login")
      ? "Uses your Claude Code login on this Desktop."
      : "Run claude auth login on this Computer, then check again.";
  }
  if (!detected?.installed || detected.login !== "signed_in" || !detected.authMethods.includes("local_login"))
    return "Install the agent and sign in on your Desktop.";
  return settings.workingFolder
    ? "Uses your Desktop sign-in and selected project."
    : "Uses your Desktop sign-in and a private Bot folder.";
}

export function BrainView({ bot, onComputer }: { bot: Bot; onComputer?: () => void }) {
  const computers = useComputers();
  const settings = useSettings(bot.slug);
  const vendors = useVendors();
  const slots = useModelSlots();
  const setBrain = useSetBotBrain(bot.slug);
  if (settings.isPending || vendors.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  if (vendors.isError) return <ErrorState error={vendors.error} onRetry={() => void vendors.refetch()} />;
  const brain = settings.data.brain;
  const active = slots.data ? interactiveBrain(slots.data, brain) : brain;
  const change = (slot: ModelSlot, value: SlotAssignment | undefined) => {
    const next: BrainOverrides = { ...brain };
    if (slot === "main") {
      delete next.agent;
      delete next.claude;
    }
    if (value) next[slot] = value;
    else delete next[slot];
    setBrain.mutate(next);
  };
  return (
    <Box className="flex flex-col gap-5">
      <Lead>{active.agent ? "Agent mode · Direct chat" : "Model mode · Duck Bot tools"}</Lead>
      {active.agent ? (
        <Box className="flex flex-col items-start gap-2">
          <Text className="text-sm">
            {agentHint({ ...settings.data, brain: { ...brain, ...active } }, computers.data)}
          </Text>
          <Text className="text-sm text-muted-foreground">
            The agent receives recent chat text. If unavailable before it starts, Duck Bot tries Backup, then
            Background.
          </Text>
          {onComputer ? (
            <Button size="sm" variant="outline" onClick={onComputer}>
              Open Computer
            </Button>
          ) : null}
        </Box>
      ) : null}
      <Box className="flex flex-col gap-2">
        <Legend>Models</Legend>
        {BRAIN_ROWS.map((row) => {
          const selected = row.slot === "main" ? active.agent : undefined;
          const own = brain[row.slot];
          const global =
            slots.data?.[row.slot] ?? (row.slot === "background" ? (brain.main ?? slots.data?.main) : null);
          return (
            <ListSection
              key={row.slot}
              items={[
                {
                  id: row.slot,
                  stackActionsOnMobile: true,
                  media: row.icon,
                  title: row.title,
                  description: selected
                    ? brain.agent
                      ? "Coding Agent"
                      : "Global Coding Agent"
                    : own
                      ? undefined
                      : global
                        ? modelLabel(global.model.model)
                        : "Default",
                  actions: (
                    <Box className="flex flex-row flex-wrap items-center gap-2">
                      <ModelPicker
                        label={row.title}
                        value={own?.model ?? null}
                        agent={selected}
                        onAgent={
                          row.slot === "main"
                            ? (agent) =>
                                setBrain.mutate({
                                  ...brain,
                                  agent,
                                  claude: agent === "claude-code" ? { model: "sonnet", effort: "medium" } : undefined,
                                })
                            : undefined
                        }
                        vendors={vendors.data}
                        disabled={setBrain.isPending}
                        emptyOption={{ value: DEFAULT_VALUE, label: global ? "Default" : "Default (none)" }}
                        onChange={(model) =>
                          change(
                            row.slot,
                            model ? { model, effort: own?.effort ?? global?.effort ?? "medium" } : undefined,
                          )
                        }
                      />
                      {own && !selected ? (
                        <EffortSelect
                          label={`${row.title} effort`}
                          value={own.effort}
                          disabled={setBrain.isPending}
                          onChange={(effort) => change(row.slot, { ...own, effort })}
                        />
                      ) : null}
                    </Box>
                  ),
                },
              ]}
            />
          );
        })}
        {active.agent === "codex" ? (
          <CodexControls
            value={active.codex}
            disabled={setBrain.isPending}
            onChange={(codex) => setBrain.mutate({ ...brain, agent: "codex", codex })}
          />
        ) : null}
        {active.agent === "claude-code" ? (
          <ClaudeControls
            value={active.claude}
            disabled={setBrain.isPending}
            onChange={(claude) => setBrain.mutate({ ...brain, agent: "claude-code", claude })}
          />
        ) : null}
        {setBrain.error ? <Text className="text-sm text-destructive">{errorMessage(setBrain.error)}</Text> : null}
      </Box>
    </Box>
  );
}

// --------------------------------------------------------------------- Apps (J6)

export function BotAppsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useSettings(bot.slug);
  const apps = useApps();
  const mcp = useMcpServers();
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending || apps.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  if (apps.isError) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;
  const s = settings.data;
  const toggle = (key: "disabledApps" | "disabledMcpServers", id: string, on: boolean) => {
    const next = on ? s[key].filter((x) => x !== id) : [...new Set([...s[key], id])];
    optimistic.update({ [key]: next }, { [key]: next });
  };
  const items: ListSectionItem[] = [
    ...apps.data.connections.map((c) => ({
      id: c.toolkit,
      media: <Logo app={appLogo(c.toolkit)} name={c.name} />,
      title: c.name,
      description:
        c.status === "connected" ? (
          (c.accountLabel ?? "Connected")
        ) : (
          <Text as="span" className="text-destructive">
            Sign-in expired
          </Text>
        ),
      actions:
        c.status === "connected" ? (
          <Switch
            aria-label={c.name}
            checked={!s.disabledApps.includes(c.toolkit)}
            onCheckedChange={(on: boolean) => toggle("disabledApps", c.toolkit, on)}
          />
        ) : (
          <Button variant="outline" size="sm" onClick={onMore}>
            Reconnect
          </Button>
        ),
    })),
    ...(mcp.data ?? []).map((m) => ({
      id: `mcp-${m.id}`,
      media: <Icon as={Monitor} className="size-4" />,
      title: m.name,
      description: "Custom MCP",
      actions: (
        <Switch
          aria-label={m.name}
          checked={!s.disabledMcpServers.includes(m.id)}
          onCheckedChange={(on: boolean) => toggle("disabledMcpServers", m.id, on)}
        />
      ),
    })),
    {
      id: "more",
      media: <Icon as={Plus} className="size-4" />,
      title: "More apps",
      description: "Connect in Settings",
      actions: <Drill />,
      onSelect: onMore,
    },
  ];
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the apps {bot.name} can use.</Lead>
      <Cards items={items} />
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
    </Box>
  );
}

// ------------------------------------------------------------------- Skills (J7)

export function BotSkillsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useSettings(bot.slug);
  const skills = useSkills();
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending || skills.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  if (skills.isError) return <ErrorState error={skills.error} onRetry={() => void skills.refetch()} />;
  const s = settings.data;
  const items: ListSectionItem[] = [
    ...skills.data.map((k) => ({
      id: k.slug,
      media: <Icon as={BookOpen} className="size-4" />,
      title: k.name,
      description: k.description || undefined,
      actions: (
        <Switch
          aria-label={k.name}
          checked={!s.disabledSkills.includes(k.slug)}
          onCheckedChange={(on: boolean) => {
            const next = on
              ? s.disabledSkills.filter((x) => x !== k.slug)
              : [...new Set([...s.disabledSkills, k.slug])];
            optimistic.update({ disabledSkills: next }, { disabledSkills: next });
          }}
        />
      ),
    })),
    {
      id: "more",
      media: <Icon as={Plus} className="size-4" />,
      title: "More skills",
      description: "Add in Settings",
      actions: <Drill />,
      onSelect: onMore,
    },
  ];
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the Skills {bot.name} can use.</Lead>
      <Cards items={items} />
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
    </Box>
  );
}

// ----------------------------------------------------------------- Computer (J8, M3)

export function BotComputerView({ bot }: { bot: Bot }) {
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Where {bot.name} runs commands and Skills.</Lead>
      <ChoiceSection
        legend="Runs on"
        value="cloud"
        options={[
          { value: "cloud", title: "Cloud", description: "Model and Apps only", icon: <Icon as={Monitor} /> },
          {
            value: "desktop",
            title: "Desktop",
            description: "Pair a Desktop first",
            icon: <Icon as={Laptop} />,
            disabled: true,
          },
        ]}
      />
      <Cards
        legend="Files"
        items={[
          {
            id: "folder",
            media: <Icon as={Folder} className="size-4" />,
            title: "Working folder",
            description: "Only folders allowed in the Desktop app. Change them there.",
            actions: (
              <Text as="span" className="text-muted-foreground">
                None
              </Text>
            ),
          },
        ]}
      />
    </Box>
  );
}

// ------------------------------------------------------------------- Memory (J4)

export function MemoryTab({
  onOpen,
}: {
  onOpen: (view: "profile" | "long-term" | "changes" | "activity" | "export") => void;
}) {
  return (
    <Box className="flex flex-col gap-5">
      <Cards
        legend="What it knows"
        items={[
          {
            id: "profile",
            media: <Icon as={User} className="size-4" />,
            title: "About you",
            description: "Facts it always knows",
            actions: <Drill />,
            onSelect: () => onOpen("profile"),
          },
          {
            id: "long-term",
            media: <Icon as={Bookmark} className="size-4" />,
            title: "Long-term memory",
            description: "Things it learned",
            actions: <Drill />,
            onSelect: () => onOpen("long-term"),
          },
          {
            id: "changes",
            media: <Icon as={RotateCcw} className="size-4" />,
            title: "Changes",
            description: "See and undo each change",
            actions: <Drill />,
            onSelect: () => onOpen("changes"),
          },
          {
            id: "activity",
            media: <Icon as={History} className="size-4" />,
            title: "Activity log",
            description: "What it did each day",
            actions: <Drill />,
            onSelect: () => onOpen("activity"),
          },
        ]}
      />
      <Button variant="ghost" className="self-start" onClick={() => onOpen("export")}>
        <Icon as={Download} />
        Export
      </Button>
    </Box>
  );
}
