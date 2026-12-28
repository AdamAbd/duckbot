import { KeyGuide } from "../key-guide";
import {
  useConnectInfisical,
  useDeleteSecret,
  useDisconnectInfisical,
  useSaveSecret,
  useSecrets,
  useSetVaultDefault,
  useVaultStatus,
} from "@duckbot/data";
import {
  INSTABOX_DEFAULT_API,
  instaboxSecret,
  SandboxAccount,
  InfisicalConfigInput,
  SecretBinding,
  SecretName,
  type SecretMetadata,
} from "@duckbot/domain";
import {
  ActionDialog,
  AppLogo,
  Box,
  Button,
  Catalog,
  CatalogCard,
  CatalogSection,
  ChoiceSection,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Icon,
  InlineEmpty,
  Input,
  Text,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { ChevronRight, KeyRound, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { listNames } from "../../list-names";
import { VENDOR_LOGOS, lastUse, secretKindLabel, secretLabel } from "../catalog";
import { ConfirmDialog, ErrorState, MaskedField, errorMessage, useMaskedValue } from "../parts";

/** Non-secret fields of `Add secret`. The value field is uncontrolled (never in form state). */
export const AddSecretSchema = z.object({
  name: SecretName,
  host: SecretBinding.shape.host,
});

/** Non-secret fields of the Infisical connection. The client secret is uncontrolled. */
export const InfisicalFormSchema = z.object({
  siteUrl: InfisicalConfigInput.shape.siteUrl,
  clientId: InfisicalConfigInput.shape.clientId,
  projectId: InfisicalConfigInput.shape.projectId,
  environment: z.string().min(1).max(64),
  secretPath: z.string().min(1).max(200),
});

function TextField({
  id,
  label,
  value,
  placeholder,
  invalid,
  hint,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  invalid?: boolean;
  hint?: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        onChange={(e: { target: { value: string } }) => onChange(e.target.value)}
        onBlur={onBlur}
      />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  );
}

export function InstaboxKeyDialog({ onClose, account = "PRIMARY" }: { onClose: () => void; account?: string }) {
  const [label, setLabel] = useState(account);
  const keys = useSecrets();
  const invalid =
    !SandboxAccount.safeParse(label).success ||
    (!account && (label === "PRIMARY" || !keys.data || keys.data.some((k) => k.name === instaboxSecret(label))));
  const save = useSaveSecret();
  const masked = useMaskedValue();
  function submit() {
    if (save.isPending || invalid) return;
    const value = masked.take();
    if (!value) return;
    save.mutate(
      {
        name: instaboxSecret(label),
        kind: "instabox-key",
        vendor: null,
        binding: { host: new URL(INSTABOX_DEFAULT_API).host, header: "x-api-key", scheme: "" },
        value,
      },
      { onSuccess: onClose },
    );
  }
  return (
    <ActionDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title="Connect Instabox"
      description="Duck Bot saves your key in Vault and sends it only to api.instabox.sh."
      error={save.error ? errorMessage(save.error) : null}
      primaryAction={{
        label: "Save key",
        disabled: invalid || !masked.ready,
        loading: save.isPending,
        loadingLabel: "Saving…",
        onAction: submit,
      }}
    >
      <KeyGuide service="instabox" />
      {!account ? (
        <>
          <Input
            aria-label="Account name"
            placeholder="Account name"
            value={label}
            onChange={(e: { target: { value: string } }) => setLabel(e.target.value.toUpperCase())}
          />
          <Text className="text-sm text-muted-foreground">
            {label && invalid
              ? "Choose a unique account name. Use up to 32 letters, numbers or underscores."
              : "Use a separate key for each account."}
          </Text>
        </>
      ) : null}
      <MaskedField id="instabox-key" label="Instabox API key" masked={masked} onEnter={submit} />
    </ActionDialog>
  );
}

function AddSecretDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveSecret();
  const masked = useMaskedValue();
  const form = useForm({
    defaultValues: { name: "", host: "" },
    validators: { onChange: AddSecretSchema },
    onSubmit: async ({ value, formApi }) => {
      const secret = masked.take();
      if (secret === null) return;
      await save.mutateAsync({
        name: value.name,
        kind: "tool",
        vendor: null,
        binding: { host: value.host.trim().toLowerCase(), header: "authorization", scheme: "Bearer " },
        value: secret,
      });
      formApi.reset();
      onOpenChange(false);
    },
  });
  const submit = () => {
    if (form.state.isSubmitting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  };
  return (
    <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting, s.isDirty] as const}>
      {([can, submitting, dirty]) => (
        <ActionDialog
          open={open}
          onOpenChange={onOpenChange}
          title="Add secret"
          description="Bots use it by name. It is sent only to the site you name."
          error={save.error ? errorMessage(save.error) : null}
          primaryAction={{
            label: "Save",
            disabled: !can || !dirty || !masked.ready,
            loading: submitting,
            loadingLabel: "Saving…",
            onAction: submit,
          }}
        >
          <form.Field name="name">
            {(f) => (
              <TextField
                id="secret-name"
                label="Name"
                placeholder="LINEAR_TOKEN"
                value={f.state.value}
                invalid={f.state.meta.isTouched && f.state.meta.errors.length > 0}
                hint="Capital letters, digits and _"
                onChange={(v) => f.handleChange(v.toUpperCase())}
                onBlur={f.handleBlur}
              />
            )}
          </form.Field>
          <form.Field name="host">
            {(f) => (
              <TextField
                id="secret-host"
                label="Site"
                placeholder="mcp.linear.app"
                value={f.state.value}
                invalid={f.state.meta.isTouched && f.state.meta.errors.length > 0}
                hint="Sent as a Bearer header to this site only"
                onChange={f.handleChange}
                onBlur={f.handleBlur}
              />
            )}
          </form.Field>
          <MaskedField id="secret-value" label="Value" masked={masked} onEnter={submit} />
        </ActionDialog>
      )}
    </form.Subscribe>
  );
}

function InfisicalDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const connect = useConnectInfisical();
  const masked = useMaskedValue();
  const form = useForm({
    defaultValues: {
      siteUrl: "https://app.infisical.com",
      clientId: "",
      projectId: "",
      environment: "prod",
      secretPath: "/duckbot",
    },
    validators: { onChange: InfisicalFormSchema },
    onSubmit: async ({ value }) => {
      const clientSecret = masked.take();
      if (clientSecret === null) return;
      await connect.mutateAsync({ ...value, clientSecret, agentVaultProjectId: null, defaultBackend: "built-in" });
      onOpenChange(false);
    },
  });
  const fields: { name: "siteUrl" | "clientId" | "projectId" | "environment" | "secretPath"; label: string }[] = [
    { name: "siteUrl", label: "Infisical address" },
    { name: "clientId", label: "Client ID" },
    { name: "projectId", label: "Project ID" },
    { name: "environment", label: "Environment" },
    { name: "secretPath", label: "Folder" },
  ];
  const submit = () => {
    if (form.state.isSubmitting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  };
  return (
    <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting] as const}>
      {([can, submitting]) => (
        <ActionDialog
          open={open}
          onOpenChange={onOpenChange}
          title="Connect Infisical"
          description="Use a Machine Identity with Universal Auth. Duck Bot never shows the secret again."
          error={connect.error ? errorMessage(connect.error) : null}
          primaryAction={{
            label: "Connect",
            disabled: !can || !masked.ready,
            loading: submitting,
            loadingLabel: "Connecting…",
            onAction: submit,
          }}
        >
          <KeyGuide service="infisical" />
          {fields.map((def) => (
            <form.Field key={def.name} name={def.name}>
              {(f) => (
                <TextField
                  id={`infisical-${def.name}`}
                  label={def.label}
                  value={f.state.value}
                  invalid={f.state.meta.isTouched && f.state.meta.errors.length > 0}
                  onChange={f.handleChange}
                  onBlur={f.handleBlur}
                />
              )}
            </form.Field>
          ))}
          <MaskedField id="infisical-secret" label="Client secret" masked={masked} onEnter={submit} />
        </ActionDialog>
      )}
    </form.Subscribe>
  );
}

