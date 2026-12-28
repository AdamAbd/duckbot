import {
  CodingAgent,
  CODING_AGENT_LABELS,
  Effort,
  EFFORT_LABELS,
  nearestEffort,
  sameEffortAs,
  supportedEfforts,
  type ModelRef,
  type ModelSlot,
  type ModelSlots,
  type VendorEntry,
} from "@duckbot/domain";
import { Box, Button, Icon, InlineEmpty, Text, ToggleGroup, ToggleGroupItem } from "@duckbot/ui";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { AGENT_LOGOS } from "../computer/bridge";
import { MODEL_LOGOS, modelLabel } from "./catalog";
import { ClaudeControls, CodexControls, decodeModel, encodeModel, NONE_VALUE } from "./model-picker";
import { errorMessage, Logo, SearchField } from "./parts";

const AGENT = "agent:";
const isAgent = (source: string) => source.startsWith(AGENT);

/** The Models of the pickers: the ones that are on, and the one in use, also when it is off. */
function pickerModels(v: VendorEntry, current: ModelRef | null): string[] {
  const on = v.models.filter((m) => m.enabled).map((m) => m.id);
  return current?.vendor === v.vendor && !on.includes(current.model) ? [current.model, ...on] : on;
}

export interface SlotPickerProps {
  slot: ModelSlot;
  /** For example `Main model`. */
  title: string;
  slots: ModelSlots;
  vendors: VendorEntry[];
  /** The first choice of a slot that can be empty: `Same as main`, `None`, or `Default` for one Bot. */
  empty?: string;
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
  vendors,
  empty,
  phone,
  pending,
  error,
  onChange,
  onAddProvider,
  onOpenProvider,
}: SlotPickerProps) {
  const agent = slot === "main" ? slots.agent : undefined;
  const value = slots[slot];
  const [picked, setPicked] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const source = picked ?? (agent ? AGENT + agent : (value?.model.vendor ?? vendors[0]?.vendor ?? ""));
  const query = q.trim().toLowerCase();
  const vendor = vendors.find((v) => v.vendor === source);

  const setModel = (model: ModelRef | null) =>
    onChange((saved) => {
      const old = saved[slot];
      // Start from the level that the User sees, not from a saved level that the old Model does not support.
      const effort = old ? (nearestEffort(old.model, old.effort) ?? old.effort) : "medium";
      return {
        ...saved,
        ...(slot === "main" ? { agent: undefined, claude: undefined } : {}),
        // A Model without Effort keeps the saved level for the next Model.
        [slot]: model ? { model, effort: nearestEffort(model, effort) ?? effort } : null,
      };
    });
  const setAgent = (next: CodingAgent) =>
    onChange((saved) => ({
      ...saved,
      agent: next,
      claude: next === "claude-code" ? { model: "sonnet", effort: "medium" } : undefined,
    }));
  const setEffort = (effort: Effort) =>
    onChange((saved) => {
      const current = saved[slot];
      return current ? { ...saved, [slot]: { ...current, effort } } : saved;
    });

  const rows = (query ? vendors : vendor ? [vendor] : []).flatMap((v) =>
    pickerModels(v, value?.model ?? null)
      .filter((id) => !query || `${id} ${modelLabel(id)} ${v.label}`.toLowerCase().includes(query))
      .map((id) => ({ v, ref: { vendor: v.vendor, model: id } })),
  );
  const selected = agent ? "" : value ? encodeModel(value.model) : empty ? NONE_VALUE : "";
  // A phone needs 44 px for a finger. `hitSlop` makes an item only higher, not wider.
  const round = phone ? "size-11 rounded-full p-0" : "size-9 rounded-full p-0";
  const line = "h-auto min-h-9 w-full justify-start gap-2.5 px-2.5 font-normal";

  const sources = (
    <ToggleGroup
      type="single"
      orientation={phone ? "horizontal" : "vertical"}
      aria-label="Providers"
      value={query ? "" : source}
      onValueChange={(next: string) => {
        setQ("");
        if (next) setPicked(next);
      }}
      className={phone ? "w-full flex-row flex-wrap" : "flex-col"}
    >
      {vendors.map((v) => (
        <ToggleGroupItem key={v.vendor} value={v.vendor} aria-label={v.label} className={round}>
          <Logo app={MODEL_LOGOS[v.vendor] ?? null} name={v.label} />
        </ToggleGroupItem>
      ))}
      {slot === "main"
        ? CodingAgent.options.map((a) => (
            <ToggleGroupItem key={a} value={AGENT + a} aria-label={CODING_AGENT_LABELS[a]} className={round}>
              <Logo app={AGENT_LOGOS[a]} name={CODING_AGENT_LABELS[a]} />
            </ToggleGroupItem>
          ))
        : null}
    </ToggleGroup>
  );
  const add = (
    <Button variant="ghost" size="icon-lg" aria-label="Add a provider" className={round} onClick={onAddProvider}>
      <Icon as={Plus} />
    </Button>
  );

  const emptyItem = empty ? (
    <ToggleGroupItem value={NONE_VALUE} className={line}>
      <Text as="span" className="min-w-0 flex-1 text-left text-sm">
        {empty}
      </Text>
      {selected === NONE_VALUE ? <Icon as={Check} /> : null}
    </ToggleGroupItem>
  ) : null;

  const models = (
    <>
      <Text className="text-sm text-muted-foreground">
        {query ? "Results" : vendor ? (vendor.hasKey ? vendor.label : `${vendor.label} · Key missing`) : title}
      </Text>
      {rows.length > 0 || (empty && !query) ? (
        <ToggleGroup
          type="single"
          orientation="vertical"
          aria-label={title}
          value={selected}
          onValueChange={(next: string) => {
            // An empty value is a second press on the Model in use.
            if (next) setModel(next === NONE_VALUE ? null : decodeModel(next));
          }}
          className="w-full flex-col items-stretch gap-1"
        >
          {query ? null : emptyItem}
          {rows.map(({ v, ref }) => {
            const key = encodeModel(ref);
            return (
              <ToggleGroupItem key={key} value={key} disabled={!v.hasKey} className={line}>
                <Logo app={MODEL_LOGOS[v.vendor] ?? null} name={v.label} />
                <Text as="span" className="min-w-0 flex-1 truncate text-left text-sm">
                  {modelLabel(ref.model)}
                </Text>
                {selected === key ? <Icon as={Check} /> : null}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      ) : null}
      {rows.length === 0 && query ? (
        <InlineEmpty title="No models match">
          <Button variant="outline" onClick={() => setQ("")}>
            Clear search
          </Button>
        </InlineEmpty>
      ) : null}
      {rows.length === 0 && !query && vendor ? (
        <InlineEmpty title="No models on">
          <Button variant="outline" onClick={() => onOpenProvider(vendor.vendor)}>
            Open {vendor.label}
          </Button>
        </InlineEmpty>
      ) : null}
      {vendors.length === 0 ? (
        <InlineEmpty title="No provider yet" description="Add a model provider with your own key.">
          <Button variant="outline" onClick={onAddProvider}>
            Add provider
          </Button>
        </InlineEmpty>
      ) : null}
    </>
  );

  const shownAgent = !query && isAgent(source) ? CodingAgent.parse(source.slice(AGENT.length)) : null;
  const agentPane = shownAgent ? (
    <>
      <Text className="text-sm text-muted-foreground">Coding agent</Text>
      <ToggleGroup
        type="single"
        orientation="vertical"
        aria-label={title}
        value={agent === shownAgent ? shownAgent : selected}
        onValueChange={(next: string) => {
          if (next === NONE_VALUE) setModel(null);
          else if (next) setAgent(shownAgent);
        }}
        className="w-full flex-col items-stretch gap-1"
      >
        {emptyItem}
        <ToggleGroupItem value={shownAgent} className={line}>
          <Logo app={AGENT_LOGOS[shownAgent]} name={CODING_AGENT_LABELS[shownAgent]} />
          <Text as="span" className="min-w-0 flex-1 text-left text-sm">
            {CODING_AGENT_LABELS[shownAgent]}
          </Text>
          {agent === shownAgent ? <Icon as={Check} /> : null}
        </ToggleGroupItem>
      </ToggleGroup>
      {agent === "codex" && shownAgent === "codex" ? (
        <CodexControls
          value={slots.codex}
          disabled={pending}
          onChange={(codex) => onChange((saved) => ({ ...saved, codex }))}
        />
      ) : null}
      {agent === "claude-code" && shownAgent === "claude-code" ? (
        <ClaudeControls
          value={slots.claude}
          disabled={pending}
          onChange={(claude) => onChange((saved) => ({ ...saved, claude }))}
        />
      ) : null}
      <Text className="text-sm text-muted-foreground">
        Used in chat only. Routines use a provider model. Each Bot needs a Computer and permission to run code.
      </Text>
    </>
  ) : null;

  const levels = value ? supportedEfforts(value.model).map((e) => ({ e, same: sameEffortAs(value.model, e) })) : [];
  const level = value && nearestEffort(value.model, value.effort);
  const effort =
    value && !agent && !shownAgent ? (
      <Box className="flex flex-col gap-2">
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
            className={phone ? "w-full" : "w-full flex-col items-stretch gap-1"}
          >
            {levels.map(({ e, same }) => {
              const note = same ? `Same as ${EFFORT_LABELS[same]}` : e === "medium" && level !== e ? "Default" : null;
              return (
                <ToggleGroupItem
                  key={e}
                  value={e}
                  aria-label={same ? `${EFFORT_LABELS[e]}, same as ${EFFORT_LABELS[same]}` : EFFORT_LABELS[e]}
                  className={phone ? "min-w-0 flex-1 px-1" : line}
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
      </Box>
    ) : null;

  const search = <SearchField value={q} onChange={setQ} placeholder="Search models" className="shrink-0 grow-0" />;
  const problem = error ? <Text className="text-sm text-destructive">{errorMessage(error)}</Text> : null;

  if (phone)
    return (
      <Box className="flex flex-col gap-4 pb-4">
        {search}
        <Box className="flex flex-row items-center gap-2">
          <Box className="min-w-0 flex-1">{sources}</Box>
          {add}
        </Box>
        <Box className="flex flex-col gap-2">{agentPane ?? models}</Box>
        {effort}
        {problem}
      </Box>
    );
  return (
    <>
      <Box className="flex shrink-0 flex-col items-center gap-1 overflow-y-auto bg-sidebar p-2">
        {sources}
        {add}
      </Box>
      <Box className="flex min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
        {search}
        {agentPane ?? models}
        {problem}
      </Box>
      {effort ? <Box className="w-52 shrink-0 overflow-y-auto border-l border-border p-3">{effort}</Box> : null}
    </>
  );
}
