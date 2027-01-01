import { DetailAction } from "./detail-action";
import {
  QueryScreen,
  useCheckAppConnections,
  useConnectApp,
  useDisconnectApp,
  usePlatform,
  useRefreshApps,
  useSaveSecret,
  type AppsResponse,
} from "@duckbot/data";
import {
  COMPOSIO_KEY_NAME,
  allAppAccounts,
  appAccountLimitText,
  appAccounts,
  appName,
  type AppAccount,
  type AppConnection,
  type ConnectAppInput,
} from "@duckbot/domain";
import { Button, Icon, InlineEmpty } from "@duckbot/ui";
import { useOnAppFocus } from "../../../app/focus";
import { Globe, Plug } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { KeyDialog } from "../key-guide";
import { ConfirmDialog, RetryButton, errorMessage } from "../parts";

/** Composio's API host: the Composio key is only ever sent there. */
export const COMPOSIO_HOST = "backend.composio.dev";
const COMPOSIO_BINDING = { host: COMPOSIO_HOST, header: "x-api-key", scheme: "" };
const POLL_MS = 3_000;
export const LINK_TTL_MS = 10 * 60_000;

interface SignIn {
  toolkit: string;
  /** Without it: the first account of the App. */
  input?: ConnectAppInput | undefined;
}
const isSame = (a: SignIn | null | undefined, b: SignIn) =>
  a?.toolkit === b.toolkit && JSON.stringify(a.input) === JSON.stringify(b.input);

/** The result of a sign-in, when it has one. `known`: the accounts from before it. */
function resultOf({ toolkit, input }: SignIn, known: ReadonlySet<string>, apps: AppsResponse) {
  if (apps.notAdded?.includes(toolkit)) return { error: appAccountLimitText(appName(toolkit)) };
  const app = apps.connections.find((c) => c.toolkit === toolkit);
  if (!app) return null;
  const isNew = appAccounts(app).some((a) => a.id && !known.has(a.id));
  if (!input) return app.status === "connected" ? { error: null } : null;
  if ("add" in input) return isNew ? { error: null } : null;
  if (allAppAccounts(app).some((a) => a.id === input.account && a.status === "connected")) return { error: null };
  // The User selected another account at the vendor. The server keeps the two apart.
  return isNew ? { error: "You signed in with a different account, so Duck Bot added it as a new one." } : null;
}

/**
 * Connect one App: get the Composio sign-in link, open it in the system browser, then poll the
 * connection until it shows up (the link lives 10 minutes).
 */
function useAppConnect(apps: AppsResponse | undefined) {
  const platform = usePlatform();
  const connect = useConnectApp();
  const refresh = useRefreshApps();
  const [waiting, setWaiting] = useState<(SignIn & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** From the click to the answer: a second click in the same moment does nothing. */
  const busy = useRef(false);
  const visible = useContext(QueryScreen);
  const checkNow = useRef<(() => void) | null>(null);
  useOnAppFocus(() => {
    if (visible && waiting && !refresh.isPending) checkNow.current?.();
  });
  const refreshRef = useRef(refresh.mutateAsync);
  refreshRef.current = refresh.mutateAsync;

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const start = async (signIn: SignIn) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    const app = apps?.connections.find((c) => c.toolkit === signIn.toolkit);
    const known = new Set((app ? appAccounts(app) : []).map((a) => a.id));
    try {
      const { redirectUrl: url } = await connect.mutateAsync({
        toolkit: signIn.toolkit,
        ...(signIn.input ? { input: signIn.input } : {}),
      });
      // The User left the page: do not open a sign-in over the page that they use now.
      if (!open.current) return;
      setWaiting({ ...signIn, url });
      const until = Date.now() + LINK_TTL_MS;
      const stop = () => {
        if (timer.current) clearInterval(timer.current);
        setWaiting(null);
      };
      if (timer.current) clearInterval(timer.current);
      checkNow.current = () => {
        void refreshRef
          .current()
          .then((now) => resultOf(signIn, known, now))
          // One failed poll does not end the sign-in.
          .catch(() => null)
          .then((result) => {
            if (!result && Date.now() <= until) return;
            stop();
            if (result?.error) setError(result.error);
          });
      };
      timer.current = setInterval(checkNow.current, POLL_MS);
      await platform.openExternal(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
    }
  };
  return { start, waiting, connecting: connect.isPending ? connect.variables : null, error };
}

/** What is wrong with an App or an account that is not connected. */
export const connectionProblem = (c: Pick<AppAccount, "status" | "connectedAt">) =>
  c.status === "error" ? "Not working" : c.connectedAt ? "Sign in again" : "Sign-in not finished";

/** The User opened a sign-in page in the last 10 minutes and did not finish it. */
const isSigningIn = (c: AppAccount) => c.status !== "connected" && Date.now() - Date.parse(c.updatedAt) < LINK_TTL_MS;

/**
 * Checks the connections with Composio when the last check expires, because a sign-in can expire. It
 * also finishes a sign-in that started on another page: that page took its poll with it.
 */
export function useSyncConnections(apps: AppsResponse | undefined, paused: boolean) {
  const visible = useContext(QueryScreen);
  const { mutate } = useRefreshApps();
  const check = useCheckAppConnections();
  const connections = (apps?.connections ?? []).flatMap(allAppAccounts);
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const asked = useRef(false);
  const canExpire = Boolean(apps?.configured) && connections.some((c) => c.status === "connected");
  const loaded = apps !== undefined;
  useEffect(() => {
    if (!visible || !loaded || asked.current) return;
    asked.current = true;
    // Without an answer, the page shows the saved state.
    if (canExpire) check();
  }, [visible, loaded, canExpire, check]);
  const active = visible && !paused && connections.some(isSigningIn);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (connectionsRef.current.some(isSigningIn)) mutate();
      else clearInterval(timer);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, mutate]);
}

