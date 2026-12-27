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
  Box,
  Button,
  ChoiceSection,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Icon,
  Input,
  InputGroup,
  InputGroupInput,
  ListSection,
  Text,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { Ellipsis, KeyRound, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { hostOf, relativeDay, secretKindLabel, secretLabel } from "../catalog";
import { useHeaderAction } from "../header";
import {
  ConfirmDialog,
  ErrorState,
  LoadingRows,
  SearchField,
  SecretInput,
  errorMessage,
  submitOnEnter,
} from "../parts";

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

/** Masked, uncontrolled password field for use inside a larger form. */
/**
 * Write-only Secret value (ADR 0008): kept in a ref, never in React state, and the input remounts
 * empty after `take()`.
 */
function useMaskedValue() {
  const value = useRef("");
  const [generation, setGeneration] = useState(0);
  const [ready, setReady] = useState(false);
  return {
    ready,
    generation,
    onChange(next: string) {
      value.current = next;
      setReady(next.length >= 8);
    },
    take(): string | null {
      const secret = value.current;
      if (secret.length < 8) return null;
      value.current = "";
      setReady(false);
      setGeneration((g) => g + 1);
      return secret;
    },
  };
}

function MaskedField({
  id,
  label,
  masked,
  onEnter,
}: {
  id: string;
  label: string;
  masked: ReturnType<typeof useMaskedValue>;
  onEnter: () => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          key={masked.generation}
          id={id}
          type="password"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Paste value"
          onChange={(e: { target: { value: string } }) => masked.onChange(e.target.value)}
          {...submitOnEnter(onEnter)}
        />
      </InputGroup>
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect Instabox</DialogTitle>
          <DialogDescription>Duck Bot saves your key in Vault and sends it only to api.instabox.sh.</DialogDescription>
        </DialogHeader>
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
        {save.error ? <Text className="text-sm text-destructive">{errorMessage(save.error)}</Text> : null}
        <Box className="flex flex-row justify-end gap-2">
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={invalid || !masked.ready} loading={save.isPending} loadingLabel="Saving…" onClick={submit}>
            Save key
          </Button>
        </Box>
      </DialogContent>
    </Dialog>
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
    // A request that started cannot stop, so the dialog waits for its answer.
    <Dialog open={open} onOpenChange={(next: boolean) => (save.isPending && !next ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add secret</DialogTitle>
          <DialogDescription>Bots use it by name. It is sent only to the site you name.</DialogDescription>
        </DialogHeader>
        <Box className="flex flex-col gap-4">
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
          {save.error ? <Text className="text-sm text-destructive">{errorMessage(save.error)}</Text> : null}
          <Box className="flex flex-row justify-end gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting, s.isDirty] as const}>
              {([can, submitting, dirty]) => (
                <Button
                  onClick={submit}
                  disabled={!can || !dirty || !masked.ready}
                  loading={submitting}
                  loadingLabel="Saving…"
                >
                  Save
                </Button>
              )}
            </form.Subscribe>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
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
    <Dialog open={open} onOpenChange={(next: boolean) => (connect.isPending && !next ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect Infisical</DialogTitle>
          <DialogDescription>
            Use a Machine Identity with Universal Auth. Duck Bot never shows the secret again.
          </DialogDescription>
        </DialogHeader>
        <KeyGuide service="infisical" />
        <Box className="flex flex-col gap-4">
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
          {connect.error ? <Text className="text-sm text-destructive">{errorMessage(connect.error)}</Text> : null}
          <Box className="flex flex-row justify-end gap-2">
            <Button type="button" variant="outline" disabled={connect.isPending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting] as const}>
              {([can, submitting]) => (
                <Button
                  onClick={submit}
                  disabled={!can || !masked.ready}
                  loading={submitting}
                  loadingLabel="Connecting…"
                >
                  Connect
                </Button>
              )}
            </form.Subscribe>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
}

export function VaultPage() {
  const secrets = useSecrets();
  const status = useVaultStatus();
  const save = useSaveSecret();
  const del = useDeleteSecret();
  const setDefault = useSetVaultDefault();
  const disconnect = useDisconnectInfisical();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [replacing, setReplacing] = useState<SecretMetadata | null>(null);
  const [deleting, setDeleting] = useState<SecretMetadata | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  useHeaderAction({ label: "Add secret", onAction: () => setAdding(true) });

  if (secrets.isPending || status.isPending) return <LoadingRows rows={4} />;
  if (secrets.isError) return <ErrorState error={secrets.error} onRetry={() => void secrets.refetch()} />;
  if (status.isError) return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  const query = q.trim().toLowerCase();
  const shown = secrets.data.filter(
    (s) => !query || `${secretLabel(s)} ${s.name} ${secretKindLabel(s.kind)}`.toLowerCase().includes(query),
  );
  const infisical = status.data.infisical;

  return (
    <Box className="flex flex-col gap-6">
      <SearchField value={q} onChange={setQ} placeholder="Search secrets" />
      <Box className="flex flex-col gap-3">
        {shown.length > 0 ? (
          <ListSection
            legend="Secrets"
            items={shown.map((s) => ({
              id: s.id,
              media: <Icon as={KeyRound} className="size-4" />,
              title: secretLabel(s),
              description: `${secretKindLabel(s.kind)}${s.backend === "infisical" ? " · Infisical" : ""} · updated ${relativeDay(s.updatedAt)}`,
              actions: (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${secretLabel(s)} options`}>
                      <Icon as={Ellipsis} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setReplacing(s)}>Replace value</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(s)}>
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ),
            }))}
          />
        ) : (
          <ListSection
            legend="Secrets"
            items={[
              {
                id: "none",
                title: secrets.data.length === 0 ? "No secrets yet" : "No secrets match",
                description: "Keys you add show here by name only.",
              },
            ]}
          />
        )}
        {replacing ? (
          <Box className="flex flex-col gap-2">
            <Text className="text-sm text-muted-foreground">New value for {secretLabel(replacing)}</Text>
            <SecretInput
              label={`New value for ${secretLabel(replacing)}`}
              autoFocus
              pending={save.isPending}
              error={save.error ? errorMessage(save.error) : null}
              onSubmit={(value) =>
                save.mutate(
                  {
                    name: replacing.name,
                    kind: replacing.kind,
                    vendor: replacing.vendor,
                    binding: replacing.binding,
                    value,
                    backend: replacing.backend,
                  },
                  { onSuccess: () => setReplacing(null) },
                )
              }
            />
          </Box>
        ) : null}
      </Box>
      <ListSection
        legend="Secret manager"
        items={[
          {
            id: "infisical",
            media: <Icon as={ShieldCheck} className="size-4" />,
            title: "Infisical",
            description: infisical
              ? `Connected · ${hostOf(infisical.siteUrl)}`
              : "Use secrets from your Infisical project",
            actions: infisical ? (
              <Button variant="outline" size="sm" onClick={() => setConfirmDisconnect(true)}>
                Disconnect
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setConnecting(true)}>
                Connect
              </Button>
            ),
          },
        ]}
      />
      {infisical ? (
        <ChoiceSection
          legend="New secrets go to"
          value={status.data.defaultBackend}
          onValueChange={(backend: string) => setDefault.mutate({ backend: backend as "built-in" | "infisical" })}
          options={[
            { value: "built-in", title: "Duck Bot Vault", description: "Sealed and stored by Duck Bot." },
            { value: "infisical", title: "Infisical", description: "Stored in your Infisical project." },
          ]}
        />
      ) : null}
      {setDefault.error ? <Text className="text-sm text-destructive">{errorMessage(setDefault.error)}</Text> : null}
      <AddSecretDialog open={adding} onOpenChange={setAdding} />
      {connecting ? <InfisicalDialog open={connecting} onOpenChange={setConnecting} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => (o ? undefined : setDeleting(null))}
        title={`Delete ${deleting ? secretLabel(deleting) : ""}?`}
        description="Bots that use it stop working until you add it again."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={del.isPending}
        error={del.error ? errorMessage(del.error) : null}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Infisical?"
        description="Move secrets that live there back to Duck Bot Vault first."
        confirmLabel="Disconnect"
        pendingLabel="Disconnecting…"
        pending={disconnect.isPending}
        error={disconnect.error ? errorMessage(disconnect.error) : null}
        onConfirm={() => disconnect.mutate(undefined, { onSuccess: () => setConfirmDisconnect(false) })}
      />
    </Box>
  );
}
