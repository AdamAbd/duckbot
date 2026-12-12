import { useModelSlots, useSetModelSlots, useVendors } from "@duckbot/data";
import type { ModelSlot, ModelSlots, SlotAssignment, VendorEntry } from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Text } from "@duckbot/ui";
import { Plus } from "lucide-react";
import { VENDOR_LOGOS } from "../catalog";
import { EffortSelect, ModelPicker, NONE_VALUE } from "../model-picker";
import { Drill, ErrorState, Legend, LoadingRows, Logo, errorMessage } from "../parts";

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
  pending,
}: {
  row: (typeof SLOT_ROWS)[number];
  slots: ModelSlots;
  vendors: VendorEntry[];
  onChange: (slot: ModelSlot, value: SlotAssignment | null) => void;
  pending: boolean;
}) {
  const value = slots[row.slot];
  return (
    <Text as="span" className="flex items-center gap-2">
      <ModelPicker
        label={row.title}
        value={value?.model ?? null}
        vendors={vendors}
        disabled={pending}
        emptyOption={row.empty ? { value: NONE_VALUE, label: row.empty } : undefined}
        onChange={(model) => onChange(row.slot, model ? { model, effort: value?.effort ?? "medium" } : null)}
      />
      {value ? (
        <EffortSelect
          label={`${row.title} effort`}
          value={value.effort}
          disabled={pending}
          onChange={(effort) => onChange(row.slot, { ...value, effort })}
        />
      ) : null}
    </Text>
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
  const slotsQuery = useModelSlots();
  const vendorsQuery = useVendors();
  const setSlots = useSetModelSlots();

  if (slotsQuery.isPending || vendorsQuery.isPending) return <LoadingRows rows={5} />;
  if (slotsQuery.isError) return <ErrorState error={slotsQuery.error} onRetry={() => void slotsQuery.refetch()} />;
  if (vendorsQuery.isError)
    return <ErrorState error={vendorsQuery.error} onRetry={() => void vendorsQuery.refetch()} />;
  const slots = slotsQuery.data;
  const vendors = vendorsQuery.data;

  const change = (slot: ModelSlot, value: SlotAssignment | null) => setSlots.mutate({ ...slots, [slot]: value });

  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-1.5">
        <ListSection
          items={SLOT_ROWS.map((row) => ({
            id: row.slot,
            title: row.title,
            description: row.description,
            actions: (
              <SlotControls row={row} slots={slots} vendors={vendors} onChange={change} pending={setSlots.isPending} />
            ),
          }))}
        />
        {setSlots.error ? <Text className="text-sm text-destructive">{errorMessage(setSlots.error)}</Text> : null}
        {vendors.length === 0 ? (
          <Text className="text-sm text-muted-foreground">Add a provider and its key first.</Text>
        ) : null}
      </Box>
      <Box className="flex flex-col gap-3">
        <Legend
          action={
            <Button variant="ghost" size="sm" onClick={onAddProvider}>
              <Icon as={Plus} />
              Add provider
            </Button>
          }
        >
          Providers
        </Legend>
        {vendors.length > 0 ? (
          <ListSection
            items={vendors.map((v) => {
              const status = vendorStatus(v);
              return {
                id: v.vendor,
                media: <Logo app={VENDOR_LOGOS[v.vendor] ?? null} name={v.label} />,
                title: v.label,
                actions: <Drill tone={status.tone}>{status.text}</Drill>,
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
                description: "Add Anthropic, OpenAI, Google or OpenRouter with your own key.",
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
            title: "No Desktop yet",
            description: "Pair a Desktop to use Claude Code and Codex.",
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
