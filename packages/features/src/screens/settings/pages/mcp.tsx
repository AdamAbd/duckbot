import { useAddMcpServer, useConfirmMcpTools, useMcpServers, useRemoveMcpServer, useSecrets } from "@duckbot/data";
import { AddMcpServerInput, type ActionClass } from "@duckbot/domain";
import {
  Box,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  InlineEmpty,
} from "@duckbot/ui";
import { useForm, useSelector } from "@tanstack/react-form";
import { useCallback, useMemo, useState } from "react";
import { z } from "zod";
import { hostOf } from "../catalog";
import { useHeaderAction } from "../header";
import { ConfirmDialog, ErrorState, LoadingRows, errorMessage, submitOnEnter } from "../parts";
import { ACTION_CLASS_LABELS } from "../../bot/policy-model";

const NONE = "__none";

/** HTTPS only. Plain http is accepted for `localhost` (development and E2E). */
export const McpFormSchema = z.object({
  name: AddMcpServerInput.shape.name,
  url: AddMcpServerInput.shape.url.refine(
    (u) => u.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u),
    "Use an HTTPS address.",
  ),
  authSecretName: z.string(),
});

function firstError(errors: unknown[]): string | null {
  const e = errors[0];
  if (!e) return null;
  if (typeof e === "string") return e;
  if (typeof e === "object" && e && "message" in e) return String((e as { message: unknown }).message);
  return "Check this field.";
}

