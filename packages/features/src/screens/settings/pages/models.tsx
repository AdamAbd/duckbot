import { useComputers, useModelSlots, useSetModelSlots, useVendors } from "@duckbot/data";
import {
  CODING_AGENT_LABELS,
  EFFORT_LABELS,
  ModelSlot,
  supportsEffort,
  type ModelSlots,
  type SlotAssignment,
  type VendorEntry,
} from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  Icon,
  InlineEmpty,
  ListRow,
  ListSection,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SectionHeader,
  Text,
  useIsMobile,
  type AppLogoName,
} from "@duckbot/ui";
import { ChevronDown, MessageSquare, Moon, Plus, ShieldCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AGENT_LOGOS, MODEL_LOGOS, VENDOR_LOGOS, modelLabel, providerProblem, vendorLabel } from "../catalog";
import { ErrorState, LoadingRows, Logo, SearchField, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { SlotPicker } from "../slot-picker";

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

/** `10 models on` */
function modelsOn(v: VendorEntry): string {
  const on = v.models.filter((m) => m.enabled).length;
  return on ? `${on} ${on === 1 ? "model" : "models"} on` : "No models on";
}

const effortLabel = (value: SlotAssignment) =>
  supportsEffort(value.model) ? EFFORT_LABELS[value.effort] : "No effort";

interface Choice {
  logo?: { app: AppLogoName | null; name: string };
  name: string;
  options?: string;
}

/** The Model of a card and its options. */
function slotChoice(slot: ModelSlot, slots: ModelSlots, empty?: string): Choice {
  const { agent, claude, codex } = slots;
  if (slot === "main" && agent) {
    const options =
      agent === "claude-code"
        ? [modelLabel(claude?.model ?? "sonnet"), claude?.model === "haiku" ? null : (claude?.effort ?? "medium")]
        : agent === "codex"
          ? [codex?.model ?? "CLI default", codex?.effort]
          : ["Coding agent"];
    return {
      logo: { app: AGENT_LOGOS[agent], name: CODING_AGENT_LABELS[agent] },
      name: CODING_AGENT_LABELS[agent],
      options: options.flatMap((o) => (o ? [o[0]!.toUpperCase() + o.slice(1)] : [])).join(" · "),
    };
  }
  const value = slots[slot];
  if (value)
    return {
      logo: { app: MODEL_LOGOS[value.model.vendor] ?? null, name: vendorLabel(value.model.vendor) },
      name: modelLabel(value.model.model),
      options: effortLabel(value),
    };
  // The Coding Agent never does background work: the Main Model below it does.
  if (slot === "background" && slots.main)
    return agent
      ? slotChoice("main", { ...slots, agent: undefined })
      : { name: empty!, options: modelLabel(slots.main.model.model) };
  return { name: slot === "backup" ? empty! : "Choose a model" };
}

function CardBody({ card, choice, phone }: { card: (typeof CARDS)[number]; choice: Choice; phone: boolean }) {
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
    <Text as="span" className="min-w-0 truncate text-left text-sm font-medium">
      {choice.name}
    </Text>
  );
  const options = choice.options ? (
    <Text as="span" className="min-w-0 truncate text-left text-sm font-normal text-muted-foreground">
      {choice.options}
    </Text>
  ) : null;
  if (phone)
    return (
      <>
        <Icon as={card.icon} />
        <Box className="flex min-w-0 flex-1 flex-col">
          {head}
          <Box className="mt-2 flex flex-row items-center gap-2">
            {logo}
            <Box className="flex min-w-0 flex-1 flex-col">{name}</Box>
            {options}
          </Box>
        </Box>
        <Icon as={ChevronDown} />
      </>
    );
  return (
    <>
      <Box className="flex w-full flex-row items-center justify-between">
        <Icon as={card.icon} />
        <Icon as={ChevronDown} />
      </Box>
      <Box className="mt-2 flex w-full min-w-0 flex-col">{head}</Box>
      <Box className="my-3 h-px w-full bg-divider" />
      <Box className="flex w-full min-w-0 flex-row items-center gap-2.5">
        {logo}
        <Box className="flex min-w-0 flex-1 flex-col">
          {name}
          {options}
        </Box>
      </Box>
    </>
  );
}

