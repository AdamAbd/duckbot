import {
  useAddMcpServer,
  useApps,
  useCancelMcpSignIn,
  useConfirmMcpTools,
  useMcpServers,
  useRefreshMcpServer,
  useSignInMcpServer,
  usePlatform,
  useRemoveMcpServer,
  useSecrets,
} from "@duckbot/data";
import {
  ACTION_CLASSES,
  ACTION_CLASS_LABELS,
  AddMcpServerInput,
  appAccounts,
  appSource,
  appsOfUser,
  type ActionClass,
  type McpClientInput,
  type McpToolReview,
} from "@duckbot/domain";
import {
  Box,
  Button,
  Field,
  FieldDescription,
  FieldLabel,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUnsaved } from "../unsaved";
import { z } from "zod";
import { hostOf, mcpServerProblem } from "../catalog";
import { useHeaderAction } from "../header";
import { ConfirmDialog, NotReady, TextField, errorMessage } from "../parts";
import { useDisconnectAccount } from "./disconnect-account";
import { ClientIdForm, useClientIdRequest } from "./mcp-client-id";
import { SignInCard, useSignIn } from "./mcp-sign-in";

const NONE = "__none";

/** HTTPS only. Plain http is accepted for `localhost` (development and E2E). */
export const McpFormSchema = z.object({
  name: z.string().trim().pipe(AddMcpServerInput.shape.name),
  url: AddMcpServerInput.shape.url.refine(
    (u) => u.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u),
    "Use an HTTPS address.",
  ),
  authSecretName: z.string(),
});