/** A new value for one Secret. Its name, its site and what uses it stay the same. */
function ReplaceDialog({
  secret,
  onClose,
  onReplaced,
}: {
  secret: SecretMetadata;
  onClose: () => void;
  onReplaced: () => void;
}) {
  const save = useSaveSecret();
  const masked = useMaskedValue();
  const submit = () => {
    if (save.isPending) return;
    const value = masked.take();
    if (!value) return;
    const { name, kind, vendor, binding, backend } = secret;
    save.mutate(
      // The project of a Secret that is not available is not connected: use the place for new Secrets.
      { name, kind, vendor, binding, value, ...(secret.available ? { backend } : {}) },
      { onSuccess: onReplaced },
    );
  };
  return (
    <ActionDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`Replace ${secretLabel(secret)}`}
      description="Bots use the new value from now on. They never see it."
      primaryAction={{
        label: "Save",
        disabled: !masked.ready,
        loading: save.isPending,
        loadingLabel: "Saving…",
        onAction: submit,
      }}
    >
      <MaskedField
        id="secret-new-value"
        label="New value"
        masked={masked}
        autoFocus
        disabled={save.isPending}
        error={save.error ? errorMessage(save.error) : null}
        onEnter={submit}
      />
    </ActionDialog>
  );
}

/** What the User loses, by name. The values are never lost. */
function disconnectText(stopping: SecretMetadata[]): string {
  if (stopping.length === 0) return "No Secret uses it now.";
  const one = stopping.length === 1;
  return `${listNames(stopping.map(secretLabel))} ${one ? "stops" : "stop"} working. ${one ? "Its value stays" : "Their values stay"} in Infisical.`;
}

function deleteText(secret: SecretMetadata): string {
  if (!secret.available) return "This action removes it from this list. Its value stays in Infisical.";
  const from = secret.backend === "infisical" ? "from Vault and from Infisical" : "from Vault";
  return `This action removes the Secret ${from}. Bots that use it stop working.`;
}

/** A failed delete says nothing about the row after another Surface disconnects Infisical. */
const failKey = (secret: SecretMetadata) => `${secret.id}:${secret.available}`;

function secretLogo(secret: SecretMetadata) {
  const logo = secret.vendor ? VENDOR_LOGOS[secret.vendor] : undefined;
  return logo ? <AppLogo app={logo} /> : <Icon as={KeyRound} />;
}

