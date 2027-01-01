import { KeyDialog } from "../key-guide";
import {
  queryKeys,
  useModelCatalog,
  useModelSlots,
  useRemoveVendor,
  useSaveSecret,
  useUpdateVendor,
  useVendors,
} from "@duckbot/data";
import {
  ADVANCED_SLOT_LABELS,
  AdvancedSlot,
  canonicalModelId,
  catalogModelIds,
  entryProvider,
  isVisibleModelType,
  MODEL_SLOT_LABELS,
  ModelSlot,
  modelType,
  providerModelId,
  providerOf,
  supportedEfforts,
  VISIBLE_MODEL_TYPES,
  MODEL_KEY_BINDINGS,
  MODEL_KEY_NAMES,
  type ModelVendor,
  type VendorEntry,
  type VisibleModelType,
} from "@duckbot/domain";
import {
  Box,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DetailHeader,
  LogoTile,
  PLATFORM,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  ListRow,
  ListSection,
  SectionHeader,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Text,
  InlineEmpty,
  useIsMobile,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Image,
  KeyRound,
  ListChecks,
  MessageSquare,
  Mic,
  RefreshCw,
  Server,
  TriangleAlert,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  VENDOR_LOGOS,
  SUGGESTED_MODELS,
  lastingModels,
  modelLabel,
  modelNote,
  modelStopText,
  providerProblem,
  visibleModels,
} from "../catalog";
import { listNames } from "../../list-names";
import { AddModelDialog, ConnectDialog } from "../custom-provider";
import { useHeaderAction } from "../header";
import { ConfirmDialog, NotReady, SearchField, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";

const GROUPS: Record<VisibleModelType, { label: string; icon: LucideIcon }> = {
  chat: { label: "Chat", icon: MessageSquare },
  image: { label: "Image", icon: Image },
  speech: { label: "Speech", icon: Volume2 },
  transcription: { label: "Transcription", icon: Mic },
  decision: { label: "Decision", icon: ListChecks },
};

const LISTS = [
  { value: "all", label: "All" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
] as const;
type List = (typeof LISTS)[number]["value"];

/** One type of Model in a card that folds. */
function ModelGroup({
  type,
  count,
  open,
  onOpenChange,
  children,
}: {
  type: VisibleModelType;
  count: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { label, icon } = GROUPS[type];
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
    >
      <CollapsibleTrigger className="focus-line flex min-h-12 w-full flex-row items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-muted/50 focus-visible:ring-inset">
        <Icon as={icon} className="size-4 shrink-0" />
        <Text as="span" className="min-w-0 flex-1 text-sm font-medium">
          {label}
        </Text>
        <Text as="span" className="text-sm text-muted-foreground">
          {count}
        </Text>
        <Icon as={open ? ChevronUp : ChevronDown} className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open ? (
          <Box role="list" aria-label={label} className="pl-10 pr-3.5">
            {children}
          </Box>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Phone: the search below the page (Figma 10.08 M48). */
export function ProviderBar({ params, open }: Pick<SettingsPageProps, "params" | "open">) {
  return (
    <SearchField
      className="h-11 rounded-full bg-track"
      value={params["q"] ?? ""}
      onChange={(q) => open({ ...params, q }, { replace: true })}
      placeholder="Search models"
    />
  );
}

/** Save a Model BYOK Key straight to Vault (write-only). */
export function useSaveModelKey(vendor: ModelVendor) {
  const save = useSaveSecret();
  const qc = useQueryClient();
  const saveAsync = async (value: string) => {
    await save.mutateAsync({
      name: MODEL_KEY_NAMES[vendor],
      kind: "model-key",
      vendor,
      binding: MODEL_KEY_BINDINGS[vendor],
      value,
    });
    await qc.invalidateQueries({ queryKey: queryKeys.vendors });
  };
  return {
    saveAsync,
    pending: save.isPending,
    error: save.error ? errorMessage(save.error) : null,
    saved: save.isSuccess,
  };
}

export function ProviderPage({
  vendor,
  show,
  q,
  onView,
  addingModel,
  onAddModel,
  onRemoved,
}: {
  /** A vendor, or the ID of a custom provider. */
  vendor: string;
  /** `on` or `off`. All other values show each Model. */
  show?: string;
  q: string;
  onView: (view: { show?: string; q?: string }) => void;
  /** The dialog `Add a model` of a custom provider is open. */
  addingModel: boolean;
  onAddModel: (open: boolean) => void;
  onRemoved: () => void;
}) {
  const phone = useIsMobile();
  const vendors = useVendors();
  const slots = useModelSlots();
  const modelCatalog = useModelCatalog();
  const update = useUpdateVendor();
  const remove = useRemoveVendor();
  const qc = useQueryClient();
  const [fallback, setFallback] = useState(false);
  // The groups that the User opened or closed in one view. A new search or tab starts again.
  const [folds, setFolds] = useState<{ view: string; open: Partial<Record<VisibleModelType, boolean>> }>();
  const [replacing, setReplacing] = useState(false);
  const [changing, setChanging] = useState(false);
  const closeConnection = () => {
    setChanging(false);
    setReplacing(false);
  };
  const [confirmRemove, setConfirmRemove] = useState(false);
  const entry = vendors.data?.find((v) => entryProvider(v) === vendor);
  const key = useSaveModelKey((entry?.vendor ?? "openai") as ModelVendor);

  const web = (PLATFORM as string) === "web";
  const canRefresh = entry?.hasKey && (entry.provider != null || entry.vendor !== "openai-compatible");
  const refreshing = update.isPending && Boolean(update.variables?.refresh);
  const refresh = () =>
    update.mutate({ vendor, refresh: true }, { onSuccess: () => setFallback(false), onError: () => setFallback(true) });
  const problem = entry && providerProblem(entry);
  // A new key does not repair a provider that does not answer.
  const retry = problem?.code === "unavailable" && canRefresh;

  const media = useMemo(() => <Icon as={RefreshCw} />, []);
  useHeaderAction(
    web && canRefresh && !retry && slots.data
      ? {
          label: "Refresh models",
          media,
          variant: "icon",
          disabled: update.isPending,
          loading: refreshing,
          loadingLabel: "Refreshing…",
          onAction: refresh,
        }
      : null,
  );

  // Without the Model Slots, a Model in use would have a switch.
  if (!vendors.data || !slots.data) return <NotReady queries={[vendors, slots]} rows={4} />;
  if (!entry)
    return (
      <InlineEmpty title="Unknown provider" description="This provider ID is not available.">
        <Button variant="outline" onClick={onRemoved}>
          Back to Models
        </Button>
      </InlineEmpty>
    );

  const list: List = show === "on" || show === "off" ? show : "all";
  const setQ = (next: string) => onView({ show, q: next });
  /** `Main model`, or `Main model, Backup model`. Empty: no Model Slot uses it. */
  const usedAs = (id: string) =>
    [
      ...ModelSlot.options.map((slot) => ({ label: MODEL_SLOT_LABELS[slot], use: slots.data[slot] })),
      ...AdvancedSlot.options.map((slot) => ({ label: ADVANCED_SLOT_LABELS[slot], use: slots.data.advanced?.[slot] })),
    ]
      .filter(({ use }) => use && providerOf(use.model) === vendor && use.model.model === id)
      .map(({ label }) => label.replace("Model", "model"))
      .join(", ");
  const custom = entry.provider ? { ...entry, provider: entry.provider } : null;
  const query = q.trim().toLowerCase();
  const candidate = canonicalModelId(entry.vendor, q);
  const known = new Set(entry.models.map((m) => canonicalModelId(entry.vendor, m.id).toLowerCase()));
  const suggestions =
    fallback && !custom
      ? [
          ...new Set([
            ...lastingModels(entry.vendor, SUGGESTED_MODELS[entry.vendor] ?? [], modelCatalog),
            ...catalogModelIds(entry.vendor, modelCatalog),
          ]),
        ]
          .filter((id) => !known.has(id.toLowerCase()))
          .map((id) => ({ id, enabled: false }))
      : [];
  const suggested = new Set(suggestions.map((m) => m.id));
  const catalog = visibleModels({ vendor: entry.vendor, models: [...entry.models, ...suggestions] }, modelCatalog).map(
    (m) => {
      const use = usedAs(m.id);
      return { ...m, use, on: m.enabled || use !== "" };
    },
  );
  const found = catalog.filter(
    (m) =>
      !query ||
      canonicalModelId(entry.vendor, m.id).toLowerCase() === candidate.toLowerCase() ||
      `${m.id} ${modelLabel(m.id)}`.toLowerCase().includes(query),
  );
  const lists: Record<List, typeof found> = {
    all: found,
    on: found.filter((m) => m.on),
    off: found.filter((m) => !m.on),
  };
  const shown = lists[list];
  const groups = VISIBLE_MODEL_TYPES.map((type) => ({ type, models: shown.filter((m) => m.type === type) })).filter(
    (g) => g.models.length > 0,
  );
  const view = `${list}/${query}`;
  const opened = folds?.view === view ? folds.open : {};
  const countOf = (models: typeof found) => {
    if (list !== "all") return `${models.length} ${list}`;
    if (query) return `${models.length} ${models.length === 1 ? "model" : "models"}`;
    return `${models.filter((m) => m.on).length} of ${models.length} on`;
  };
  const addType = modelType({ vendor: entry.vendor, model: candidate }, modelCatalog);
  const valid =
    candidate.length <= 200 &&
    !/\s/.test(candidate) &&
    (entry.vendor !== "workers-ai" || /^@[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(candidate));
  const canAdd =
    !custom &&
    query.length > 1 &&
    valid &&
    isVisibleModelType(addType) &&
    !catalog.some((m) => canonicalModelId(entry.vendor, m.id).toLowerCase() === candidate.toLowerCase());

  // Harmless toggle: optimistic, rolled back on error.
  const setModels = (models: VendorEntry["models"]) => {
    const show = (next: VendorEntry["models"]) =>
      qc.setQueryData<VendorEntry[]>(queryKeys.vendors, (list) =>
        list?.map((v) => (entryProvider(v) === vendor ? { ...v, models: next } : v)),
      );
    show(models);
    // Not the callbacks of `mutate`: they do not run after the page closes.
    update.mutateAsync({ vendor, models }).catch(() => show(entry.models));
  };

  const types = new Set(catalog.map((model) => model.type));
  const capabilities = [
    types.has("chat") && "chat",
    types.has("image") && "image",
    (types.has("speech") || types.has("transcription")) && "voice",
    types.has("decision") && "decision",
  ].filter((label): label is string => Boolean(label));
  const names = listNames(capabilities);
  const summary = names ? names.charAt(0).toUpperCase() + names.slice(1) + " models" : "No models yet";

  return (
    <Box className={web ? "flex flex-col gap-6" : "flex flex-col gap-4"}>
      {web ? (
        <DetailHeader
          media={<LogoTile app={VENDOR_LOGOS[entry.vendor] ?? null} name={entry.label} />}
          title={entry.label}
          description={summary}
          action={
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={custom ? entry.label + " options" : entry.label + " key options"}
                  >
                    <Icon as={Ellipsis} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                  Remove provider
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
      ) : null}
      {problem ? (
        <ListSection
          items={[
            {
              id: "problem",
              media: <Icon as={TriangleAlert} className="size-4 text-destructive" />,
              title: problem.label,
              description: problem.help,
              actions: retry ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={update.isPending}
                  loading={refreshing}
                  loadingLabel="Loading…"
                  onClick={refresh}
                >
                  Try again
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
                  {entry.hasKey ? "Replace key" : "Add key"}
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      {custom ? (
        <ListSection
          legend="Connection"
          items={[
            {
              id: "address",
              media: <Icon as={Server} className="size-4" />,
              title: "Address",
              description: custom.baseUrl?.replace(/^https:\/\//, ""),
              actions: (
                <Box className="flex flex-row items-center gap-2">
                  <Button size="sm" variant="outline" aria-label="Change address" onClick={() => setChanging(true)}>
                    Change
                  </Button>
                  {web ? null : (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button variant="ghost" size="icon-sm" aria-label={`${entry.label} options`}>
                            <Icon as={Ellipsis} />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                          Remove provider
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </Box>
              ),
            },
            {
              id: "key",
              media: <Icon as={KeyRound} className="size-4" />,
              title: entry.keyHint ?? "No key yet",
              description: entry.hasKey ? "Bots never see it." : "Bots can't use these models.",
              actions:
                web && problem && !retry ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={entry.hasKey ? "Replace key" : "Add key"}
                    onClick={() => setReplacing(true)}
                  >
                    {entry.hasKey ? "Replace" : "Add"}
                  </Button>
                ),
            },
          ]}
        />
      ) : null}
      {web && !custom ? (
        <ListSection
          legend="Key"
          items={[
            {
              id: "key",
              media: <Icon as={KeyRound} className="size-4" />,
              title: key.saved ? "Saved in Vault" : entry.keyHint || (entry.hasKey ? "Saved in Vault" : "No key yet"),
              description: entry.hasKey ? "Bots never see it." : "Bots can't use these models.",
              actions:
                problem && !retry ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={entry.hasKey ? "Replace key" : "Add key"}
                    onClick={() => setReplacing(true)}
                  >
                    {entry.hasKey ? "Replace" : "Add"}
                  </Button>
                ),
            },
          ]}
        />
      ) : null}
      {canRefresh && (!web || fallback) ? (
        <Box className="flex flex-row items-center justify-between gap-2">
          <Text className="text-sm text-muted-foreground">
            {fallback
              ? suggestions.length
                ? "Live list unavailable. Suggested models still require provider access."
                : "Live list unavailable. There are no additional suggestions."
              : "New models start off. Access depends on your provider."}
          </Text>
          {/* `Try again` above does the same. */}
          {web || retry ? null : (
            <Button
              size="sm"
              variant="outline"
              disabled={update.isPending}
              loading={refreshing}
              loadingLabel="Refreshing…"
              onClick={refresh}
            >
              Refresh models
            </Button>
          )}
        </Box>
      ) : null}
      <Box className="flex flex-col gap-3">
        <SectionHeader title="Models" />
        <Box className="flex flex-row items-center gap-3">
          <Tabs
            value={list}
            onValueChange={(next: string) => onView({ show: next === "all" ? undefined : next, q })}
            className={phone ? "w-full" : "shrink-0"}
          >
            <TabsList
              aria-label="Models"
              className={web ? "w-full group-data-horizontal/tabs:h-9 md:w-[222px]" : phone ? "w-full" : undefined}
            >
              {LISTS.map(({ value, label }) => (
                <TabsTrigger key={value} value={value} className={phone ? "flex-1" : "px-3"}>
                  {`${label} ${lists[value].length}`}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {phone ? null : (
            <SearchField
              className={web ? "h-9 rounded-full bg-track" : undefined}
              value={q}
              onChange={setQ}
              placeholder="Search models"
            />
          )}
        </Box>
        {groups.map(({ type, models }, i) => (
          <ModelGroup
            key={type}
            type={type}
            count={countOf(models)}
            open={opened[type] ?? (i === 0 || view !== "all/")}
            onOpenChange={(open) => setFolds({ view, open: { ...opened, [type]: open } })}
          >
            {models.map((m) => {
              const levels = supportedEfforts({ vendor: entry.vendor, model: m.id }, modelCatalog).length;
              const stop = modelStopText({ vendor: entry.vendor, model: m.id }, modelCatalog)?.title;
              const effort = levels ? `${levels} effort ${levels === 1 ? "level" : "levels"}` : "";
              const raw = providerModelId({ vendor: entry.vendor, model: m.id });
              const longId = custom && raw !== modelLabel(m.id) ? raw : undefined;
              const note = suggested.has(m.id) ? m.id : (modelNote(m.id) ?? longId);
              return (
                <Box key={m.id} role="listitem" className="border-t border-divider">
                  <ListRow
                    className="px-0"
                    title={modelLabel(m.id)}
                    description={
                      [m.use, stop, note, effort || (custom && "No effort")].filter(Boolean).join(" · ") || undefined
                    }
                    {...(m.use
                      ? { value: "In use" }
                      : {
                          actions: (
                            <Switch
                              aria-label={modelLabel(m.id)}
                              checked={m.enabled}
                              disabled={update.isPending}
                              onCheckedChange={(enabled: boolean) =>
                                setModels(
                                  suggested.has(m.id)
                                    ? [...entry.models, { id: m.id, enabled }]
                                    : entry.models.map((x) => (x.id === m.id ? { ...x, enabled } : x)),
                                )
                              }
                            />
                          ),
                        })}
                  />
                </Box>
              );
            })}
          </ModelGroup>
        ))}
        {groups.length === 0 ? (
          <InlineEmpty title={query ? "No models match" : list === "all" ? "No models yet" : `No models ${list}`}>
            {query ? (
              <Button variant="outline" onClick={() => setQ("")}>
                Clear search
              </Button>
            ) : null}
          </InlineEmpty>
        ) : null}
      </Box>
      {query && !valid && !shown.length ? (
        <Text className="text-sm text-muted-foreground">
          {entry.vendor === "workers-ai"
            ? canonicalModelId("openai", q) === "gpt-6-luna"
              ? "Choose OpenAI for GPT-6 Luna. Workers AI requires a Cloudflare catalog ID."
              : "Enter a Cloudflare model ID such as @cf/deepseek-ai/deepseek-v4.1-flash-1214."
            : "Enter a model ID without spaces."}
        </Text>
      ) : null}
      {canAdd ? (
        <ListSection
          items={[
            {
              id: "add",
              title: candidate,
              description: entry.vendor === "workers-ai" ? "Cloudflare model ID" : "Add this model ID",
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={update.isPending}
                  onClick={() => {
                    setModels([...entry.models, { id: candidate, enabled: addType === "chat" }]);
                    setQ("");
                  }}
                >
                  Add
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      {custom ? (
        <Button variant="link" size="sm" className="self-start" onClick={() => onAddModel(true)}>
          Can’t find a model? Add it by its ID.
        </Button>
      ) : null}
      {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
      {web || custom ? null : (
        <ListSection
          legend="Key"
          items={[
            {
              id: "key",
              media: <Icon as={KeyRound} className="size-4" />,
              title: `${entry.label} key`,
              description: entry.hasKey
                ? key.saved
                  ? "Saved in Vault"
                  : `Saved in Vault · ends in ${entry.keyHint?.replace(/•/g, "") ?? ""}`
                : "No key yet. Bots can't use these models.",
              actions: (
                <Box className="flex flex-row items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label={`${entry.label} key options`}>
                          <Icon as={Ellipsis} />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setReplacing(true)}>
                        {entry.hasKey ? "Replace key" : "Add key"}
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                        Remove provider
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </Box>
              ),
            },
          ]}
        />
      )}
      {custom && (changing || replacing) ? (
        <ConnectDialog
          entry={custom}
          {...(replacing ? { only: "key" as const } : {})}
          onClose={closeConnection}
          onSaved={closeConnection}
        />
      ) : null}
      {custom && addingModel ? <AddModelDialog entry={custom} onClose={() => onAddModel(false)} /> : null}
      {replacing && !custom ? (
        <KeyDialog
          service={entry.vendor}
          onClose={() => setReplacing(false)}
          label={`${entry.label} key`}
          pending={key.pending}
          error={key.error}
          onSubmit={(value) => {
            void key
              .saveAsync(value)
              .then(() => setReplacing(false))
              .catch(() => undefined);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${entry.label}?`}
        description="Its key leaves the Vault and its models leave every picker."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={() =>
          remove.mutate(vendor, {
            onSuccess: () => {
              setConfirmRemove(false);
              onRemoved();
            },
          })
        }
      />
    </Box>
  );
}
