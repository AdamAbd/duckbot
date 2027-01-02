import { usePlatform, useModelCatalog, useModelSlots, useSetModelSlots, useVendors } from "@duckbot/data";
import {
  type AdvancedSlot,
  type CodingAgent,
  entryProvider,
  isAdvancedSlot,
  ModelSlot,
  sortProviderModels,
  type ModelCatalog,
  type VendorEntry,
} from "@duckbot/domain";
import { Box, Button, Icon, InlineEmpty, SectionHeader, Text, useIsMobile } from "@duckbot/ui";
import { Globe, Plus } from "lucide-react";
import { AdvancedModels } from "../advanced-models";
import { VENDOR_LOGOS, modelLabel, providerProblem, visibleModels } from "../catalog";
import { Logo, NotReady, SearchField, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { SlotCards } from "../slot-cards";
import { CodingAgents } from "./coding-agents";
import { ProviderRow, Rows } from "./model-rows";

/** `10 models on` */
function modelsOn(v: VendorEntry, catalog: ModelCatalog, web: boolean): string {
  const on = visibleModels(v, catalog).filter((m) => m.enabled).length;
  const label = on ? `${on} ${on === 1 ? "model" : "models"} on` : "No models on";
  return web && v.provider ? label + " · Custom" : label;
}

function VendorLogo({ vendor }: { vendor: VendorEntry }) {
  const web = usePlatform().kind === "web";
  if (web && vendor.provider) return <Icon as={Globe} className="size-5" />;
  return <Logo app={VENDOR_LOGOS[vendor.vendor] ?? null} name={vendor.label} size={20} />;
}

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
  const web = usePlatform().kind === "web";
  const catalog = useModelCatalog();
  const query = q.trim().toLowerCase();
  const hit = (text: string) => text.toLowerCase().includes(query);
  const found = vendors.flatMap((v) => [
    ...(hit(v.label) ? [{ v, title: v.label, description: modelsOn(v, catalog, web) }] : []),
    ...sortProviderModels(
      v.vendor,
      visibleModels(v, catalog).filter((m) => hit(`${m.id} ${modelLabel(m.id)}`)),
      { catalog, label: modelLabel },
    ).map((m) => ({ v, title: modelLabel(m.id), description: `${v.label} · ${m.enabled ? "On" : "Off"}`, id: m.id })),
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
          key={`${entryProvider(r.v)}/${"id" in r ? r.id : ""}`}
          logo={<VendorLogo vendor={r.v} />}
          title={r.title}
          description={r.description}
          onOpen={() => onOpenProvider(entryProvider(r.v))}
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
        className="h-11 rounded-full bg-track"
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
  advanced,
  onSlot,
  onAdvanced,
  onClearSearch,
  onOpenProvider,
  onAddProvider,
  onOpenAgent,
  onOpenComputers,
}: {
  /** The card with the open picker. */
  slot: string | undefined;
  q: string;
  /** The `Advanced` part is open. */
  advanced: boolean;
  onSlot: (slot: ModelSlot | AdvancedSlot | null) => void;
  onAdvanced: (open: boolean) => void;
  onClearSearch: () => void;
  onOpenProvider: (vendor: string) => void;
  onAddProvider: () => void;
  onOpenAgent: (agent: CodingAgent, computer: string) => void;
  onOpenComputers: () => void;
}) {
  const phone = useIsMobile();
  const slotsQuery = useModelSlots();
  const vendorsQuery = useVendors();
  const setSlots = useSetModelSlots();
  const web = usePlatform().kind === "web";
  const catalog = useModelCatalog();

  if (!slotsQuery.data || !vendorsQuery.data) return <NotReady queries={[slotsQuery, vendorsQuery]} rows={5} />;
  const slots = slotsQuery.data;
  const vendors = vendorsQuery.data;
  if (phone && q.trim())
    return <Results q={q} vendors={vendors} onOpenProvider={onOpenProvider} onClear={onClearSearch} />;

  const picker = {
    slots,
    vendors,
    pending: setSlots.isPending,
    error: setSlots.error,
    onChange: (edit: Parameters<typeof setSlots.mutate>[0]) => setSlots.mutate(edit),
    onAddProvider,
    onOpenProvider,
  };
  const openSlot = (next: ModelSlot | AdvancedSlot | null) => {
    setSlots.reset();
    onSlot(next);
  };
  const advancedSlot = isAdvancedSlot(slot) ? slot : null;

  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-3">
        <SectionHeader title="What your Bots think with" />
        <SlotCards {...picker} open={slot} onOpen={openSlot} />
        <AdvancedModels
          {...picker}
          open={advanced || advancedSlot !== null}
          onOpenChange={onAdvanced}
          slot={advancedSlot}
          onSlot={openSlot}
        />
        {/* The picker shows its own error while it is open. */}
        {setSlots.error && !advancedSlot && !ModelSlot.safeParse(slot).success ? (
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
              return (
                <ProviderRow
                  key={entryProvider(v)}
                  logo={<VendorLogo vendor={v} />}
                  title={v.label}
                  description={
                    problem ? (
                      <Text as="span" className="text-destructive">
                        {problem.label}
                      </Text>
                    ) : (
                      modelsOn(v, catalog, web)
                    )
                  }
                  broken={Boolean(problem)}
                  onOpen={() => onOpenProvider(entryProvider(v))}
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
      <CodingAgents onOpenAgent={onOpenAgent} onOpenComputers={onOpenComputers} />
    </Box>
  );
}