export function VaultPage() {
  const secrets = useSecrets();
  const status = useVaultStatus();
  const del = useDeleteSecret();
  const setDefault = useSetVaultDefault();
  const disconnect = useDisconnectInfisical();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [replacing, setReplacing] = useState<SecretMetadata | null>(null);
  /** It stays after the dialog closes, so the text does not change while the dialog moves away. */
  const [target, setTarget] = useState<SecretMetadata | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  /** Why the last delete of a Secret failed (`failKey`). */
  const [failed, setFailed] = useState<Record<string, string>>({});

  const broken = secrets.isError ? secrets : status.isError ? status : null;
  if (broken) {
    return (
      <Box className="px-4 md:px-6">
        <ErrorState error={broken.error} onRetry={() => broken.refetch()} />
      </Box>
    );
  }
  const all = secrets.data ?? [];
  const query = q.trim().toLowerCase();
  const shown = all.filter((s) =>
    `${secretLabel(s)} ${s.name} ${secretKindLabel(s.kind)}`.toLowerCase().includes(query),
  );
  const infisical = status.data?.infisical;

  const askDelete = (secret: SecretMetadata) => {
    setTarget(secret);
    setDeleting(true);
  };
  const forget = (secret: SecretMetadata) => setFailed(({ [failKey(secret)]: _gone, ...rest }) => rest);
  const remove = (secret: SecretMetadata) =>
    del.mutate(
      { id: secret.id, keepValue: !secret.available },
      {
        onSuccess: () => {
          forget(secret);
          setDeleting(false);
        },
        onError: (error) => setFailed((before) => ({ ...before, [failKey(secret)]: errorMessage(error) })),
      },
    );

  const card = (s: SecretMetadata) => {
    const reason = failed[failKey(s)];
    const use = s.available ? `${secretKindLabel(s.kind)} · ${lastUse(s.lastUsedOn)}` : "Not available";
    return (
      <CatalogCard
        key={s.id}
        media={secretLogo(s)}
        title={secretLabel(s)}
        description={reason ? `Not deleted. ${reason}` : use}
        tone={reason ? "destructive" : "muted"}
        action={
          <>
            {reason ? (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Try to delete ${secretLabel(s)} again`}
                onClick={() => askDelete(s)}
              >
                Try again
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`${secretLabel(s)} options`}>
                    <Icon as={ChevronRight} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setReplacing(s)}>Replace value</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => askDelete(s)}>
                  {s.available ? "Delete" : "Remove from list"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
    );
  };

  let list;
  if (shown.length > 0) list = <CatalogSection title="Secrets">{shown.map(card)}</CatalogSection>;
  else if (all.length > 0)
    list = (
      <InlineEmpty
        tile
        icon={<Icon as={Search} className="size-6" />}
        title="No Secrets found"
        description="Search for a name, or for what uses it."
      />
    );
  else
    list = (
      <InlineEmpty
        tile
        icon={<Icon as={KeyRound} className="size-6" />}
        title="No Secrets yet"
        description="Keys that you add show here by name. Bots never see the values."
      />
    );

  return (
    <>
      <Catalog
        search={q}
        onSearchChange={setQ}
        searchLabel="Search Secrets"
        add={{ label: "Add secret", onAction: () => setAdding(true) }}
        loading={secrets.isPending || status.isPending}
      >
        {list}
        {query ? null : (
          <CatalogSection title="Secret manager">
            <CatalogCard
              media={<Icon as={ShieldCheck} />}
              title="Infisical"
              description={infisical ? "Connected" : "Not connected"}
              action={
                infisical ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label="Infisical options">
                          <Icon as={ChevronRight} />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDisconnect(true)}>
                        Disconnect
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label="Connect Infisical"
                    onClick={() => setConnecting(true)}
                  >
                    Connect
                  </Button>
                )
              }
            />
          </CatalogSection>
        )}
        {infisical && !query ? (
          <ChoiceSection
            legend="New secrets go to"
            value={status.data?.defaultBackend}
            onValueChange={(backend: string) => setDefault.mutate({ backend: backend as "built-in" | "infisical" })}
            options={[
              { value: "built-in", title: "Duck Bot Vault", description: "Sealed and stored by Duck Bot." },
              { value: "infisical", title: "Infisical", description: "Stored in your Infisical project." },
            ]}
          />
        ) : null}
        {setDefault.error ? <Text className="text-sm text-destructive">{errorMessage(setDefault.error)}</Text> : null}
      </Catalog>
      <AddSecretDialog open={adding} onOpenChange={setAdding} />
      {connecting ? <InfisicalDialog open={connecting} onOpenChange={setConnecting} /> : null}
      {replacing ? (
        <ReplaceDialog
          secret={replacing}
          onClose={() => setReplacing(null)}
          onReplaced={() => {
            forget(replacing);
            setReplacing(null);
          }}
        />
      ) : null}
      {target ? (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={`${target.available ? "Delete" : "Remove"} ${secretLabel(target)}?`}
          description={deleteText(target)}
          confirmLabel={target.available ? "Delete" : "Remove"}
          pendingLabel={target.available ? "Deleting…" : "Removing…"}
          pending={del.isPending}
          error={failed[failKey(target)] ?? null}
          onConfirm={() => remove(target)}
        />
      ) : null}
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Infisical?"
        description={disconnectText(all.filter((s) => s.backend === "infisical" && s.available))}
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={disconnect.isPending}
        error={disconnect.error ? errorMessage(disconnect.error) : null}
        onConfirm={() =>
          disconnect.mutate(undefined, {
            onSuccess: () => {
              setFailed({});
              setConfirmDisconnect(false);
            },
          })
        }
      />
    </>
  );
}
