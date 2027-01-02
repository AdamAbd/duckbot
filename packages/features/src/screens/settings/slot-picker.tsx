import { useComputers, useModelCatalog, useModelFavorites, useSetModelFavorite } from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  Effort,
  EFFORT_LABELS,
  effortForNewModel,
  effortOf,
  entryProvider,
  isAdvancedSlot,
  isSpecialModel,
  modelKey,
  modelType,
  nearestEffort,
  OFFERED_SLOT_VENDORS,
  providerOf,
  sameEffortAs,
  slotEffort,
  sortProviderModels,
  SPEECH_ONLY_VENDORS,
  supportedEfforts,
  supportsAdvancedModel,
  supportsFast,
  type AdvancedAssignment,
  type AdvancedSlot,
  type CodingAgent,
  type ModelCatalog,
  type ModelRef,
  type ModelSlot,
  type ModelSlots,
  type VendorEntry,
  type VendorModel,
} from "@duckbot/domain";
import {
  Box,
  Button,
  ComputerDot,
  ComputerLabel,
  Icon,
  InlineEmpty,
  PLATFORM,
  Text,
  ToggleGroup,
  ToggleGroupItem,
} from "@duckbot/ui";
import { Check, CircleSlash, Plus, SlidersHorizontal, Star } from "lucide-react";
import { useMemo, useState } from "react";
import { chatAgents, slotComputer, type AgentComputer } from "../computer/agent-computers";
import { AGENT_LOGOS } from "../computer/bridge";
import { MODEL_LOGOS, modelLabel, modelStopText, vendorLabel, visibleModels } from "./catalog";
import { ClaudeControls, CodexControls, decodeModel, encodeModel, NONE_VALUE, SpeedControl } from "./model-picker";
import { PictureOptionsPicker } from "./picture-options";
import { errorMessage, Logo, NotReady, SearchField, showError } from "./parts";
import { VoiceList } from "./voices";

const FAVORITES = "favorites";
const DEFAULT_VALUE = "__default";
const AGENT = "agent:";
const isAgent = (source: string) => source.startsWith(AGENT);
/** One Coding Agent on one computer. Without a computer: a slot from before M36. */
const agentSource = (agent: CodingAgent, computer: string | undefined) => `${AGENT}${agent}/${computer ?? ""}`;

/** The Models of the pickers: the Models of one type that are on, and the one in use, also when it is off. */
function pickerModels(
  v: VendorEntry,
  current: ModelRef | null,
  catalog: ModelCatalog,
  type: "chat" | AdvancedSlot,
): VendorModel[] {
  const on = visibleModels(v, catalog).filter((m) => m.type === type && m.enabled);
  const used =
    current && providerOf(current) === entryProvider(v) && !on.some((m) => m.id === current.model) ? current : null;
  const listed = used ? v.models.find((m) => m.id === used.model) : undefined;
  return used && modelType(used, catalog, listed?.type) === type
    ? [listed ?? { id: used.model, enabled: false }, ...on]
    : on;
}

export interface SlotPickerProps {
  slot: ModelSlot | AdvancedSlot;
  /** For example `Main model`. */
  title: string;
  slots: ModelSlots;
  vendors: VendorEntry[];
  /** The first choice of a slot that can be empty: `Same as main`, `None`, or `Default` for one Bot. */
  empty?: string;
  /**
   * For an Advanced Model of one Bot: the choice in Settings. `Default` is then the first choice and removes the own
   * one. An absent slot is `Default`, and `null` is `None`.
   */
  defaultModel?: ModelRef | null;
  /** An Advanced Model has no Effort. These lines are in its place. */
  about?: { title: string; text: string }[];
  /** Phone: providers in a row, and Effort below the Models. */
  phone: boolean;
  pending: boolean;
  error: unknown;
  /** Changes the saved Model Slots, which can be newer than `slots`. */
  onChange: (change: (saved: ModelSlots) => ModelSlots) => void;
  onAddProvider: () => void;
  onOpenProvider: (vendor: string) => void;
}

/**
 * The picker of one Model Slot: a provider or Coding Agent, then its Models, then the options of the
 * selected Model (Figma 10.01 H3 and 10.07 M34). A choice saves immediately, and the picker stays open.
 */
