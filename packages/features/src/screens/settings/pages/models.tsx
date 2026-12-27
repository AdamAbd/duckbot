import { useComputers, useModelSlots, useSetModelSlots, useVendors } from "@duckbot/data";
import type { CodingAgent, ModelSlot, ModelSlots, SlotAssignment, VendorEntry } from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Text, SectionHeader } from "@duckbot/ui";
import { Plus } from "lucide-react";
import { VENDOR_LOGOS } from "../catalog";
import { CodexControls, ClaudeControls, EffortSelect, ModelPicker, NONE_VALUE } from "../model-picker";
import { ErrorState, LoadingRows, Logo, errorMessage } from "../parts";

const SLOT_ROWS: { slot: ModelSlot; title: string; description: string; empty?: string }[] = [
  { slot: "main", title: "Main model", description: "Every Bot uses it unless it picks its own" },
  {
    slot: "background",
    title: "Background model",
    description: "Titles, summaries and Heartbeats",
    empty: "Same as main",
  },
  { slot: "backup", title: "Backup model", description: "Takes over when the main model fails", empty: "None" },
];

/** `3 of 4 on`, or a red `Key missing`. */
export function vendorStatus(v: VendorEntry): { text: string; tone?: "destructive" } {
  if (!v.hasKey) return { text: "Key missing", tone: "destructive" };
  const on = v.models.filter((m) => m.enabled).length;
  return { text: v.models.length > 0 ? `${on} of ${v.models.length} on` : "No models yet" };
}

function SlotControls({
  row,
  slots,
  vendors,
  onChange,
  onAgent,
  pending,
}: {
  row: (typeof SLOT_ROWS)[number];
  slots: ModelSlots;
  vendors: VendorEntry[];
  onAgent: (agent: CodingAgent) => void;
  onChange: (slot: ModelSlot, value: SlotAssignment | null) => void;
  pending: boolean;
}) {
  const value = slots[row.slot];
  return (
    <Box className="flex flex-row flex-wrap items-center gap-2">
      <ModelPicker
        label={row.title}
        agent={row.slot === "main" ? slots.agent : undefined}
        onAgent={row.slot === "main" ? onAgent : undefined}
        value={value?.model ?? null}
        vendors={vendors}
        disabled={pending}
        emptyOption={row.empty ? { value: NONE_VALUE, label: row.empty } : undefined}
        onChange={(model) => onChange(row.slot, model ? { model, effort: value?.effort ?? "medium" } : null)}
      />
      {value && !(row.slot === "main" && slots.agent) ? (
        <EffortSelect
          label={`${row.title} effort`}
          value={value.effort}
          disabled={pending}
          onChange={(effort) => onChange(row.slot, { ...value, effort })}
        />
      ) : null}
    </Box>
  );
}

export function ModelsPage({
  onOpenProvider,
  onAddProvider,
  onOpenComputers,
}: {
  onOpenProvider: (vendor: string) => void;
  onAddProvider: () => void;
  onOpenComputers: () => void;
}) {
  const computers = useComputers();
  const slotsQuery = useModelSlots();
  const vendorsQuery = useVendors();
  const setSlots = useSetModelSlots();

  if (slotsQuery.isPending || vendorsQuery.isPending) return <LoadingRows rows={5} />;
  if (slotsQuery.isError) return <ErrorState error={slotsQuery.error} onRetry={() => slotsQuery.refetch()} />;
  if (vendorsQuery.isError) return <ErrorState error={vendorsQuery.error} onRetry={() => vendorsQuery.refetch()} />;
  const slots = slotsQuery.data;
  const vendors = vendorsQuery.data;

  const change = (slot: ModelSlot, value: SlotAssignment | null) =>
    setSlots.mutate({ ...slots, ...(slot === "main" ? { agent: undefined, claude: undefined } : {}), [slot]: value });
  const targets = [
    ...(computers.data?.desktops ?? []).map((d) => d.name + " · " + d.presence),
    ...(computers.data?.sandboxes ?? (computers.data ? [computers.data.computer] : [])).flatMap((b) =>
      b.computer ? ["Instabox · " + b.computer.name + " · " + b.status] : [],
    ),
  ];

  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-1.5">
        <ListSection
          items={SLOT_ROWS.map((row) => ({
            id: row.slot,
            stackActionsOnMobile: true,
            title: row.title,
            description:
              slots.agent && row.slot === "main"
                ? "Direct chat only. Each Bot needs a Computer and permission to run code."
                : row.description,
            actions: (
              <SlotControls
                onAgent={(agent) =>
                  setSlots.mutate({
                    ...slots,
                    agent,
                    claude: agent === "claude-code" ? { model: "sonnet", effort: "medium" } : undefined,
                  })
                }
                row={
                  row.slot === "background" && slots.agent
                    ? { ...row, empty: slots.main?.model.model ?? "Choose BYOK" }
                    : row
                }
                slots={slots}
                vendors={vendors}
                onChange={change}
                pending={setSlots.isPending}
              />
            ),
          }))}
        />
        {slots.agent === "codex" ? (
          <CodexControls
            value={slots.codex}
            disabled={setSlots.isPending}
            onChange={(codex) => setSlots.mutate({ ...slots, codex })}
          />
        ) : null}
        {slots.agent === "claude-code" ? (
          <ClaudeControls
            value={slots.claude}
            disabled={setSlots.isPending}
            onChange={(claude) => setSlots.mutate({ ...slots, claude })}
          />
        ) : null}
        {setSlots.error ? <Text className="text-sm text-destructive">{errorMessage(setSlots.error)}</Text> : null}
        {vendors.length === 0 ? (
          <Text className="text-sm text-muted-foreground">Add a provider and its key first.</Text>
        ) : null}
      </Box>
      <Box className="flex flex-col gap-3">
        <SectionHeader
          title="Providers"
          action={
            <Button variant="ghost" size="sm" onClick={onAddProvider}>
              <Icon as={Plus} />
              Add provider
            </Button>
          }
        />
        {vendors.length > 0 ? (
          <ListSection
            items={vendors.map((v) => {
              const status = vendorStatus(v);
              return {
                id: v.vendor,
                media: <Logo app={VENDOR_LOGOS[v.vendor] ?? null} name={v.label} />,
                title: v.label,
                value: status.text,
                valueTone: status.tone,
                chevron: true,
                onSelect: () => onOpenProvider(v.vendor),
              };
            })}
          />
        ) : (
          <ListSection
            items={[
              {
                id: "none",
                title: "No providers yet",
                description: "Add a model provider with your own key.",
                actions: (
                  <Button variant="outline" size="sm" onClick={onAddProvider}>
                    Add provider
                  </Button>
                ),
              },
            ]}
          />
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