/** Every way to connect an App: the sign-in, and the Composio key before it when there is none. */
export function useConnectFlow(apps: AppsResponse | undefined) {
  const { start, waiting, connecting, error } = useAppConnect(apps);
  const save = useSaveSecret();
  const [keyDialog, setKeyDialog] = useState<{ connectNext?: SignIn } | null>(null);
  const next = keyDialog?.connectNext;
  const count = apps?.catalog.filter((a) => a.connection !== "mcp").length ?? 0;
  const openKeyDialog = (to: { connectNext?: SignIn }) => {
    // The error of the last key is not for this dialog.
    save.reset();
    setKeyDialog(to);
  };
  return {
    waiting,
    connecting,
    error,
    addKey: () => openKeyDialog({}),
    /** The list of the accounts is here. */
    loaded: apps !== undefined,
    isBusy: (toolkit: string, input?: ConnectAppInput) =>
      isSame(waiting, { toolkit, input }) || isSame(connecting, { toolkit, input }),
    connect: (toolkit: string, input?: ConnectAppInput) =>
      apps?.configured ? void start({ toolkit, input }) : openKeyDialog({ connectNext: { toolkit, input } }),
    dialog: keyDialog ? (
      <KeyDialog
        service="composio"
        showComposioGuide
        onClose={() => setKeyDialog(null)}
        title="Add your Composio key"
        description={`${next ? `${appName(next.toolkit)} connects through Composio. ` : ""}Add your key once, then connect ${count} apps.`}
        submitLabel={next ? "Save and continue" : "Save"}
        submittingLabel="Checking your key…"
        label="Composio key"
        placeholder="Paste your key"
        pending={save.isPending}
        error={save.error ? errorMessage(save.error) : null}
        onSubmit={(value) =>
          save.mutate(
            { name: COMPOSIO_KEY_NAME, kind: "composio-key", vendor: null, binding: COMPOSIO_BINDING, value },
            {
              onSuccess: () => {
                setKeyDialog(null);
                if (next) void start(next);
              },
            },
          )
        }
      />
    ) : null,
  };
}
export type ConnectFlow = ReturnType<typeof useConnectFlow>;

export function ConnectButton({
  label,
  name,
  toolkit,
  flow,
  input,
  primary = false,
  disabled = false,
}: {
  label: "Connect" | "Sign in";
  name: string;
  toolkit: string;
  flow: ConnectFlow;
  input?: ConnectAppInput;
  primary?: boolean;
  disabled?: boolean;
}) {
  const waiting = isSame(flow.waiting, { toolkit, input });
  const accessibleName = label === "Connect" ? `Connect ${name}` : `Sign in to ${name}`;
  const state = {
    disabled: disabled || flow.connecting !== null,
    loading: flow.isBusy(toolkit, input),
    loadingLabel: waiting ? "Waiting…" : "Connecting…",
  };
  const connect = () => flow.connect(toolkit, input);
  return primary ? (
    <DetailAction {...state} label={label} accessibleName={accessibleName} onAction={connect} />
  ) : (
    <Button variant="outline" size="sm" {...state} aria-label={accessibleName} onClick={connect}>
      {label}
    </Button>
  );
}

export function DisconnectDialog({ app, onClose }: { app: AppConnection | null; onClose: () => void }) {
  const disconnect = useDisconnectApp();
  const count = app ? appAccounts(app).length : 0;
  const all = count > 1 ? `This disconnects all ${count} accounts and pauses their Triggers. ` : "";
  return (
    <ConfirmDialog
      open={app !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`Disconnect ${app?.name ?? ""}?`}
      description={`${all}Bots can't use this App until you connect it again.`}
      confirmLabel="Disconnect"
      pendingLabel="Disconnecting…"
      pending={disconnect.isPending}
      error={disconnect.error ? errorMessage(disconnect.error) : null}
      onConfirm={() => app && disconnect.mutate(app.toolkit, { onSuccess: onClose })}
    />
  );
}

export function NotLoaded({ onRetry }: { onRetry: () => unknown }) {
  const web = usePlatform().kind === "web";
  return (
    <InlineEmpty
      tile
      className={web ? "flex-none pt-16 md:pt-40" : undefined}
      icon={<Icon as={web ? Globe : Plug} className="size-6" />}
      title="Apps did not load"
      description="Check your connection. Then try again."
    >
      <RetryButton onRetry={onRetry} />
    </InlineEmpty>
  );
}
