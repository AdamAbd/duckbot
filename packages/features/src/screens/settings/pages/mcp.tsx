import {
  queryKeys,
  useAddMcpServer,
  useCancelMcpSignIn,
  useConfirmMcpTools,
  useMcpServers,
  useMcpSignIn,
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
  type ActionClass,
  type McpSignIn,
} from "@duckbot/domain";
import {
  Box,
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Icon,
  ListCard,
  ListRow,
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
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Globe } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUnsaved } from "../unsaved";
import { z } from "zod";
import { hostOf } from "../catalog";
import { useHeaderAction } from "../header";
import { ConfirmDialog, NotReady, TextField, errorMessage } from "../parts";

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

/**
 * The sign-in of a server on the page of its vendor. The User opens the page with a click, so no
 * browser blocks it. When this page goes away, the sign-in stops and saves no connection.
 */
function useSignIn(onDone: (id: string) => void) {
  const platform = usePlatform();
  const qc = useQueryClient();
  const { mutate: cancel } = useCancelMcpSignIn();
  const [signIn, setSignIn] = useState<McpSignIn | null>(null);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data } = useMcpSignIn(opened && signIn ? signIn.id : null);
  /** The sign-in to stop when the page closes. */
  const running = useRef<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const stop = useCallback(() => {
    if (running.current) cancel(running.current);
    running.current = null;
    setSignIn(null);
    setOpened(false);
    setError(null);
  }, [cancel]);
  const start = useCallback((next: McpSignIn) => {
    running.current = next.id;
    setError(null);
    setSignIn(next);
  }, []);
  useEffect(
    () => () => {
      if (running.current) cancel(running.current);
      running.current = null;
    },
    [cancel],
  );
  useEffect(() => {
    if (!data || data.id !== running.current || data.status === "waiting") return;
    if (data.status === "connected") {
      // The review reads the list, and an old list does not have this server. `Back` still stops it here.
      void qc.refetchQueries({ queryKey: queryKeys.mcp, exact: true, type: "all" }).then(() => {
        if (running.current !== data.id) return;
        running.current = null;
        done.current(data.id);
      });
      return;
    }
    running.current = null;
    setSignIn(null);
    setOpened(false);
    setError(data.problem);
  }, [data, qc]);

  const open = () => {
    if (!signIn) return;
    setOpened(true);
    platform.openExternal(signIn.authorizationUrl).catch((e: unknown) => {
      stop();
      setError(errorMessage(e));
    });
  };
  return { signIn, opened, error, start, stop, open };
}

function SignInCard({ name, flow }: { name: string; flow: ReturnType<typeof useSignIn> }) {
  if (!flow.signIn) return null;
  // The page can be on a different host than the server, so the User sees which one asks.
  const host = hostOf(flow.signIn.authorizationUrl);
  if (flow.opened)
    return (
      <Box className="flex flex-row flex-wrap items-center gap-2">
        <Text className="text-sm text-muted-foreground">Finish the sign-in on the page that opened.</Text>
        <Button variant="link" size="sm" onClick={flow.open}>
          Open it again
          <Icon as={ExternalLink} className="size-3.5" />
        </Button>
      </Box>
    );
  return (
    <ListCard>
      <ListRow
        media={<Icon as={Globe} />}
        title={`Sign in to ${name}`}
        description={`${host} asks you to sign in. Duck Bot never sees your password.`}
        actions={
          <Button variant="outline" size="sm" onClick={flow.open}>
            Sign in
          </Button>
        }
      />
    </ListCard>
  );
}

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
  const form = useForm({
    defaultValues: { name: "", url: "", authSecretName: NONE },
    validators: { onChange: McpFormSchema },
    onSubmit: async ({ value }) => {
      const server = await add.mutateAsync({
        name: value.name.trim(),
        url: value.url.trim(),
        ...(value.authSecretName !== NONE ? { authSecretName: value.authSecretName } : {}),
        signIn: platform.kind === "web" ? "web" : "app",
      });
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
    variant: "default",
    disabled: !canSubmit || waiting,
    loading: connecting,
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
      <SignInCard name={name} flow={flow} />
      {flow.error || add.error ? (
        <Text className="text-sm text-destructive">{flow.error ?? errorMessage(add.error)}</Text>
      ) : null}
      {question}
    </Box>
  );
}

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
  const refresh = useRefreshMcpServer();
  const signIn = useSignInMcpServer();
  const platform = usePlatform();
  // The list is new when the sign-in ends, so this page shows the result.
  const flow = useSignIn(() => setDraft({}));
  const { start } = flow;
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
  const { question, release } = useUnsaved(dirty);
  const done = () => {
    release();
    onDone();
  };
  const save = () => {
    if (!server) return;
    confirm.mutate(
      { id: server.id, tools: server.tools.map((t) => ({ name: t.name, actionClass: classes[t.name] ?? null })) },
      { onSuccess: done },
    );
  };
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

  if (!servers.data) return <NotReady queries={[servers]} rows={4} />;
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
  const expired = server.signedIn === true && server.status === "needs-sign-in";
  const failed = server.status === "error";
  const signInAgain = () =>
    signIn.mutate(
      { id: server.id, signIn: platform.kind === "web" ? "web" : "app" },
      {
        onSuccess: start,
      },
    );
  const state = connected
    ? server.limit
      ? "Reached its limit"
      : "Connected"
    : failed
      ? "Not working"
      : expired
        ? "Sign in again"
        : "Needs a key";
  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="Server"
        items={[
          {
            id: "server",
            title: state,
            description: connected || failed || expired ? host : `${host} · pick a Header Secret and add it again`,
            actions: (
              <>
                {expired && !flow.signIn ? (
                  <Button variant="outline" size="sm" disabled={signIn.isPending} onClick={signInAgain}>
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
                <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)}>
                  Disconnect
                </Button>
              </>
            ),
          },
        ]}
      />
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
                onValueChange={(v: string) => setDraft((d) => ({ ...d, [t.name]: v as ActionClass }))}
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
        <Text className="text-sm text-muted-foreground">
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
      {question}
    </Box>
  );
}
