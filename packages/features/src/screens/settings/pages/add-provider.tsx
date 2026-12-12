import { KeyDialog } from "../key-guide";
import { useAddVendor, useVendors } from "@duckbot/data";
import { CloudflareAccountId, workersAIBaseURL, type ModelVendor } from "@duckbot/domain";
import { Box, Button, Input, ListSection, Text } from "@duckbot/ui";
import { useState } from "react";
import { ADDABLE_VENDORS, VENDOR_BLURBS, VENDOR_LOGOS, VENDOR_STARTER_MODELS, vendorLabel } from "../catalog";
import { ErrorState, LoadingRows, Logo, SecretInput, errorMessage } from "../parts";
import { useSaveModelKey } from "./provider";

function KeyForm({ vendor, exists, onDone }: { vendor: ModelVendor; exists: boolean; onDone: () => void }) {
  const add = useAddVendor();
  const key = useSaveModelKey(vendor);
  const [account, setAccount] = useState("");
  const cloudflare = vendor === "workers-ai" && !exists;
  const valid = CloudflareAccountId.safeParse(account).success;
  return (
    <>
      {cloudflare ? (
        <Input
          aria-label="Cloudflare account ID"
          placeholder="Cloudflare account ID (32 characters)"
          value={account}
          onChange={(e: { target: { value: string } }) => setAccount(e.target.value.trim().toLowerCase())}
        />
      ) : null}
      <SecretInput
        label={`${vendorLabel(vendor)} key`}
        autoFocus={!cloudflare}
        onCancel={onDone}
        blocked={cloudflare && !valid}
        pending={add.isPending || key.pending}
        placeholder={cloudflare ? "Paste API token" : "Paste API key"}
        error={
          cloudflare && account && !valid
            ? "Enter the 32-character hexadecimal account ID."
            : add.error
              ? errorMessage(add.error)
              : key.error
        }
        onSubmit={(value) => {
          // The vendor row first (if new), then the key straight into Vault.
          void (async () => {
            if (!exists)
              await add.mutateAsync({
                vendor,
                ...(cloudflare ? { baseUrl: workersAIBaseURL(account) } : {}),
                models: VENDOR_STARTER_MODELS[vendor],
              });
            await key.saveAsync(value);
            onDone();
          })().catch(() => undefined);
        }}
      />
    </>
  );
}

export function AddProviderPage() {
  const vendors = useVendors();
  const [open, setOpen] = useState<ModelVendor | null>(null);

  if (vendors.isPending) return <LoadingRows rows={4} />;
  if (vendors.isError) return <ErrorState error={vendors.error} onRetry={() => void vendors.refetch()} />;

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
      {open ? (
        <KeyDialog service={open} onClose={() => setOpen(null)}>
          <KeyForm
            key={open}
            vendor={open}
            exists={vendors.data.some((v) => v.vendor === open)}
            onDone={() => setOpen(null)}
          />
        </KeyDialog>
      ) : null}
    </Box>
  );
}