/** One provider or one search result: a round logo, a name, and one line below it. */
function ProviderRow({
  vendor,
  title,
  description,
  onFix,
  onOpen,
}: {
  vendor: VendorEntry;
  title: string;
  description: ReactNode;
  onFix?: () => void;
  onOpen: () => void;
}) {
  return (
    <Box role="listitem" className="border-b border-divider last:border-b-0">
      <ListRow
        className="px-0"
        media={
          <Box className="flex size-10 flex-row items-center justify-center rounded-full border border-border">
            <Logo app={VENDOR_LOGOS[vendor.vendor] ?? null} name={vendor.label} size={20} />
          </Box>
        }
        title={title}
        description={description}
        {...(onFix
          ? {
              actions: (
                <Button variant="outline" size="sm" aria-label={`Fix ${vendor.label}`} onClick={onFix}>
                  Fix
                </Button>
              ),
            }
          : { chevron: true, onSelect: onOpen })}
      />
    </Box>
  );
}

const Rows = ({ children }: { children: ReactNode }) => (
  <Box role="list" className="grid gap-x-6 md:grid-cols-2">
    {children}
  </Box>
);

/** The search of a phone. It finds providers and Models, and it changes no Model Slot. */
function Results({
  q,
  vendors,
  onOpenProvider,
  onClear,
}: {
  q: string;
  vendors: VendorEntry[];
  onOpenProvider: (vendor: string) => void;
  onClear: () => void;
}) {
  const query = q.trim().toLowerCase();
  const hit = (text: string) => text.toLowerCase().includes(query);
  const found = vendors.flatMap((v) => [
    ...(hit(v.label) ? [{ v, title: v.label, description: modelsOn(v) }] : []),
    ...v.models
      .filter((m) => hit(`${m.id} ${modelLabel(m.id)}`))
      .map((m) => ({ v, title: modelLabel(m.id), description: `${v.label} · ${m.enabled ? "On" : "Off"}`, id: m.id })),
  ]);
  if (!found.length)
    return (
      <InlineEmpty title="No models match">
        <Button variant="outline" onClick={onClear}>
          Clear search
        </Button>
      </InlineEmpty>
    );
  return (
    <Rows>
      {found.slice(0, 50).map((r) => (
        <ProviderRow
          key={`${r.v.vendor}/${"id" in r ? r.id : ""}`}
          vendor={r.v}
          title={r.title}
          description={r.description}
          onOpen={() => onOpenProvider(r.v.vendor)}
        />
      ))}
    </Rows>
  );
}

/** Phone: the search and `+` below the page (Figma 10.03 M3). */
export function ModelsBar({ params, open }: Pick<SettingsPageProps, "params" | "open">) {
  return (
    <>
      <SearchField
        className="h-11"
        value={params["q"] ?? ""}
        onChange={(q) => open({ q }, { replace: true })}
        placeholder="Search models"
      />
      <Button
        variant="outline"
        size="icon"
        className="size-11 rounded-full"
        aria-label="Add provider"
        onClick={() => open({ add: "provider" })}
      >
        <Icon as={Plus} />
      </Button>
    </>
  );
}

