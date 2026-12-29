import { KeyDialog } from "../key-guide";
import { useAddVendor, useModelCatalog, useVendors } from "@duckbot/data";
import { ACCOUNT_ID_ERROR, CloudflareAccountId, workersAIBaseURL, type ModelVendor } from "@duckbot/domain";
import { Box, Button, Icon, ListSection, Text } from "@duckbot/ui";
import { Server } from "lucide-react";
import { useState } from "react";
import {
  ADDABLE_VENDORS,
  VENDOR_BLURBS,
  VENDOR_LOGOS,
  VENDOR_STARTER_MODELS,
  lastingModels,
  vendorLabel,
} from "../catalog";
import { ConnectDialog } from "../custom-provider";
import { Logo, NotReady, TextField, errorMessage } from "../parts";
import { useSaveModelKey } from "./provider";

function KeyForm({ vendor, exists, onDone }: { vendor: ModelVendor; exists: boolean; onDone: () => void }) {
  const add = useAddVendor();
  const catalog = useModelCatalog();
  const key = useSaveModelKey(vendor);
  const [account, setAccount] = useState("");
  const cloudflare = vendor === "workers-ai" && !exists;
  const valid = CloudflareAccountId.safeParse(account).success;
  const pending = add.isPending || key.pending;
  return (
    <KeyDialog
      service={vendor}
      onClose={onDone}
      label={`${vendorLabel(vendor)} key`}
      placeholder={cloudflare ? "Paste API token" : "Paste API key"}
      blocked={cloudflare && !valid}
      unsaved={cloudflare && account !== ""}
      pending={pending}
      error={add.error ? errorMessage(add.error) : key.error}
      onSubmit={(value) => {
        // The vendor row first (if new), then the key straight into Vault.
        void (async () => {
          if (!exists)
            await add.mutateAsync({
              vendor,
              ...(cloudflare ? { baseUrl: workersAIBaseURL(account) } : {}),
              models: lastingModels(vendor, VENDOR_STARTER_MODELS[vendor], catalog),
            });
          await key.saveAsync(value);
          onDone();
        })().catch(() => undefined);
      }}
    >
      {cloudflare ? (
        <TextField
          id="cloudflare-account"
          autoFocus
          label="Cloudflare account ID"
          placeholder="32 characters"
          value={account}
          error={account && !valid ? ACCOUNT_ID_ERROR : null}
          onChange={(value) => setAccount(value.trim().toLowerCase())}
        />
      ) : null}
    </KeyDialog>
  );
}

export function AddProviderPage({
  custom = false,
  onCustom,
  onAdded,
}: {
  /** `Add your own provider` is open. */
  custom?: boolean;
  onCustom: (open: boolean) => void;
  onAdded: (provider: string) => void;
}) {
  const vendors = useVendors();
  const [open, setOpen] = useState<ModelVendor | null>(null);

  if (!vendors.data) return <NotReady queries={[vendors]} rows={4} />;

  return (
    <Box className="flex flex-col gap-3">
      <ListSection
        legend="Providers"
        items={ADDABLE_VENDORS.map((vendor) => {
          const entry = vendors.data.find((v) => v.vendor === vendor);
          const label = vendorLabel(vendor);
          const broken = entry && !entry.hasKey;
          return {
            id: vendor,
            media: <Logo app={VENDOR_LOGOS[vendor] ?? null} name={label} />,
            title: label,
            description: broken ? (
              <Text as="span" className="text-destructive">
                {VENDOR_BLURBS[vendor]} · key missing
              </Text>
            ) : entry ? (
              `${VENDOR_BLURBS[vendor]} · added`
            ) : (
              VENDOR_BLURBS[vendor]
            ),
            actions:
              entry && entry.hasKey ? (
                <Text as="span" className="text-muted-foreground">
                  Added
                </Text>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${broken ? "Add key for" : "Add"} ${label}`}
                  onClick={() => setOpen(open === vendor ? null : vendor)}
                >
                  {broken ? "Add key" : "Add"}
                </Button>
              ),
          };
        })}
      />
      <ListSection
        legend="Your own"
        items={[
          {
            id: "custom",
            media: <Icon as={Server} className="size-4" />,
            title: "Custom provider",
            description: "Your own server",
            actions: (
              <Button variant="outline" size="sm" aria-label="Add Custom provider" onClick={() => onCustom(true)}>
                Add
              </Button>
            ),
          },
        ]}
      />
      {custom ? <ConnectDialog onClose={() => onCustom(false)} onSaved={onAdded} /> : null}
      {open ? (
        <KeyForm
          key={open}
          vendor={open}
          exists={vendors.data.some((v) => v.vendor === open)}
          onDone={() => setOpen(null)}
        />
      ) : null}
    </Box>
  );
}
