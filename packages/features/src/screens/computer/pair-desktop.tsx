import { useDesktopPairing, ApiError, queryKeys, useConfirmPairing } from "@duckbot/data";
import { useQueryClient } from "@tanstack/react-query";
import { formatPairingCode, isPairingCode, normalizePairingCode } from "@duckbot/domain";
import { ActionDialog, Box, Button, PairingCode, Text, Icon, copyText, toast } from "@duckbot/ui";
import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog, ErrorState, LoadingRows } from "../settings/parts";
import { useUnsaved } from "../settings/unsaved";
import { useBridge } from "./bridge";
import { useOneClick } from "./one-click";

export interface PairDesktopProps {
  /** Open Name and color for this Desktop. */
  onDone: (desktopId: string) => void;
  onClose?: (() => void) | undefined;
}

/** Milliseconds until `until`, updated while the User waits. */
function useWait(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, until - now);
}

function pairingError(error: unknown, server: boolean): string {
  if (error instanceof ApiError) {
    if (error.code === "invalid_code")
      return server
        ? "That code does not match. Check the server and try again."
        : "That code does not match. Check the Desktop app and try again.";
    if (error.code === "expired_code")
      return server
        ? "That code expired. Run duckbot pair again."
        : "That code expired. Get a new one in the Desktop app.";
    return error.message || "Could not pair. Try again.";
  }
  return "Could not pair. Try again.";
}

/**
 * Pair a Desktop (F2, `?settings=computers&pair=desktop`). Title `Pair a Desktop` and description
 * `Enter the 8-character code shown in the Duck Bot Desktop app.` are the Settings header.
 *
 * - Web and mobile: the User types the code that the Desktop app shows (`POST
 *   /api/desktops/pairing/confirm`). The code has 8 characters (`ABCD-2345`).
 * - Desktop app: `Pair` calls `platform.bridge.pairStart()`. The daemon pairs with the signed-in
 *   session, or shows a code to enter on another device.
 */
export function PairDesktop({ onDone, onClose }: PairDesktopProps) {
  const local = useBridge();
  return local ? (
    <PairThisDesktop bridge={local.bridge} status={local.status} onDone={onDone} />
  ) : (
    <PairWithCode onDone={onDone} onClose={onClose} />
  );
}

const command = "npx duckbot pair";

function Instructions() {
  const copy = async () => {
    if (await copyText(command)) toast.success("Command copied");
    else toast.error("Could not copy the command.");
  };
  return (
    <>
      <Box className="flex flex-row items-start gap-3">
        <Box className="flex size-6 items-center justify-center rounded-full bg-track">
          <Text className="text-xs font-medium">1</Text>
        </Box>
        <Box className="flex min-w-0 flex-1 flex-col gap-2">
          <Text className="text-sm leading-6">Run this command on that computer.</Text>
          <Box className="flex h-9 flex-row items-center justify-between rounded-full bg-track pl-3.5 pr-1">
            <Text className="text-sm">{command}</Text>
            <Button size="icon-sm" variant="ghost" aria-label="Copy command" onClick={() => void copy()}>
              <Icon as={Copy} className="size-4" />
            </Button>
          </Box>
        </Box>
      </Box>
      <Box className="flex min-h-6 flex-row items-center gap-3">
        <Box className="flex size-6 items-center justify-center rounded-full bg-track">
          <Text className="text-xs font-medium">2</Text>
        </Box>
        <Text className="text-sm">Type the code that it shows.</Text>
      </Box>
    </>
  );
}

export function PairWithCode({ onDone, onClose, server = false }: PairDesktopProps & { server?: boolean }) {
  const [code, setCode] = useState("");
  const confirm = useConfirmPairing();
  const pair = useOneClick(confirm);
  const limited = confirm.error instanceof ApiError && confirm.error.code === "rate_limited" ? confirm.error : null;
  const wait = useWait(limited ? confirm.submittedAt + (limited.details.retryAfterSeconds ?? 600) * 1000 : 0);
  const minutes = Math.ceil(wait / 60_000);
  const problem = limited
    ? wait > 0
      ? `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then get a new code ${server ? "on the server" : "in the Desktop app"}.`
      : null
    : confirm.error
      ? pairingError(confirm.error, server)
      : null;
  const valid = isPairingCode(code) && wait === 0;
  const { question, release, leave } = useUnsaved(code !== "");
  const submit = () => {
    if (!valid) return;
    pair(normalizePairingCode(code), ({ desktop }) => {
      release();
      onDone(desktop.id);
    });
  };
  const fields = (
    <Box className="flex flex-col gap-4">
      {server ? <Instructions /> : null}
      <PairingCode
        value={code}
        autoFocus={!server}
        disabled={confirm.isPending}
        invalid={Boolean(problem)}
        error={problem ?? undefined}
        onChange={(value) => setCode(normalizePairingCode(value))}
        onSubmit={submit}
      />
      <Text className="text-sm text-muted-foreground">
        {server
          ? "The code works for 10 minutes."
          : "Your Desktop opens only the folders you allow in the Desktop app."}
      </Text>
      {question}
    </Box>
  );
  if (onClose) {
    return (
      <ActionDialog
        open
        wide
        title={server ? "Use the command line" : "Pair a Desktop"}
        description={
          server
            ? "For a server or a computer with no screen."
            : "Enter the 8-character code shown in the Duck Bot Desktop app."
        }
        onOpenChange={(open) => {
          if (!open) leave(onClose);
        }}
        primaryAction={{
          label: "Pair",
          disabled: !valid,
          loading: confirm.isPending,
          loadingLabel: "Pairing…",
          onAction: submit,
        }}
        secondaryAction={null}
      >
        {fields}
      </ActionDialog>
    );
  }
  return (
    <Box className="flex flex-col gap-4">
      {fields}
      <Box className="flex flex-row justify-end">
        <Button disabled={!valid} loading={confirm.isPending} loadingLabel="Pairing…" onClick={submit}>
          Pair
        </Button>
      </Box>
    </Box>
  );
}