export function SlotPicker({
  slot,
  title,
  slots,
  vendors: allVendors,
  empty,
  defaultModel,
  about,
  phone,
  pending,
  error,
  onChange,
  onAddProvider,
  onOpenProvider,
}: SlotPickerProps) {
  const agent = slot === "main" ? slots.agent : undefined;
  const advanced = isAdvancedSlot(slot) ? slot : null;
  const assignment = isAdvancedSlot(slot) ? null : slots[slot];
  const current = advanced ? (slots.advanced?.[advanced]?.model ?? null) : (assignment?.model ?? null);
  const vendors = useMemo(
    () =>
      allVendors.filter((v) => {
        const offered = advanced
          ? OFFERED_SLOT_VENDORS[advanced].includes(v.vendor)
          : !SPEECH_ONLY_VENDORS.includes(v.vendor);
        return offered || (advanced !== null && v.vendor === current?.vendor);
      }),
    [allVendors, advanced, current?.vendor],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const catalog = useModelCatalog();
  const favorites = useModelFavorites();
  const setFavorite = useSetModelFavorite(showError);
  const starred = useMemo(() => new Set(favorites.data?.map(modelKey)), [favorites.data]);
  // Freeze order inputs while the picker is open so stars, selections, and a late remote catalog never jump rows.
  const [now] = useState(() => new Date());
  const [orderCatalog] = useState(() => catalog);
  const [orderSelected, setOrderSelected] = useState(() => current);
  const [frozen, setFrozen] = useState<ReadonlySet<string> | null>(null);
  const onTop = frozen ?? starred;
  const search = (next: string) => {
    setQ(next);
    setFrozen(null);
  };
  const computers = useComputers().data;
  const onComputers: { agent: CodingAgent; computer?: AgentComputer }[] =
    slot === "main" && computers ? chatAgents(computers) : [];
  const place = slotComputer(computers, slot === "main" ? slots : {});
  // The choice in use has no entry of its own: a slot from before M36, or the list of computers did not load.
  const agents =
    agent && !place.problem && !onComputers.some((a) => a.agent === agent && a.computer?.id === slots.agentComputer)
      ? [{ agent }, ...onComputers]
      : onComputers;
  const usedAgent = agent && agentSource(agent, slots.agentComputer);
  const sourceOf = (a: (typeof agents)[number]) =>
    agentSource(a.agent, a.computer?.id ?? (computers ? undefined : slots.agentComputer));
  // The provider of a saved Model goes away with this Model, and a Coding Agent with its computer.
  const gone =
    picked !== null &&
    picked !== FAVORITES &&
    !(isAgent(picked) ? agents.some((a) => sourceOf(a) === picked) : vendors.some((v) => entryProvider(v) === picked));
  const source =
    (gone ? null : picked) ??
    (usedAgent ? usedAgent : current ? providerOf(current) : vendors[0] ? entryProvider(vendors[0]) : "");
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const favoritesPane = !searching && source === FAVORITES;
  const vendor = vendors.find((v) => entryProvider(v) === source);

  const setModel = (model: ModelRef | null | undefined) =>
    onChange((saved) => {
      if (isAdvancedSlot(slot)) {
        // Models of one vendor share most options. An option that the new Model does not have is not used.
        const old = saved.advanced?.[slot];
        const choice = model ? { ...(old?.model.vendor === model.vendor ? old : {}), model } : model;
        return { ...saved, advanced: { ...saved.advanced, [slot]: choice } };
      }
      const old = saved[slot];
      // Start from the level that the User sees, not from a saved level that the old Model does not support.
      const effort = old ? (nearestEffort(old.model, effortOf(old), catalog) ?? effortOf(old)) : "medium";
      return {
        ...saved,
        ...(slot === "main" ? { agent: undefined, agentComputer: undefined, claude: undefined } : {}),
        // A Model without Effort keeps the saved level for the next Model.
        [slot]: model
          ? {
              model,
              ...slotEffort(effortForNewModel(model, effort, catalog) ?? effort),
              // Fast can cost more, so a Model without it does not keep it for later.
              ...(old?.speed && supportsFast(model, catalog) ? { speed: old.speed } : {}),
            }
          : null,
      };
    });
  const setAgent = (next: CodingAgent, computer: string) =>
    onChange((saved) => ({
      ...saved,
      agent: next,
      agentComputer: computer,
      // A different computer keeps the options.
      claude:
        next !== "claude-code"
          ? undefined
          : ((saved.agent === next ? saved.claude : undefined) ?? { model: "sonnet", effort: "medium" }),
    }));
  const setEffort = (effort: Effort) =>
    onChange((saved) => {
      const old = isAdvancedSlot(slot) ? null : saved[slot];
      return old ? { ...saved, [slot]: { ...old, ...slotEffort(effort) } } : saved;
    });
  const setSpeed = (speed: "fast" | undefined) =>
    onChange((saved) => {
      const old = isAdvancedSlot(slot) ? null : saved[slot];
      return old ? { ...saved, [slot]: { ...old, speed } } : saved;
    });

  const vendorRows = useMemo(
    () =>
      vendors.map((v) => {
        const provider = entryProvider(v);
        const offered = advanced
          ? OFFERED_SLOT_VENDORS[advanced].includes(v.vendor)
          : !SPEECH_ONLY_VENDORS.includes(v.vendor);
        const selectedModel = orderSelected && providerOf(orderSelected) === provider ? orderSelected.model : null;
        const sorted = sortProviderModels(v.vendor, pickerModels(v, current, orderCatalog, advanced ?? "chat"), {
          catalog: orderCatalog,
          now,
          selected: selectedModel,
          favorites: onTop,
          label: modelLabel,
        });
        return {
          provider,
          rows: sorted
            .filter((m) => {
              const ref: ModelRef = { vendor: v.vendor, model: m.id };
              if (advanced && !supportsAdvancedModel(advanced, ref)) return false;
              if (!offered && m.id !== current?.model) return false;
              return true;
            })
            .map((m) => {
              const ref: ModelRef = { vendor: v.vendor, model: m.id };
              const key = modelKey(ref);
              return {
                v,
                ref,
                favorite: onTop.has(key),
                selected: current !== null && providerOf(current) === provider && current.model === m.id,
                special: isSpecialModel(ref, orderCatalog),
                searchText: `${m.id} ${modelLabel(m.id)} ${v.label}`.toLowerCase(),
              };
            }),
        };
      }),
    [vendors, current, orderSelected, orderCatalog, onTop, advanced, now],
  );
  const rows = (
    searching || favoritesPane ? vendorRows : vendorRows.filter((entry) => entry.provider === source)
  ).flatMap((entry) =>
    entry.rows.filter((row) => {
      if (searching) return words.every((word) => row.searchText.includes(word));
      if (favoritesPane) return row.favorite;
      return !row.special || row.favorite || row.selected;
    }),
  );
  const ownNone = advanced !== null && slots.advanced?.[advanced] === null;
  // The Model in use can also be the choice in Settings.
  const inUse = agent ? null : (current ?? (ownNone ? null : defaultModel));
  const stop = inUse ? modelStopText(inUse, catalog) : null;
  // The User has a key, and still no provider for this slot.
  const openAIStop =
    slot === "speech" && allVendors.some((v) => v.vendor === "openai")
      ? modelStopText({ vendor: "openai", model: "gpt-4o-mini-tts" }, catalog)
      : null;
  // `None` is for one Bot only when it differs from `Default`, or when it is the saved choice.
  const choices: { value: string; label: string; note?: string }[] =
    defaultModel === undefined
      ? empty
        ? [{ value: NONE_VALUE, label: empty }]
        : []
      : [
          { value: DEFAULT_VALUE, label: "Default", note: defaultModel ? modelLabel(defaultModel.model) : "Not set" },
          ...(defaultModel || ownNone ? [{ value: NONE_VALUE, label: "None" }] : []),
        ];
  const unset = defaultModel !== undefined && ownNone ? NONE_VALUE : (choices[0]?.value ?? "");
  const selected = agent ? "" : current ? encodeModel(current) : unset;
  // A phone needs 44 px for a finger. `hitSlop` makes an item only higher, not wider.
  const web = (PLATFORM as string) === "web";
  const round = phone
    ? "size-11 rounded-full p-0"
    : "size-9 rounded-full p-0 data-pressed:bg-card data-pressed:shadow-solid-card";
  const rowHeight = phone ? (web ? "min-h-11 rounded-surface!" : "min-h-11") : "min-h-[38px] rounded-surface!";
  const line = `h-auto ${rowHeight} w-full justify-start gap-2.5 px-2.5 font-normal`;
  const rowsClass = phone ? "w-full flex-col items-stretch gap-1" : "w-full flex-col items-stretch gap-0.5";
  const effortRow = phone
    ? "min-w-0 flex-1 px-1"
    : "min-h-[34px] w-full justify-start gap-2 rounded-surface! px-2.5 font-normal data-pressed:bg-track";

  const sources = (
    <ToggleGroup
      type="single"
      orientation={phone ? "horizontal" : "vertical"}
      aria-label="Providers"
      value={searching ? "" : source}
      onValueChange={(next: string) => {
        search("");
        setOrderSelected(current);
        if (next) setPicked(next);
      }}
      className={phone ? "w-full flex-row flex-wrap" : "flex-col gap-1"}
    >
      {vendors.length > 0 ? (
        <ToggleGroupItem value={FAVORITES} aria-label="Favorites" className={round}>
          <Icon as={Star} />
        </ToggleGroupItem>
      ) : null}
      {vendors.map((v) => (
        <ToggleGroupItem key={entryProvider(v)} value={entryProvider(v)} aria-label={v.label} className={round}>
          <Logo app={MODEL_LOGOS[v.vendor] ?? null} name={v.label} />
        </ToggleGroupItem>
      ))}
      {agents.map((a) => {
        const label = CODING_AGENT_LABELS[a.agent];
        const name = a.computer
          ? [`${label} on ${a.computer.name}`, a.computer.state].filter(Boolean).join(", ")
          : label;
        return (
          <ToggleGroupItem key={sourceOf(a)} value={sourceOf(a)} aria-label={name} className={`relative ${round}`}>
            <Logo app={AGENT_LOGOS[a.agent]} name={label} />
            {a.computer ? (
              <Box className="absolute -bottom-0.5 right-1">
                <ComputerDot color={a.computer.color} />
              </Box>
            ) : null}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
  const add = (
    <Button variant="ghost" size="icon-lg" aria-label="Add a provider" className={round} onClick={onAddProvider}>
      <Icon as={Plus} />
    </Button>
  );

  // Keep one radio group while the narrow layout puts its first choices above the provider strip.
  const choicesFirst = !searching && choices.length > 0;
  const splitRows = web && choicesFirst && phone && defaultModel !== undefined;
  const nativeDefaults = !web && choicesFirst && phone && defaultModel !== undefined;
  const firstItems = choices.map(({ value, label, note }) => (
    <ToggleGroupItem
      key={value}
      value={value}
      className={web ? `${line} data-pressed:bg-track ${splitRows ? "order-first" : ""}` : line}
    >
      <Icon as={value === NONE_VALUE ? CircleSlash : SlidersHorizontal} />
      <Text as="span" className="min-w-0 flex-1 text-left text-sm">
        {label}
      </Text>
      {note ? (
        <Text as="span" className="min-w-0 truncate text-sm text-muted-foreground">
          {note}
        </Text>
      ) : null}
      {selected === value ? <Icon as={Check} /> : null}
    </ToggleGroupItem>
  ));

  const vendorHeading = (
    <Text className={choicesFirst ? "my-2 self-start text-sm text-muted-foreground" : "text-sm text-muted-foreground"}>
      {searching
        ? "Results"
        : favoritesPane
          ? "Favorites"
          : vendor
            ? vendor.hasKey
              ? vendor.label
              : `${vendor.label} · Key missing`
            : title}
    </Text>
  );
  const models = (
    <>
      {choicesFirst ? null : vendorHeading}
      {rows.length > 0 || (choices.length > 0 && !searching) ? (
        <ToggleGroup
          type="single"
          orientation="vertical"
          aria-label={title}
          value={selected}
          onValueChange={(next: string) => {
            // An empty value is a second press on the Model in use.
            if (next) setModel(next === DEFAULT_VALUE ? undefined : next === NONE_VALUE ? null : decodeModel(next));
          }}
          className={splitRows ? "contents" : rowsClass}
        >
          {searching || nativeDefaults ? null : firstItems}
          {choicesFirst ? vendorHeading : null}
          {rows.map(({ v, ref }) => {
            const key = encodeModel(ref);
            const favorite = starred.has(modelKey(ref));
            const name = `${v.label} ${modelLabel(ref.model)}`;
            const note = modelStopText(ref, catalog)?.note;
            return (
              <Box key={key} className="relative">
                <ToggleGroupItem
                  value={key}
                  disabled={!v.hasKey}
                  className={`${line} data-pressed:bg-track ${phone ? "pr-12" : "pr-10"}`}
                >
                  <Logo app={MODEL_LOGOS[v.vendor] ?? null} name={v.label} />
                  <Text
                    as="span"
                    className={`min-w-0 flex-1 truncate text-left text-sm ${advanced && selected !== key ? "font-normal" : "font-medium"}`}
                  >
                    {modelLabel(ref.model)}
                  </Text>
                  {note ? (
                    <Text as="span" className="shrink-0 text-sm text-muted-foreground">
                      {note}
                    </Text>
                  ) : null}
                  {/* The title of a provider list says it already. */}
                  {v.hasKey || !(searching || favoritesPane) ? null : (
                    <Text as="span" className="shrink-0 text-sm text-muted-foreground">
                      Key missing
                    </Text>
                  )}
                  {selected === key ? <Icon as={Check} /> : null}
                </ToggleGroupItem>
                {favorites.data ? (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label={favorite ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
                    className={`absolute right-0 top-0 ${phone ? "size-11" : "size-9"}`}
                    onClick={() => {
                      setFrozen(onTop);
                      setFavorite.mutate({ model: ref, favorite: !favorite });
                    }}
                  >
                    <Icon as={Star} filled={favorite} className={favorite ? "text-chart-1" : "text-muted-foreground"} />
                  </Button>
                ) : null}
              </Box>
            );
          })}
        </ToggleGroup>
      ) : null}
      {rows.length === 0 && searching ? (
        <InlineEmpty title="No models match">
          <Button variant="outline" onClick={() => search("")}>
            Clear search
          </Button>
        </InlineEmpty>
      ) : null}
      {favoritesPane && !favorites.data ? <NotReady queries={[favorites]} rows={3} /> : null}
      {rows.length === 0 && favoritesPane && favorites.data && vendors.length > 0 ? (
        <InlineEmpty title="No favorites yet" description="Select the star beside a model." />
      ) : null}
      {rows.length === 0 && !searching && vendor ? (
        <InlineEmpty title="No models on">
          <Button variant="outline" onClick={() => onOpenProvider(entryProvider(vendor))}>
            Open {vendor.label}
          </Button>
        </InlineEmpty>
      ) : null}
      {vendors.length === 0 ? (
        <InlineEmpty
          title="No provider yet"
          description={
            advanced
              ? [
                  openAIStop &&
                    `OpenAI ${openAIStop.stopped ? "stopped" : "stops"} its speech models on ${openAIStop.day}.`,
                  `Add ${OFFERED_SLOT_VENDORS[advanced].map(vendorLabel).join(" or ")} with your own key.`,
                ]
                  .filter(Boolean)
                  .join(" ")
              : "Add a model provider with your own key."
          }
        >
          <Button variant="outline" onClick={onAddProvider}>
            Add provider
          </Button>
        </InlineEmpty>
      ) : null}
    </>
  );

  const shown = !searching && isAgent(source) ? agents.find((a) => sourceOf(a) === source) : undefined;
  const shownAgent = shown?.agent;
  const shownInUse = shown !== undefined && source === usedAgent;
  // The computer of the choice in use is gone, so it has no entry to show.
  const lost = !searching && isAgent(source) && !shown;
  const chatOnly = (
    <Text className="text-sm text-muted-foreground">
      Used in chat only. Routines and background work use a provider model.
    </Text>
  );
  const agentPane = lost ? (
    <>
      <InlineEmpty
        title={place.problem ?? "Coding agent not available"}
        description="Choose another computer or a model. Until then, your provider models answer."
      />
      {chatOnly}
    </>
  ) : shown && shownAgent ? (
    <>
      <Box className="flex min-w-0 flex-row items-center justify-between gap-3">
        <Text className="shrink-0 text-sm text-muted-foreground">{CODING_AGENT_LABELS[shownAgent]}</Text>
        {shown.computer ? (
          <Box className="flex min-w-0 flex-row text-sm text-muted-foreground">
            <ComputerLabel name={shown.computer.name} color={shown.computer.color} state={shown.computer.state} />
          </Box>
        ) : null}
      </Box>
      <ToggleGroup
        type="single"
        orientation="vertical"
        aria-label={title}
        value={shownInUse ? shownAgent : selected}
        onValueChange={(next: string) => {
          if (next === NONE_VALUE) setModel(null);
          else if (next && shown.computer) setAgent(shownAgent, shown.computer.id);
        }}
        className={rowsClass}
      >
        {nativeDefaults ? null : firstItems}
        <ToggleGroupItem value={shownAgent} className={line}>
          <Logo app={AGENT_LOGOS[shownAgent]} name={CODING_AGENT_LABELS[shownAgent]} />
          <Text as="span" className="min-w-0 flex-1 text-left text-sm">
            {CODING_AGENT_LABELS[shownAgent]}
          </Text>
          {shownInUse ? <Icon as={Check} /> : null}
        </ToggleGroupItem>
      </ToggleGroup>
      {shownInUse && shownAgent === "codex" ? (
        <CodexControls
          value={slots.codex}
          disabled={pending}
          onChange={(codex) => onChange((saved) => ({ ...saved, codex }))}
        />
      ) : null}
      {shownInUse && shownAgent === "claude-code" ? (
        <ClaudeControls
          value={slots.claude}
          disabled={pending}
          onChange={(claude) => onChange((saved) => ({ ...saved, claude }))}
        />
      ) : null}
      {shownInUse && computers && !shown.computer ? (
        <Text className="text-sm text-muted-foreground">
          Each Bot uses the computer in its Computers page. Choose a computer here to use only that one.
        </Text>
      ) : null}
      {chatOnly}
    </>
  ) : null;

  const levels = assignment
    ? supportedEfforts(assignment.model, catalog, effortOf(assignment)).map((e) => ({
        e,
        same: sameEffortAs(assignment.model, e, catalog),
      }))
    : [];
  const level = assignment && nearestEffort(assignment.model, effortOf(assignment), catalog);
  const own = advanced && slots.advanced?.[advanced];
  const setOption = (option: Partial<Omit<AdvancedAssignment, "model">>) =>
    onChange((saved) => {
      const old = advanced && saved.advanced?.[advanced];
      return old ? { ...saved, advanced: { ...saved.advanced, [advanced]: { ...old, ...option } } } : saved;
    });
  const stopNote = stop ? (
    <Box className="flex flex-col gap-1">
      <Text className="text-sm font-medium">{stop.title}</Text>
      <Text className="text-sm text-muted-foreground">
        {slot === "speech" ? "Choose an ElevenLabs model to keep Read aloud." : stop.advice}
      </Text>
    </Box>
  ) : null;
  // A Bot shows options for its own Model. The general explanation belongs in Settings.
  const botAdvanced = defaultModel !== undefined && advanced !== null;
  const showOptions = !botAdvanced || stop || (own && (slot === "image" || slot === "speech" || slot === "realtime"));
  const optionLine = web ? (phone ? `${line} data-pressed:bg-track` : effortRow) : line;
  const options =
    about && showOptions ? (
      <Box className="flex flex-col gap-3">
        {stopNote}
        {own && (slot === "speech" || slot === "realtime") && !stop?.stopped ? (
          <VoiceList choice={own} itemClass={optionLine} onChange={(voice) => setOption({ voice })} />
        ) : null}
        {own && slot === "image" ? (
          <PictureOptionsPicker compact={phone} choice={own} itemClass={optionLine} onChange={setOption} />
        ) : null}
        {!botAdvanced &&
          about.map(({ title: heading, text }) => (
            <Box key={heading} className="flex flex-col gap-1">
              <Text className="text-sm font-medium">{heading}</Text>
              <Text className="text-sm text-muted-foreground">{text}</Text>
            </Box>
          ))}
      </Box>
    ) : assignment && !agent && !shownAgent ? (
      <Box className="flex flex-col gap-2">
        {stopNote}
        <Text className="text-sm font-medium">Effort</Text>
        {level ? (
          <ToggleGroup
            type="single"
            orientation={phone ? "horizontal" : "vertical"}
            variant={phone ? "track" : "default"}
            aria-label={`${title} effort`}
            value={level}
            onValueChange={(next: string) => {
              if (next) setEffort(Effort.parse(next));
            }}
            className={phone ? "w-full" : "w-full flex-col items-stretch gap-0.5"}
          >
            {levels.map(({ e, same }) => {
              const note = same ? `Same as ${EFFORT_LABELS[same]}` : e === "medium" && level !== e ? "Default" : null;
              return (
                <ToggleGroupItem
                  key={e}
                  value={e}
                  aria-label={same ? `${EFFORT_LABELS[e]}, same as ${EFFORT_LABELS[same]}` : EFFORT_LABELS[e]}
                  className={effortRow}
                >
                  <Text as="span" className={phone ? "text-sm" : "flex-1 text-left text-sm"}>
                    {EFFORT_LABELS[e]}
                  </Text>
                  {!phone && note ? (
                    <Text as="span" className="text-sm text-muted-foreground">
                      {note}
                    </Text>
                  ) : null}
                  {!phone && level === e ? <Icon as={Check} /> : null}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        ) : (
          <Text className="text-sm text-muted-foreground">No effort</Text>
        )}
        {/* A phone has no room for the note in the row. */}
        {phone
          ? levels.map(({ e, same }) =>
              same ? (
                <Text key={e} className="text-sm text-muted-foreground">
                  {`${EFFORT_LABELS[e]}: same as ${EFFORT_LABELS[same]}`}
                </Text>
              ) : null,
            )
          : null}
        {supportsFast(assignment.model, catalog) ? (
          <Box className="mt-2">
            <SpeedControl label={`${title} speed`} fast={assignment.speed === "fast"} onChange={setSpeed} />
          </Box>
        ) : null}
      </Box>
    ) : null;

  const searchField = (
    <SearchField
      value={q}
      onChange={search}
      placeholder="Search models"
      className="h-9 shrink-0 grow-0 rounded-full bg-track"
    />
  );
  const problem = error ? <Text className="text-sm text-destructive">{errorMessage(error)}</Text> : null;

  if (phone)
    return (
      <Box className="flex flex-col gap-4 pb-4">
        {searchField}
        {nativeDefaults ? (
          <ToggleGroup
            type="single"
            aria-label={title}
            value={selected}
            className={rowsClass}
            onValueChange={(next: string) => {
              if (next) setModel(next === DEFAULT_VALUE ? undefined : null);
            }}
          >
            {firstItems}
          </ToggleGroup>
        ) : null}
        <Box className={splitRows ? "flex flex-col gap-1" : "flex flex-col gap-4"}>
          <Box className="flex flex-row items-center gap-2">
            <Box className="min-w-0 flex-1">{sources}</Box>
            {add}
          </Box>
          <Box className={splitRows ? "contents" : "flex flex-col gap-2"}>{agentPane ?? models}</Box>
        </Box>
        {options}
        {problem}
      </Box>
    );
  return (
    <>
      <Box className="flex shrink-0 flex-col items-center gap-1 overflow-y-auto bg-sidebar p-2">
        {sources}
        {add}
      </Box>
      <Box className="flex min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {searchField}
        {agentPane ?? models}
        {problem}
      </Box>
      {options ? (
        <Box data-slot="picker-options" className="w-53 shrink-0 overflow-y-auto border-l border-border p-3">
          {options}
        </Box>
      ) : null}
    </>
  );
}
