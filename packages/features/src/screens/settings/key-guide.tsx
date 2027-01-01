import { usePlatform } from "@duckbot/data";
import type { ModelVendor } from "@duckbot/domain";
import { Box, Button, Icon, Text, AppLogo, ComposioIllustration } from "@duckbot/ui";
import { ExternalLink } from "lucide-react";
import { useState, type ReactNode } from "react";
import { VENDOR_LOGOS, vendorLabel } from "./catalog";
import { MaskedField, useMaskedValue } from "./parts";
import { FormDialog } from "./unsaved";

type KnownService = ModelVendor | "composio" | "instabox" | "infisical";
/** An App of the catalog has its page there. */
type Service = KnownService | { name: string; page: string };
const guides: Record<KnownService, [string, string, string, string]> = {
  openai: [
    "https://platform.openai.com/api-keys",
    "Select your OpenAI project.",
    "Create a secret key. Allow model listing and model requests.",
    "Copy the key now. Paste it into Duck Bot.",
  ],
  anthropic: [
    "https://console.anthropic.com/settings/keys",
    "Select your Anthropic workspace.",
    "Select Create Key and give it a name.",
    "Copy the key and paste it into Duck Bot.",
  ],
  google: [
    "https://aistudio.google.com/apikey",
    "Open API keys in Google AI Studio.",
    "Select Create API key and choose a project.",
    "Copy the Gemini key and paste it into Duck Bot.",
  ],
  openrouter: [
    "https://openrouter.ai/settings/keys",
    "Open Keys in OpenRouter settings.",
    "Create a key and set a spending limit.",
    "Copy the key and paste it into Duck Bot.",
  ],
  "workers-ai": [
    "https://dash.cloudflare.com/?to=/:account/ai/workers-ai",
    "Select your Cloudflare account and open Workers AI.",
    "Select Use REST API and copy the account ID.",
    "Select Create API Token. Copy the token and paste it below.",
  ],
  "vercel-ai-gateway": [
    "https://vercel.com/d?to=%2F%5Bteam%5D%2F~%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
    "Select your Vercel team.",
    "Open AI Gateway and select API Keys.",
    "Create a gateway key and paste it into Duck Bot.",
  ],
  "openai-compatible": [
    "",
    "Open your provider dashboard.",
    "Create an API key for chat requests.",
    "Copy the key and paste it into Duck Bot.",
  ],
  elevenlabs: [
    "https://elevenlabs.io/app/api/api-keys",
    "Open API Keys in ElevenLabs.",
    "Create a key. Allow Text to Speech, and read access to Voices and Models.",
    "Copy the key and paste it into Duck Bot.",
  ],
  composio: [
    "https://dashboard.composio.dev",
    "Select your Composio project.",
    "Open Settings and select API Keys.",
    "Create a project API key and paste it below.",
  ],
  instabox: [
    "https://dashboard.instabox.sh/dashboard/api-keys",
    "Sign in to Instabox.",
    "Open API Keys and create a key for Duck Bot.",
    "Copy the key and paste it below.",
  ],
  infisical: [
    "https://app.infisical.com",
    "Create a Machine Identity with Universal Auth.",
    "Grant it access to your project and environment.",
    "Copy the project ID, client ID and client secret.",
  ],
};
function serviceName(service: Service) {
  if (typeof service === "object") return service.name;
  if (service === "composio" || service === "instabox" || service === "infisical")
    return service[0]!.toUpperCase() + service.slice(1);
  return vendorLabel(service);
}
export function KeyGuide({ service }: { service: Service }) {
  const platform = usePlatform();
  const [url, ...steps] =
    typeof service === "object"
      ? [service.page, `Sign in to ${service.name}.`, "Create a key for Duck Bot.", "Copy the key and paste it below."]
      : guides[service];
  return (
    <Box className="flex flex-col gap-2">
      {steps.map((step, i) => (
        <Box key={step} className="flex flex-row items-start gap-2">
          <Text className="size-5 rounded-full bg-muted text-center text-xs leading-5 text-muted-foreground">
            {i + 1}
          </Text>
          <Text className="flex-1 text-sm leading-5">{step}</Text>
        </Box>
      ))}
      {url ? (
        <Button size="sm" variant="link" className="self-start" onClick={() => void platform.openExternal(url)}>
          {`Open ${service === "workers-ai" ? "Cloudflare" : serviceName(service)}`}
          <Icon as={ExternalLink} className="size-3.5" />
        </Button>
      ) : null}
    </Box>
  );
}
/** How to get a key. With `onSubmit`, it also has the field that saves the key in Vault. */
export function KeyDialog({
  service,
  onClose,
  title = `Connect ${serviceName(service)}`,
  description = "Duck Bot saves your key in Vault. Bots never see it.",
  submitLabel = "Save",
  submittingLabel = "Saving…",
  label = "",
  showComposioGuide = false,
  placeholder = "Paste key",
  pending = false,
  blocked = false,
  unsaved = false,
  error,
  onSubmit,
  children,
}: {
  service: Service;
  onClose: () => void;
  title?: string;
  description?: string;
  submitLabel?: string;
  /** While the server tests and saves the key. */
  submittingLabel?: string;
  /** Label of the key field. */
  label?: string;
  showComposioGuide?: boolean;
  placeholder?: string;
  pending?: boolean;
  /** Another field is not valid. */
  blocked?: boolean;
  /** The User changed another field. */
  unsaved?: boolean;
  error?: string | null;
  onSubmit?: (value: string) => void;
  /** Fields before the key. The first one gets the focus. */
  children?: ReactNode;
}) {
  const platform = usePlatform();
  const gate = service === "composio" && !!onSubmit && showComposioGuide;
  const masked = useMaskedValue();
  const logo =
    typeof service === "object" || service === "composio" || service === "instabox" || service === "infisical"
      ? null
      : VENDOR_LOGOS[service];
  const submit = () => {
    if (pending || blocked) return;
    const value = masked.take();
    if (value) onSubmit?.(value);
  };
  return (
    <FormDialog
      unsaved={unsaved || masked.typed}
      onClose={onClose}
      media={logo ? <AppLogo app={logo} /> : null}
      title={title}
      description={description}
      {...(gate
        ? {
            wide: platform.kind === "web",
            illustration: <ComposioIllustration />,
            secondaryAction: null,
            footerLink: (
              <Button
                variant="ghost"
                className="h-9 w-full"
                disabled={pending}
                onClick={() => void platform.openExternal(guides.composio[0])}
              >
                Get a key from Composio
                <Icon as={ExternalLink} className="size-4" />
              </Button>
            ),
          }
        : {})}
      {...(onSubmit
        ? {
            primaryAction: {
              label: submitLabel,
              disabled: blocked || !masked.ready,
              loading: pending,
              loadingLabel: submittingLabel,
              onAction: submit,
            },
          }
        : { secondaryAction: { label: "Done", onAction: onClose } })}
    >
      {gate ? null : <KeyGuide service={service} />}
      {children}
      {onSubmit ? (
        <MaskedField
          id="service-key"
          label={label}
          placeholder={placeholder}
          keyIcon={gate}
          autoFocus={!gate && !children}
          masked={masked}
          disabled={pending}
          error={error ?? null}
          onEnter={submit}
        />
      ) : null}
      {gate && (!error || platform.kind !== "web") ? (
        <Text className="-mt-2 text-muted-foreground">The key goes to the Vault. Bots never see it.</Text>
      ) : null}
    </FormDialog>
  );
}
export function KeyHelp({ service }: { service: Service }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="link" size="sm" onClick={() => setOpen(true)}>
        Get a key for {serviceName(service)}
      </Button>
      {open ? <KeyDialog service={service} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