export function ModelsPage({
  slot,
  q,
  onSlot,
  onClearSearch,
  onOpenProvider,
  onAddProvider,
  onOpenComputers,
}: {
  /** The card with the open picker. */
  slot: string | undefined;
  q: string;
  onSlot: (slot: ModelSlot | null) => void;
  onClearSearch: () => void;
  onOpenProvider: (vendor: string) => void;
  onAddProvider: () => void;
  onOpenComputers: () => void;
}) {
  const phone = useIsMobile();
  const computers = useComputers();
  const slotsQuery = useModelSlots();
  const vendorsQuery = useVendors();
  const setSlots = useSetModelSlots();

  if (slotsQuery.isPending || vendorsQuery.isPending) return <LoadingRows rows={5} />;
  if (slotsQuery.isError) return <ErrorState error={slotsQuery.error} onRetry={() => slotsQuery.refetch()} />;
  if (vendorsQuery.isError) return <ErrorState error={vendorsQuery.error} onRetry={() => vendorsQuery.refetch()} />;
  const slots = slotsQuery.data;
  const vendors = vendorsQuery.data;
  if (phone && q.trim())
    return <Results q={q} vendors={vendors} onOpenProvider={onOpenProvider} onClear={onClearSearch} />;

  const targets = [
    ...(computers.data?.desktops ?? []).map((d) => d.name + " · " + d.presence),
    ...(computers.data?.sandboxes ?? (computers.data ? [computers.data.computer] : [])).flatMap((b) =>
      b.computer ? ["Instabox · " + b.computer.name + " · " + b.status] : [],
    ),
  ];
  const change = (open: boolean, card: ModelSlot) => {
    setSlots.reset();
    onSlot(open ? card : null);
  };
  const cardClass = phone
    ? "h-auto w-full flex-row items-start justify-start gap-3 rounded-surface bg-card p-4 whitespace-normal shadow-solid-card"
    : "h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0 rounded-surface bg-card p-4 whitespace-normal shadow-solid-card";

  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-3">
        <SectionHeader title="What your Bots think with" />
        <Box className={phone ? "flex flex-col gap-3" : "flex flex-row items-stretch gap-3"}>
          {CARDS.map((card) => {
            const open = slot === card.slot;
            const body = <CardBody card={card} choice={slotChoice(card.slot, slots, card.empty)} phone={phone} />;
            const main = slots.main?.model.model;
            const empty = slots.agent && card.slot === "background" ? main && modelLabel(main) : card.empty;
            const picker = (
              <SlotPicker
                slot={card.slot}
                title={card.title}
                slots={slots}
                vendors={vendors}
                {...(empty ? { empty } : {})}
                phone={phone}
                pending={setSlots.isPending}
                error={setSlots.error}
                onChange={(next) => setSlots.mutate(next)}
                onAddProvider={onAddProvider}
                onOpenProvider={onOpenProvider}
              />
            );
            if (phone)
              return (
                <Box key={card.slot}>
                  <Button
                    variant="outline"
                    aria-haspopup="dialog"
                    className={cardClass}
                    onClick={() => change(true, card.slot)}
                  >
                    {body}
                  </Button>
                  <ActionDialog open={open} onOpenChange={(next) => change(next, card.slot)} title={card.title}>
                    {picker}
                  </ActionDialog>
                </Box>
              );
            // The cards have one width, so each `align` puts the picker below the full row.
            return (
              <Popover key={card.slot} open={open} onOpenChange={(next: boolean) => change(next, card.slot)}>
                <PopoverTrigger render={<Button variant="outline" className={cardClass} />}>{body}</PopoverTrigger>
                <PopoverContent
                  aria-label={card.title}
                  align={card.align}
                  sideOffset={8}
                  className="h-[488px] max-h-(--available-height) w-[600px] max-w-(--available-width) flex-row gap-0 overflow-hidden rounded-2xl p-0"
                >
                  {picker}
                </PopoverContent>
              </Popover>
            );
          })}
        </Box>
        {/* The picker shows its own error while it is open. */}
        {setSlots.error && !ModelSlot.safeParse(slot).success ? (
          <Text className="text-sm text-destructive">{errorMessage(setSlots.error)}</Text>
        ) : null}
      </Box>
      <Box className="flex flex-col gap-1">
        <SectionHeader
          title="Providers"
          action={
            phone || vendors.length === 0 ? undefined : (
              <Button
                variant="outline"
                size="icon"
                className="rounded-full"
                aria-label="Add provider"
                onClick={onAddProvider}
              >
                <Icon as={Plus} />
              </Button>
            )
          }
        />
        {vendors.length > 0 ? (
          <Rows>
            {vendors.map((v) => {
              const problem = providerProblem(v);
              const open = () => onOpenProvider(v.vendor);
              return (
                <ProviderRow
                  key={v.vendor}
                  vendor={v}
                  title={v.label}
                  description={
                    problem ? (
                      <Text as="span" className="text-destructive">
                        {problem.label}
                      </Text>
                    ) : (
                      modelsOn(v)
                    )
                  }
                  {...(problem ? { onFix: open } : {})}
                  onOpen={open}
                />
              );
            })}
          </Rows>
        ) : (
          <InlineEmpty title="No provider yet" description="Add a model provider with your own key.">
            <Button variant="outline" onClick={onAddProvider}>
              Add provider
            </Button>
          </InlineEmpty>
        )}
      </Box>
      <ListSection
        legend="Coding agents"
        items={[
          {
            id: "pair",
            title: computers.isPending
              ? "Checking Computers…"
              : computers.error
                ? "Cannot load Computers"
                : targets.length
                  ? "Computers and Sandboxes"
                  : "No Computer yet",
            description: targets.length ? targets.join(" • ") : "Pair a Computer or connect Instabox.",
            actions: (
              <Button variant="outline" size="sm" onClick={onOpenComputers}>
                Open Computers
              </Button>
            ),
          },
        ]}
      />
    </Box>
  );
}
