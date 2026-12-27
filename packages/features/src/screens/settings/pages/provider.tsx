import { KeyDialog } from "../key-guide";
import { queryKeys, useModelSlots, useRemoveVendor, useSaveSecret, useUpdateVendor, useVendors } from "@duckbot/data";
import {
  canonicalModelId,
  MODEL_KEY_BINDINGS,
  MODEL_KEY_NAMES,
  type ModelVendor,
  type VendorEntry,
} from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  ListSection,
  Switch,
  Text,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, KeyRound } from "lucide-react";
import { useState } from "react";
import { SUGGESTED_MODELS, MODEL_LOGOS, modelLabel, modelNote } from "../catalog";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingRows,
  Logo,
  SearchField,
  SecretInput,
  errorMessage,
} from "../parts";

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

export function ProviderPage({ vendor, onRemoved }: { vendor: string; onRemoved: () => void }) {
  const vendors = useVendors();
  const slots = useModelSlots();
  const update = useUpdateVendor();
  const remove = useRemoveVendor();
  const qc = useQueryClient();
  const [fallback, setFallback] = useState(false);
  const [q, setQ] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const entry = vendors.data?.find((v) => v.vendor === vendor);
  const key = useSaveModelKey((entry?.vendor ?? "openai") as ModelVendor);

  if (vendors.isPending) return <LoadingRows rows={4} />;
  if (vendors.isError) return <ErrorState error={vendors.error} onRetry={() => void vendors.refetch()} />;
  if (!entry)
    return (
      <EmptyState title="This provider is not added" description="Go back and add it first.">
        <Button variant="outline" onClick={onRemoved}>
          Back to Models
        </Button>
      </EmptyState>
    );

  const mainModel = slots.data?.main?.model.vendor === entry.vendor ? slots.data.main.model.model : null;
  const query = q.trim().toLowerCase();
  const candidate = canonicalModelId(entry.vendor, q);
  const known = new Set(entry.models.map((m) => canonicalModelId(entry.vendor, m.id).toLowerCase()));
  const suggestions = fallback
    ? (SUGGESTED_MODELS[entry.vendor] ?? [])
        .filter((id) => !known.has(id.toLowerCase()))
        .map((id) => ({ id, enabled: false }))
    : [];
  const catalog = [...entry.models, ...suggestions];
  const shown = catalog.filter(
    (m) =>
      !query ||
      canonicalModelId(entry.vendor, m.id).toLowerCase() === candidate.toLowerCase() ||
      `${m.id} ${modelLabel(m.id)}`.toLowerCase().includes(query),
  );
  const valid =
    candidate.length <= 200 &&
    !/\s/.test(candidate) &&
    (entry.vendor !== "workers-ai" || /^@[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(candidate));
  const canAdd =
    query.length > 1 &&
    valid &&
    !catalog.some((m) => canonicalModelId(entry.vendor, m.id).toLowerCase() === candidate.toLowerCase());

  // Harmless toggle: optimistic, rolled back on error.
  const setModels = (models: VendorEntry["models"]) => {
    const previous = qc.getQueryData<VendorEntry[]>(queryKeys.vendors);
    qc.setQueryData<VendorEntry[]>(queryKeys.vendors, (list) =>
      list?.map((v) => (v.vendor === entry.vendor ? { ...v, models } : v)),
    );
    update.mutate({ vendor: entry.vendor, models }, { onError: () => qc.setQueryData(queryKeys.vendors, previous) });
  };

  const logo = <Logo app={MODEL_LOGOS[entry.vendor] ?? null} name={entry.label} />;
  return (
    <Box className="flex flex-col gap-4">
      {entry.hasKey && entry.vendor !== "openai-compatible" ? (
        <Box className="flex flex-row items-center justify-between gap-2">
          <Text className="text-sm text-muted-foreground">
            {fallback
              ? suggestions.length
                ? "Live list unavailable. Suggested models still require provider access."
                : "Live list unavailable. There are no additional suggestions."
              : "New models start off. Access depends on your provider."}
          </Text>
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            loading={update.isPending && Boolean(update.variables?.refresh)}
            loadingLabel="Refreshing…"
            onClick={() =>
              update.mutate(
                { vendor: entry.vendor, refresh: true },
                { onSuccess: () => setFallback(false), onError: () => setFallback(true) },
              )
            }
          >
            Refresh models
          </Button>
        </Box>
      ) : null}
      <SearchField
        value={q}
        onChange={setQ}
        placeholder="Search models"
        count={
          query
            ? `${shown.length} ${shown.length === 1 ? "result" : "results"}`
            : `${catalog.length} ${catalog.length === 1 ? "model" : "models"}`
        }
      />
      {shown.length > 0 ? (
        <ListSection
          items={shown.map((m) => {
            const isMain = m.id === mainModel;
            return {
              id: m.id,
              media: logo,
              title: modelLabel(m.id),
              description: isMain ? "Main model · Always on" : suggestions.includes(m) ? m.id : modelNote(m.id),
              actions: (
                <Switch
                  aria-label={modelLabel(m.id)}
                  checked={m.enabled || isMain}
                  disabled={isMain || update.isPending}
                  onCheckedChange={(on: boolean) =>
                    setModels(
                      suggestions.includes(m)
                        ? [...entry.models, { ...m, enabled: on }]
                        : entry.models.map((x) => (x.id === m.id ? { ...x, enabled: on } : x)),
                    )
                  }
                />
              ),
            };
          })}
        />
      ) : null}
      {query && !valid && !shown.length ? (
        <Text className="text-sm text-muted-foreground">
          {entry.vendor === "workers-ai"
            ? canonicalModelId("openai", q) === "gpt-6-luna"
              ? "Choose OpenAI for GPT-6 Luna. Workers AI requires a Cloudflare catalog ID."
              : "Enter a Cloudflare model ID such as @cf/deepseek-ai/deepseek-v4.1-flash-1017."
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
                    setModels([...entry.models, { id: candidate, enabled: true }]);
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
      {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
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
                {!entry.hasKey ? (
                  <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
                    Add key
                  </Button>
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${entry.label} key options`}>
                      <Icon as={Ellipsis} />
                    </Button>
                  </DropdownMenuTrigger>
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
      {replacing ? (
        <KeyDialog service={entry.vendor} onClose={() => setReplacing(false)} locked={key.pending}>
          <SecretInput
            label={`${entry.label} key`}
            autoFocus={replacing}
            onCancel={() => setReplacing(false)}
            pending={key.pending}
            error={key.error}
            onSubmit={(value) => {
              void key
                .saveAsync(value)
                .then(() => setReplacing(false))
                .catch(() => undefined);
            }}
          />
        </KeyDialog>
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
          remove.mutate(entry.vendor, {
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