export function AddMcpPage({ onAdded }: { onAdded: (id: string) => void }) {
  const platform = usePlatform();
  const add = useAddMcpServer();
  const cancel = useCancelMcpSignIn();
  const remove = useRemoveMcpServer();
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const flow = useSignIn((id) => {
    release();
    onAdded(id);
  });
  const secrets = useSecrets();
  const clientId = useClientIdRequest();
  /** For the next request only. It is not a value of the form, so no draft keeps it. */
  const client = useRef<McpClientInput | undefined>(undefined);
  const form = useForm({
    defaultValues: { name: "", url: "", authSecretName: NONE },
    validators: { onChange: McpFormSchema },
    onSubmit: async ({ value }) => {
      const own = client.current;
      client.current = undefined;
      const server = await add.mutateAsync({
        name: value.name.trim(),
        url: value.url.trim(),
        ...(value.authSecretName !== NONE ? { authSecretName: value.authSecretName } : {}),
        signIn: platform.kind === "web" ? "web" : "app",
        ...(own ? { client: own } : {}),
      });
      if ("needsClientId" in server) return clientId.ask(server);
      clientId.close();
      const signIn = "authorizationUrl" in server ? server : null;
      if (!onPage.current) {
        // `Back` during `Connecting` keeps no connection.
        if (signIn) cancel.mutate(signIn.id);
        else remove.mutate(server.id);
        return;
      }
      if (signIn) return flow.start(signIn);
      release();
      onAdded(server.id);
    },
  });
  const canSubmit = useSelector(form.store, (s) => s.canSubmit && s.isDirty);
  const connecting = useSelector(form.store, (s) => s.isSubmitting) || flow.opened;
  // `Back` during `Connecting` stops it, and does not ask.
  const { question, release } = useUnsaved(useSelector(form.store, (s) => !s.isDefaultValue) && !connecting);
  const name = useSelector(form.store, (s) => s.values.name.trim());
  /** The sign-in belongs to the values that the User sent. */
  const change = (set: () => void) => {
    if (flow.signIn || flow.error) flow.stop();
    clientId.close();
    set();
  };
  const waiting = flow.signIn !== null;
  const submit = useCallback(() => {
    if (form.state.isSubmitting || waiting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  }, [form, waiting]);
  useHeaderAction({
    label: "Connect",
    narrowBottom: true,
    variant: "default",
    disabled: !canSubmit || waiting || clientId.state !== null,
    loading: connecting,
    loadingLabel: "Connecting…",
    onAction: submit,
  });
  const keyNames = (secrets.data ?? [])
    .filter((s) => s.available && (s.kind === "tool" || s.kind === "app"))
    .map((s) => s.name);

  return (
    <Box
      className={
        platform.kind === "web"
          ? "flex flex-col gap-6 [&_input]:text-sm! [&_[data-slot=field-description]]:text-xs!"
          : "flex flex-col gap-5"
      }
    >
      <form.Field name="name">
        {(field) => (
          <TextField
            id="mcp-name"
            label="Name"
            placeholder="Linear"
            value={field.state.value}
            error={
              !field.state.meta.isTouched || field.state.meta.errors.length === 0
                ? null
                : field.state.value.trim()
                  ? "Use 80 characters or fewer."
                  : "Enter a name."
            }
            onChange={(v) => change(() => field.handleChange(v))}
            onEnter={submit}
            onBlur={field.handleBlur}
          />
        )}
      </form.Field>
      <form.Field name="url">
        {(field) => (
          <TextField
            id="mcp-url"
            label="Server URL"
            inputMode="url"
            placeholder="https://mcp.example.com/mcp"
            value={field.state.value}
            error={field.state.meta.isTouched && field.state.meta.errors.length > 0 ? "Use an HTTPS address." : null}
            hint="HTTPS only."
            onChange={(v) => change(() => field.handleChange(v))}
            onEnter={submit}
            onBlur={field.handleBlur}
          />
        )}
      </form.Field>
      <form.Field name="authSecretName">
        {(field) => (
          <Field>
            <FieldLabel htmlFor="mcp-secret">Header Secret</FieldLabel>
            <Select value={field.state.value} onValueChange={(v: string) => change(() => field.handleChange(v))}>
              <SelectTrigger
                id="mcp-secret"
                className={platform.kind === "web" ? "w-fit! max-w-full rounded-full!" : "w-fit rounded-control"}
              >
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
      <ClientIdForm
        name={name}
        asked={clientId}
        pending={connecting}
        onSubmit={(own) => {
          client.current = own;
          submit();
        }}
      />
      <SignInCard name={name} flow={flow} />
      {flow.error || add.error ? (
        <Text className="text-sm text-destructive">{flow.error ?? errorMessage(add.error)}</Text>
      ) : null}
      {question}
    </Box>
  );
}

const FIRST = 4;

/** A choice belongs to the definition that the User saw. A changed tool starts again. */
const draftKey = (t: McpToolReview) => `${t.name} ${t.version ?? ""}`;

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
  const refresh = useRefreshMcpServer();
  const signIn = useSignInMcpServer();
  const platform = usePlatform();
  // The list is new when the sign-in ends, so this page shows the result.
  const flow = useSignIn(() => setDraft({}));
  const { start } = flow;
  const clientId = useClientIdRequest();
  const [draft, setDraft] = useState<Record<string, ActionClass>>({});
  const [all, setAll] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const server = servers.data?.find((s) => s.id === id);
  const connections = useApps().data?.connections ?? [];
  const classes = useMemo(() => {
    const out: Record<string, ActionClass> = {};
    for (const t of server?.tools ?? []) out[t.name] = draft[draftKey(t)] ?? t.actionClass ?? t.suggestedActionClass;
    return out;
  }, [server, draft]);
  const needsConfirm = server?.tools.some((t) => t.actionClass === null) ?? false;
  const dirty = server?.tools.some((t) => draftKey(t) in draft) ?? false;
  const { question, release } = useUnsaved(dirty);
  const done = () => {
    release();
    onDone();
  };
  const disconnect = useDisconnectAccount({ onDone: done });
  /** An account of an App shows which Routines pause, as on the page of the App. */
  const askDisconnect = () => {
    const app = appsOfUser(connections, servers.data ?? []).find((a) => a.toolkit === server?.app);
    const account = app && appAccounts(app).find((a) => a.id && a.server === id);
    if (app && account) disconnect.ask(app, account);
    else setConfirmRemove(true);
  };
  const save = () => {
    if (!server) return;
    confirm.mutate(
      {
        id: server.id,
        tools: server.tools.map((t) => ({
          name: t.name,
          actionClass: classes[t.name] ?? null,
          ...(t.version ? { version: t.version } : {}),
        })),
      },
      { onSuccess: done },
    );
  };
  useHeaderAction(
    server
      ? {
          narrowBottom: true,
          label: needsConfirm ? "Add" : "Save",
          variant: "default",
          disabled: !needsConfirm && !dirty,
          loading: confirm.isPending,
          loadingLabel: needsConfirm ? "Adding…" : "Saving…",
          onAction: save,
        }
      : null,
  );

  if (!servers.data) return <NotReady queries={[servers]} rows={4} />;
  if (!server)
    return (
      <InlineEmpty title="This server is gone">
        <Button variant="outline" onClick={onMissing}>
          Back to Apps
        </Button>
      </InlineEmpty>
    );

  const source = server.app ? `${appSource(server.name, "mcp")} · ` : "";
  const host = `${source}${hostOf(server.url)}`;
  const tools = all ? server.tools : server.tools.slice(0, FIRST);
  const connected = server.status === "connected";
  const expired = server.signedIn === true && server.status === "needs-sign-in";
  const failed = server.status === "error";
  const keyStep = server.app ? "add a key on the page of the App" : "pick a Header Secret and add it again";
  const signInAgain = (client?: McpClientInput | "change") => {
    if (signIn.isPending) return;
    flow.stop();
    if (typeof client !== "object") clientId.close();
    signIn.mutate(
      { id: server.id, signIn: platform.kind === "web" ? "web" : "app", ...(client ? { client } : {}) },
      {
        onSuccess: (answer) => {
          if ("needsClientId" in answer) return clientId.ask(answer);
          clientId.close();
          start(answer);
        },
      },
    );
  };
  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="Server"
        items={[
          {
            id: "server",
            title: mcpServerProblem(server) ?? "Connected",
            description: connected || failed || expired ? host : `${host} · ${keyStep}`,
            actions: (
              <>
                {expired && !flow.signIn ? (
                  <Button variant="outline" size="sm" disabled={signIn.isPending} onClick={() => signInAgain()}>
                    Sign in
                  </Button>
                ) : null}
                {failed ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={refresh.isPending}
                    onClick={() => refresh.mutate(server.id)}
                  >
                    Try again
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" loading={disconnect.loading !== null} onClick={askDisconnect}>
                  Disconnect
                </Button>
              </>
            ),
          },
          ...(server.clientId
            ? [
                {
                  id: "client",
                  title: "Client ID",
                  description: server.clientId,
                  actions: (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Change client ID"
                      disabled={signIn.isPending}
                      onClick={() => signInAgain("change")}
                    >
                      Change
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
      />
      <ClientIdForm name={server.name} asked={clientId} pending={signIn.isPending} onSubmit={signInAgain} />
      <SignInCard name={server.name} flow={flow} />
      {flow.error || signIn.error || refresh.error ? (
        <Text className="text-sm text-destructive">{flow.error ?? errorMessage(signIn.error ?? refresh.error)}</Text>
      ) : null}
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
                onValueChange={(v: string) => setDraft((d) => ({ ...d, [draftKey(t)]: v as ActionClass }))}
              >
                <SelectTrigger size="sm" aria-label={`${t.name} action class`} className="rounded-control">
                  <SelectValue>{ACTION_CLASS_LABELS[classes[t.name] ?? "destructive"]}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  {ACTION_CLASSES.map((c) => (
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
        <Text className={platform.kind === "web" ? "text-xs text-muted-foreground" : "text-sm text-muted-foreground"}>
          Bots ask before {ACTION_CLASS_LABELS.write} and {ACTION_CLASS_LABELS.destructive} tools, based on each Bot's
          Policy.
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
        onConfirm={() => remove.mutate(server.id, { onSuccess: done })}
      />
      {disconnect.dialog}
      {question}
    </Box>
  );
}
