import {
  queryKeys,
  useConnectApp,
  useDisconnectApp,
  usePlatform,
  useRefreshApps,
  useSaveSecret,
  type AppsResponse,
} from "@duckbot/data";
import { COMPOSIO_KEY_NAME, appName, type AppConnection } from "@duckbot/domain";
import { Button, Icon, InlineEmpty } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Plug } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { KeyDialog } from "../key-guide";
import { ConfirmDialog, RetryButton, errorMessage } from "../parts";

/** Composio's API host: the Composio key is only ever sent there. */
export const COMPOSIO_HOST = "backend.composio.dev";
const COMPOSIO_BINDING = { host: COMPOSIO_HOST, header: "x-api-key", scheme: "" };
const POLL_MS = 3_000;
const LINK_TTL_MS = 10 * 60_000;

/**
 * Connect one App: get the Composio sign-in link, open it in the system browser, then poll the
 * connection until it shows up (the link lives 10 minutes).
 */
function useAppConnect() {
  const platform = usePlatform();
  const connect = useConnectApp();
  const refresh = useRefreshApps();
  const [waiting, setWaiting] = useState<{ toolkit: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** From the click to the answer: a second click in the same moment does nothing. */
  const busy = useRef(false);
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

  const start = async (toolkit: string) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const { redirectUrl: url } = await connect.mutateAsync(toolkit);
      // The User left the page: do not open a sign-in over the page that they use now.
      if (!open.current) return;
      setWaiting({ toolkit, url });
      const until = Date.now() + LINK_TTL_MS;
      const stop = () => {
        if (timer.current) clearInterval(timer.current);
        setWaiting(null);
      };
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => {
        void refreshRef
          .current()
          .then((apps) => apps.connections.some((c) => c.toolkit === toolkit && c.status === "connected"))
          // One failed poll does not end the sign-in.
          .catch(() => false)
          .then((done) => (done || Date.now() > until ? stop() : undefined));
      }, POLL_MS);
      await platform.openExternal(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
    }
  };
  return { start, waiting, connecting: connect.isPending ? connect.variables : null, error };
}

/** What is wrong with an App that is not connected. */
export const connectionProblem = (c: AppConnection) =>
  c.status === "error" ? "Not working" : c.connectedAt ? "Sign in again" : "Sign-in not finished";

/** The User opened a sign-in page in the last 10 minutes and did not finish it. */
const isSigningIn = (c: AppConnection) =>
  c.status !== "connected" && Date.now() - Date.parse(c.updatedAt) < LINK_TTL_MS;

/**
 * Reads the connections from Composio one time when the page opens, because a sign-in can expire. It
 * also finishes a sign-in that started on another page: that page took its poll with it.
 */
export function useSyncConnections(apps: AppsResponse | undefined, paused: boolean) {
  const { mutate } = useRefreshApps();
  const connections = apps?.connections ?? [];
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const asked = useRef(false);
  const canExpire = Boolean(apps?.configured) && connections.some((c) => c.status === "connected");
  const loaded = apps !== undefined;
  useEffect(() => {
    if (!loaded || asked.current) return;
    asked.current = true;
    // Without an answer, the page shows the saved state.
    if (canExpire) mutate();
  }, [loaded, canExpire, mutate]);
  const active = !paused && connections.some(isSigningIn);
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
  const { start, waiting, connecting, error } = useAppConnect();
  const save = useSaveSecret();
  const qc = useQueryClient();
  const [keyDialog, setKeyDialog] = useState<{ connectNext?: string } | null>(null);
  const next = keyDialog?.connectNext;
  const count = apps?.catalog.filter((a) => a.connection !== "mcp").length ?? 0;
  const openKeyDialog = (to: { connectNext?: string }) => {
    // The error of the last key is not for this dialog.
    save.reset();
    setKeyDialog(to);
  };
  return {
    waiting,
    connecting,
    error,
    addKey: () => openKeyDialog({}),
    connect: (toolkit: string) => (apps?.configured ? void start(toolkit) : openKeyDialog({ connectNext: toolkit })),
    dialog: keyDialog ? (
      <KeyDialog
        service="composio"
        onClose={() => setKeyDialog(null)}
        title="Add your Composio key"
        description={`${next ? `${appName(next)} connects through Composio. ` : ""}Add your key once, then connect ${count} Apps. The key goes to the Vault. Bots never see it.`}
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
                void qc.invalidateQueries({ queryKey: queryKeys.apps });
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
  primary = false,
  disabled = false,
}: {
  label: "Connect" | "Sign in";
  name: string;
  toolkit: string;
  flow: ConnectFlow;
  primary?: boolean;
  disabled?: boolean;
}) {
  const waiting = flow.waiting?.toolkit === toolkit;
  return (
    <Button
      variant={primary ? "default" : "outline"}
      size="sm"
      disabled={disabled || flow.connecting !== null}
      loading={waiting || flow.connecting === toolkit}
      loadingLabel={waiting ? "Waiting…" : "Connecting…"}
      aria-label={label === "Connect" ? `Connect ${name}` : `Sign in to ${name}`}
      onClick={() => flow.connect(toolkit)}
    >
      {label}
    </Button>
  );
}

export function DisconnectDialog({
  app,
  description = "Bots can't use this App until you connect it again.",
  onClose,
}: {
  app: AppConnection | null;
  description?: string;
  onClose: () => void;
}) {
  const disconnect = useDisconnectApp();
  return (
    <ConfirmDialog
      open={app !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`Disconnect ${app?.name ?? ""}?`}
      description={description}
      confirmLabel="Disconnect"
      pendingLabel="Disconnecting…"
      pending={disconnect.isPending}
      error={disconnect.error ? errorMessage(disconnect.error) : null}
      onConfirm={() => app && disconnect.mutate(app.toolkit, { onSuccess: onClose })}
    />
  );
}

export function NotLoaded({ onRetry }: { onRetry: () => unknown }) {
  return (
    <InlineEmpty
      tile
      icon={<Icon as={Plug} className="size-6" />}
      title="Apps did not load"
      description="Check your connection. Then try again."
    >
      <RetryButton onRetry={onRetry} />
    </InlineEmpty>
  );
}
