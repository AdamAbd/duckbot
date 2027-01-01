import { useComputers, useModelCatalog } from "@duckbot/data";
import {
  claudeCapabilities,
  CODING_AGENT_LABELS,
  codexCapabilities,
  EFFORT_LABELS,
  effortOf,
  nearestEffort,
  supportsFast,
  providerOf,
  type ModelCatalog,
  type ModelSlot,
  type ModelSlots,
  type SlotAssignment,
} from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  CardButton,
  ComputerLabel,
  Icon,
  PLATFORM,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Text,
  useIsMobile,
  type AppLogoName,
} from "@duckbot/ui";
import type { ReactNode } from "react";
import { ChevronDown, MessageSquare, Moon, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import { slotComputer, type AgentComputer } from "../computer/agent-computers";
import { AGENT_LOGOS } from "../computer/bridge";
import { MODEL_LOGOS, modelLabel, modelStopText, providerLabel } from "./catalog";
import { Logo } from "./parts";
import { SlotPicker, type SlotPickerProps } from "./slot-picker";

const CARDS: {
  slot: ModelSlot;
  title: string;
  description: string;
  icon: LucideIcon;
  empty?: string;
  align: "start" | "center" | "end";
}[] = [
  { slot: "main", title: "Main model", description: "Chat and main work.", icon: MessageSquare, align: "start" },
  {
    slot: "background",
    title: "Background model",
    description: "Titles and summaries.",
    icon: Moon,
    empty: "Same as main",
    align: "center",
  },
  {
    slot: "backup",
    title: "Backup model",
    description: "If the main model fails.",
    icon: ShieldCheck,
    empty: "None",
    align: "end",
  },
];

const effortLabel = (value: SlotAssignment, catalog: ModelCatalog) => {
  const effort = nearestEffort(value.model, effortOf(value), catalog);
  return effort ? EFFORT_LABELS[effort] : "No effort";
};

export interface Choice {
  muted?: boolean;
  logo?: { app: AppLogoName | null; name: string };
  name: string;
  /** The computer of a Coding Agent. */
  computer?: AgentComputer | undefined;
  options?: string;
  fast?: boolean;
}

/** The Model of a card and its options. */
function slotChoice(
  slot: ModelSlot,
  slots: ModelSlots,
  catalog: ModelCatalog,
  vendors: SlotPickerProps["vendors"],
  empty?: string,
): Choice {
  const { agent, claude, codex } = slots;
  if (slot === "main" && agent) {
    const can =
      agent === "claude-code"
        ? claudeCapabilities(claude?.model ?? "sonnet")
        : agent === "codex"
          ? codexCapabilities(codex?.model)
          : null;
    const saved = agent === "codex" ? codex && effortOf(codex) : ((claude && effortOf(claude)) ?? "medium");
    const level = saved && can?.levelFor(saved);
    const model =
      agent === "claude-code"
        ? modelLabel(claude?.model ?? "sonnet")
        : agent === "codex"
          ? (codex?.model ?? "CLI default")
          : "Coding agent";
    return {
      logo: { app: AGENT_LOGOS[agent], name: CODING_AGENT_LABELS[agent] },
      name: CODING_AGENT_LABELS[agent],
      options: [model[0]!.toUpperCase() + model.slice(1), level && EFFORT_LABELS[level]].filter(Boolean).join(" · "),
      fast: agent === "codex" && codex?.speed === "fast" && can?.fast === true,
    };
  }
  const value = slots[slot];
  if (value)
    return {
      logo: { app: MODEL_LOGOS[value.model.vendor] ?? null, name: providerLabel(providerOf(value.model), vendors) },
      name: modelLabel(value.model.model),
      options: effortLabel(value, catalog),
      fast: value.speed === "fast" && supportsFast(value.model, catalog),
    };
  // The Coding Agent never does background work: the Main Model below it does.
  if (slot === "background" && slots.main)
    return agent
      ? slotChoice("main", { ...slots, agent: undefined }, catalog, vendors)
      : { name: empty!, options: modelLabel(slots.main.model.model) };
  return { name: slot === "backup" ? empty! : "Choose a model" };
}

export function CardBody({
  card,
  choice,
  stacked,
}: {
  card: Pick<(typeof CARDS)[number], "title" | "description" | "icon">;
  choice: Choice;
  stacked: boolean;
}) {
  const head = (
    <>
      <Text as="span" className="text-left text-sm font-medium">
        {card.title}
      </Text>
      <Text as="span" className="text-left text-sm font-normal text-muted-foreground">
        {card.description}
      </Text>
    </>
  );
  const logo = choice.logo ? <Logo app={choice.logo.app} name={choice.logo.name} /> : null;
  const name = (
    <Text
      as="span"
      className={
        choice.muted && (PLATFORM as string) === "web"
          ? "min-w-0 truncate text-left text-sm font-normal text-muted-foreground"
          : "min-w-0 truncate text-left text-sm font-medium"
      }
    >
      {choice.name}
    </Text>
  );
  const computer = choice.computer ? (
    <Box className="flex min-w-0 flex-row text-sm font-normal text-muted-foreground">
      <ComputerLabel name={choice.computer.name} color={choice.computer.color} state={choice.computer.state} />
    </Box>
  ) : null;
  const options = choice.options ? (
    <Box className="flex min-w-0 flex-row items-center gap-2">
      <Text as="span" className="min-w-0 truncate text-left text-sm font-normal text-muted-foreground">
        {choice.options}
      </Text>
      {choice.fast ? (
        <Box className="flex shrink-0 flex-row items-center gap-1">
          <Icon as={Zap} filled className="size-3" />
          <Text as="span" className="text-sm font-normal">
            Fast
          </Text>
        </Box>
      ) : null}
    </Box>
  ) : null;
  if (stacked)
    return (
      <>
        <Icon as={card.icon} className={(PLATFORM as string) === "web" ? "size-5" : undefined} />
        <Box className="flex min-w-0 flex-1 flex-col">
          {head}
          <Box className="mt-2 flex flex-row items-center gap-2">
            {logo}
            <Box className="flex min-w-0 flex-1 flex-col">
              {name}
              {computer}
            </Box>
            {options}
          </Box>
        </Box>
        <Icon as={ChevronDown} />
      </>
    );
  return (
    <>
      <Box className="flex w-full flex-row items-center justify-between">
        <Icon as={card.icon} className="size-5" />
        <Icon as={ChevronDown} />
      </Box>
      <Box className="mt-3 flex w-full min-w-0 flex-col">{head}</Box>
      <Box className="my-3 h-px w-full bg-divider" />
      <Box className="flex w-full min-w-0 flex-row items-center gap-2.5">
        {logo}
        <Box className="flex min-w-0 flex-1 flex-col">
          {name}
          {computer}
          {options}
        </Box>
      </Box>
    </>
  );
}

export interface SlotCardsProps extends Pick<
  SlotPickerProps,
  "slots" | "vendors" | "pending" | "error" | "onChange" | "onAddProvider" | "onOpenProvider"
> {
  /**
   * For one Bot: the Models that it uses now, its own and the ones from Settings. `slots` then has only its own, and
   * `Default` is the first choice of each picker.
   */
  used?: ModelSlots;
  /** The card with the open picker. */
  open: string | null | undefined;
  onOpen: (slot: ModelSlot | null) => void;
}

/** A button that opens a Model picker: a popover, or a sheet on a phone. */
export function PickerButton({
  title,
  phone,
  align,
  className,
  advanced = false,
  open,
  onOpenChange,
  picker,
  children,
}: {
  title: string;
  phone: boolean;
  align: "start" | "center" | "end";
  className: string;
  /** A picker with few choices. */
  advanced?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  picker: ReactNode;
  children: ReactNode;
}) {
  if (phone)
    return (
      <Box>
        <CardButton aria-haspopup="dialog" className={className} onClick={() => onOpenChange(true)}>
          {children}
        </CardButton>
        <ActionDialog open={open} onOpenChange={onOpenChange} title={title}>
          {picker}
        </ActionDialog>
      </Box>
    );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<CardButton className={className} />}>{children}</PopoverTrigger>
      <PopoverContent
        aria-label={title}
        align={align}
        sideOffset={8}
        className={`${advanced ? "h-[328px]" : "h-[488px]"} max-h-(--available-height) w-[388px] has-[[data-slot=picker-options]]:w-[600px] max-w-(--available-width) flex-row gap-0 overflow-hidden rounded-3xl! border border-border p-0`}
      >
        {picker}
      </PopoverContent>
    </Popover>
  );
}