export function AddMcpPage({ onAdded }: { onAdded: (id: string) => void }) {
  const add = useAddMcpServer();
  const secrets = useSecrets();
  const form = useForm({
    defaultValues: { name: "", url: "", authSecretName: NONE },
    validators: { onChange: McpFormSchema },
    onSubmit: async ({ value }) => {
      const server = await add.mutateAsync({
        name: value.name.trim(),
        url: value.url.trim(),
        ...(value.authSecretName !== NONE ? { authSecretName: value.authSecretName } : {}),
      });
      onAdded(server.id);
    },
  });
  const canSubmit = useSelector(form.store, (s) => s.canSubmit && s.isDirty);
  const submitting = useSelector(form.store, (s) => s.isSubmitting);
  const submit = useCallback(() => {
    if (form.state.isSubmitting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  }, [form]);
  useHeaderAction({
    label: "Connect",
    variant: "default",
    disabled: !canSubmit,
    loading: submitting,
    loadingLabel: "Connecting…",
    onAction: submit,
  });
  const keyNames = (secrets.data ?? [])
    .filter((s) => s.available && (s.kind === "tool" || s.kind === "app"))
    .map((s) => s.name);

  return (
    <Box className="flex flex-col gap-5">
      <form.Field name="name">
        {(field) => (
          <Field>
            <FieldLabel htmlFor="mcp-name">Name</FieldLabel>
            <Input
              id="mcp-name"
              placeholder="Linear"
              value={field.state.value}
              onChange={(e: { target: { value: string } }) => field.handleChange(e.target.value)}
              {...submitOnEnter(submit)}
              onBlur={field.handleBlur}
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="url">
        {(field) => {
          const error = field.state.meta.isTouched ? firstError(field.state.meta.errors) : null;
          return (
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="mcp-url">Server URL</FieldLabel>
              <Input
                id="mcp-url"
                inputMode="url"
                placeholder="https://mcp.example.com/mcp"
                value={field.state.value}
                onChange={(e: { target: { value: string } }) => field.handleChange(e.target.value)}
                {...submitOnEnter(submit)}
                onBlur={field.handleBlur}
                aria-invalid={error ? true : undefined}
              />
              {error ? (
                <FieldError>Use an HTTPS address.</FieldError>
              ) : (
                <FieldDescription>HTTPS only.</FieldDescription>
              )}
            </Field>
          );
        }}
      </form.Field>
      <form.Field name="authSecretName">
        {(field) => (
          <Field>
            <FieldLabel htmlFor="mcp-secret">Header Secret</FieldLabel>
            <Select value={field.state.value} onValueChange={(v: string) => field.handleChange(v)}>
              <SelectTrigger id="mcp-secret" className="w-fit rounded-control">
                <SelectValue>{field.state.value === NONE ? "None" : field.state.value}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectItem value={NONE}>None</SelectItem>
                {keyNames.map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>Only for servers that use a key. Sent only to this server.</FieldDescription>
          </Field>
        )}
      </form.Field>
      {add.error ? <Text className="text-sm text-destructive">{errorMessage(add.error)}</Text> : null}
    </Box>
  );
}

const CLASSES: ActionClass[] = ["read", "write", "send", "execute", "spend", "destructive"];
const FIRST = 4;

export function McpReviewPage({
  id,
  onDone,
  onMissing,
}: {
  id: string;
  onDone: () => void;
  /** The server does not exist any more. */
  onMissing: () => void;
}) {
  const servers = useMcpServers();
  const confirm = useConfirmMcpTools();
  const remove = useRemoveMcpServer();
  const [draft, setDraft] = useState<Record<string, ActionClass>>({});
  const [all, setAll] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const server = servers.data?.find((s) => s.id === id);

  const classes = useMemo(() => {
    const out: Record<string, ActionClass> = {};
    for (const t of server?.tools ?? []) out[t.name] = draft[t.name] ?? t.actionClass ?? t.suggestedActionClass;
    return out;
  }, [server, draft]);
  const needsConfirm = server?.tools.some((t) => t.actionClass === null) ?? false;
  const dirty = Object.keys(draft).length > 0;
  const save = useCallback(() => {
    if (!server) return;
    confirm.mutate(
      { id: server.id, tools: server.tools.map((t) => ({ name: t.name, actionClass: classes[t.name] ?? null })) },
      { onSuccess: onDone },
    );
  }, [server, classes, confirm, onDone]);
  useHeaderAction(
    server
      ? {
          label: needsConfirm ? "Add" : "Save",
          variant: "default",
          disabled: !needsConfirm && !dirty,
          loading: confirm.isPending,
          loadingLabel: needsConfirm ? "Adding…" : "Saving…",
          onAction: save,
        }
      : null,
  );

  if (servers.isPending) return <LoadingRows rows={4} />;
  if (servers.isError) return <ErrorState error={servers.error} onRetry={() => servers.refetch()} />;
  if (!server)
    return (
      <InlineEmpty title="This server is gone">
        <Button variant="outline" onClick={onMissing}>
          Back to Apps
        </Button>
      </InlineEmpty>
    );

  const host = hostOf(server.url);
  const tools = all ? server.tools : server.tools.slice(0, FIRST);
  const connected = server.status === "connected";
  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="Server"
        items={[
          {
            id: "server",
            title: connected ? "Connected" : server.status === "needs-sign-in" ? "Needs a key" : "Not working",
            description: connected ? host : `${host} · pick a Header Secret and add it again`,
            actions: (
              <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)}>
                Disconnect
              </Button>
            ),
          },
        ]}
      />
      <Box className="flex flex-col gap-1.5">
        <ListSection
          legend={`${server.tools.length} tools`}
          items={tools.map((t) => ({
            id: t.name,
            title: t.name,
            description: t.description || undefined,
            actions: (
              <Select
                value={classes[t.name]}
                onValueChange={(v: string) => setDraft((d) => ({ ...d, [t.name]: v as ActionClass }))}
              >
                <SelectTrigger size="sm" aria-label={`${t.name} action class`} className="rounded-control">
                  <SelectValue>{ACTION_CLASS_LABELS[classes[t.name] ?? "destructive"]}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  {CLASSES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {ACTION_CLASS_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ),
          }))}
        />
        {!all && server.tools.length > FIRST ? (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
            Show {server.tools.length - FIRST} more
          </Button>
        ) : null}
        <Text className="text-sm text-muted-foreground">
          Bots ask before Write and Destructive tools, based on each Bot's Policy.
        </Text>
        {confirm.error ? <Text className="text-sm text-destructive">{errorMessage(confirm.error)}</Text> : null}
      </Box>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${server.name}?`}
        description="Bots lose its tools right away."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={() => remove.mutate(server.id, { onSuccess: onDone })}
      />
    </Box>
  );
}