function PairThisDesktop({
  bridge,
  status,
  onDone,
}: {
  bridge: NonNullable<ReturnType<typeof useBridge>>["bridge"];
  status: NonNullable<ReturnType<typeof useBridge>>["status"];
  onDone: (desktopId: string) => void;
  onClose?: (() => void) | undefined;
}) {
  const [pending, setPending] = useState(false);
  const [byCode, setByCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const qc = useQueryClient();
  const id = status?.desktopId;
  const devices = useDesktopPairing(id);
  const registered = devices.data?.desktops.some((device) => device.id === id);
  const online = status?.paired && status.connection.state === "online";
  useEffect(() => {
    if (id && online && pending && registered && !devices.isFetching && !devices.error) {
      void qc.invalidateQueries({ queryKey: queryKeys.computers });
      onDone(id);
    }
  }, [id, online, pending, registered, devices.isFetching, devices.error, qc, onDone]);

  if (id && devices.error) return <ErrorState error={devices.error} onRetry={() => devices.refetch()} />;
  if (id && (devices.isPending || devices.isFetching)) return <LoadingRows />;
  if (id && !registered) {
    return (
      <Box className="flex flex-col gap-4">
        <Text>This Desktop has a saved Pairing that does not belong to this account.</Text>
        <Button variant="outline" onClick={() => setConfirm(true)}>
          Remove saved Pairing
        </Button>
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title="Remove this Desktop?"
          description="This stops local Runs and removes the device key and folder permissions. Your files stay on this Desktop."
          confirmLabel="Remove"
          pendingLabel="Removing…"
          pending={removing}
          error={error}
          onConfirm={() => {
            setRemoving(true);
            setPending(false);
            setError(null);
            void bridge
              .unpair()
              .then(() => setConfirm(false))
              .catch(() => setError("Could not remove this Desktop. Try again."))
              .finally(() => setRemoving(false));
          }}
        />
      </Box>
    );
  }
  const start = (method?: "code") => {
    setPending(true);
    setByCode(method === "code");
    setError(null);
    bridge.pairStart(method).catch(() => {
      setPending(false);
      setError("Could not pair. Try again.");
    });
  };
  const shownError = error ?? status?.pairingError ?? null;
  const waiting = pending && !shownError;
  // `Use a code` waits only until the code shows. Then `Pair` waits for the other device.
  const getsCode = waiting && byCode && !status?.pairing;
  return (
    <Box className="flex flex-col gap-4">
      {status?.pairing ? (
        <Box className="flex flex-col gap-1.5">
          <Text className="text-sm font-medium">Pairing code</Text>
          <Text className="text-2xl font-medium tracking-widest" aria-label="Pairing code">
            {formatPairingCode(status.pairing.code)}
          </Text>
        </Box>
      ) : null}
      <Text className="text-sm text-muted-foreground">
        Your Desktop opens only the folders you allow in the Desktop app.
      </Text>
      {shownError ? <Text className="text-sm text-destructive">{shownError}</Text> : null}
      <Box className="flex flex-row justify-end gap-2">
        {/* Fallback (bridge-protocol §3.3): a code to enter on web, e.g. for another account. */}
        {status?.pairing ? null : (
          <Button
            variant="ghost"
            disabled={waiting}
            loading={getsCode}
            loadingLabel="Getting a code…"
            onClick={() => start("code")}
          >
            Use a code
          </Button>
        )}
        <Button disabled={waiting} loading={waiting && !getsCode} loadingLabel="Pairing…" onClick={() => start()}>
          Pair
        </Button>
      </Box>
    </Box>
  );
}