/** The three Model Slot cards of Settings and of one Bot. A card opens its picker. */
export function SlotCards({ slots, used, vendors, open, onOpen, ...picker }: SlotCardsProps) {
  const phone = useIsMobile();
  const catalog = useModelCatalog();
  const computers = useComputers().data;
  // The Bot Panel is narrow, so its cards are always below each other.
  const stacked = phone || used !== undefined;
  const main = slots.main?.model.model;
  return (
    <Box className={stacked ? "flex flex-col gap-3" : "flex flex-row items-stretch gap-3"}>
      {CARDS.map((card) => {
        const own = slots[card.slot] ?? (card.slot === "main" ? slots.agent : undefined);
        const inUse = used ?? slots;
        const place = card.slot === "main" ? slotComputer(computers, inUse) : {};
        const choice = {
          ...slotChoice(card.slot, inUse, catalog, vendors, card.empty),
          computer: place.computer,
        };
        const model = card.slot === "main" && inUse.agent ? null : inUse[card.slot]?.model;
        const stop = model && modelStopText(model, catalog);
        const warning = (PLATFORM as string) === "web" ? stop?.line : stop?.shortLine;
        const body = (
          <CardBody
            card={{ ...card, description: warning ?? place.problem ?? card.description }}
            choice={used && !own ? { ...choice, options: "Default", fast: false } : choice}
            stacked={stacked}
          />
        );
        const empty = used
          ? "Default"
          : slots.agent && card.slot === "background"
            ? main && modelLabel(main)
            : card.empty;
        const content = (
          <SlotPicker
            slot={card.slot}
            title={card.title}
            slots={slots}
            vendors={vendors}
            {...(empty ? { empty } : {})}
            phone={phone}
            {...picker}
          />
        );
        // In a row, the cards have one width, so each `align` puts the picker below the full row.
        return (
          <PickerButton
            key={card.slot}
            title={card.title}
            phone={phone}
            align={stacked ? "end" : card.align}
            className={
              stacked
                ? (PLATFORM as string) === "web"
                  ? "w-full flex-row gap-3 p-3.5"
                  : "w-full flex-row gap-3"
                : "flex-1 flex-col gap-0"
            }
            open={open === card.slot}
            onOpenChange={(next) => onOpen(next ? card.slot : null)}
            picker={content}
          >
            {body}
          </PickerButton>
        );
      })}
    </Box>
  );
}
