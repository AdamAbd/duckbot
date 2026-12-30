import type { ScreenControl, ScreenRequest } from "@duckbot/domain";
import { type ApiClient, ApiError, useApiClient, usePlatform } from "@duckbot/data";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Icon } from "@duckbot/ui";
import { Monitor } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigation } from "../../navigation";
import { useOverlayNavigation } from "../settings/navigation";

async function disconnectScreen(api: ApiClient, input: ScreenRequest) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1000);
    try {
      await api.screen(input, controller.signal);
      return;
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) return;
    } finally {
      clearTimeout(timeout);
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export function OpenScreen({ bot, targetId }: { bot: string; targetId: string }) {
  const nav = useOverlayNavigation();
  if (usePlatform().kind === "mobile") return null;
  return (
    <Button
      variant="outline"
      onClick={() => nav.navigate("/chat/" + bot + "?view=screen&target=" + encodeURIComponent(targetId))}
    >
      Open
    </Button>
  );
}

export function ScreenView({ bot }: { bot: string }) {
  const nav = useNavigation();
  const target = nav.search["target"];
  const [attempt, retry] = useState(0);
  const [fit, setFit] = useState(true);
  const close = () => nav.navigate("/chat/" + bot, { replace: true });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh w-screen max-w-none flex-col gap-4 rounded-none bg-[#d4d3ce] p-3 sm:max-w-none sm:px-6 sm:py-5 dark:bg-background"
      >
        <ViewSession
          key={JSON.stringify([attempt, target])}
          target={target}
          bot={bot}
          close={close}
          retry={() => retry(attempt + 1)}
          fit={fit}
          toggle={() => setFit(!fit)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ViewSession({
  target,
  bot,
  close,
  retry,
  fit,
  toggle,
}: {
  target: string | undefined;
  bot: string;
  close: () => void;
  retry: () => void;
  fit: boolean;
  toggle: () => void;
}) {
  const api = useApiClient();
  const surface = usePlatform().kind;
  const [name, setName] = useState("Computer");
  const [status, setStatus] = useState("Connecting…");
  const [control, setControl] = useState<ControlSession>();
  const [picture, setPicture] = useState("");
  const [seconds, setSeconds] = useState(900);
  useEffect(() => {
    if (surface === "mobile") return;
    let stopped = false;
    let deadline = 0;
    let frame: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let disconnect: (() => void) | undefined;
    function stop() {
      stopped = true;
      frame?.abort();
      clearTimeout(timer);
      clearInterval(tick);
      disconnect?.();
      disconnect = undefined;
    }
    function end() {
      stop();
      setStatus("Session ended");
      setPicture("");
      setSeconds(0);
    }
    function visibility() {
      if (document.hidden) end();
    }
    const tick = setInterval(() => {
      if (!deadline) return;
      const left = deadline - Date.now();
      if (left <= 0) end();
      else setSeconds(Math.ceil(left / 1000));
    }, 500);
    let expected = target;
    async function connect() {
      const [settings, view] = await Promise.all([api.getBotSettings(bot), api.getComputers()]);
      if (stopped) return;
      const box = (view.sandboxes ?? [view.computer]).find(
        (b) => (b.account ?? "PRIMARY") === (settings.sandboxAccount ?? "PRIMARY"),
      );
      if (settings.execution !== "computer" || !box?.computer || !box.capabilities?.screenView || surface === "mobile")
        return end();
      if (expected !== undefined && expected !== box.computer.id) return end();
      expected = box.computer.id;
      setName(box.computer.name);
      const scope = { bot, targetId: box.computer.id, surface, mode: "view" } as const;
      const grant = await api.screen({ ...scope, action: "issue" });
      if (stopped || grant.kind !== "grant") return;
      const session = await api.screen({ ...scope, action: "connect", key: grant.key });
      if (session.kind !== "picture") return end();
      const bound = { ...scope, key: session.key };
      disconnect = () => void disconnectScreen(api, { ...bound, action: "disconnect" });
      if (stopped) return stop();
      deadline = Math.min(deadline || Infinity, Date.now() + session.remaining);
      let lastPicture = Date.now();
      function updateControl(state?: ScreenControl) {
        setControl(
          box?.capabilities?.screenInput && state ? { scope: { ...bound, mode: "control" }, state } : undefined,
        );
      }
      updateControl(session.control);
      setPicture(session.picture);
      setStatus("Connected");
      async function refresh() {
        if (stopped) return;
        if (Date.now() - lastPicture >= 4000) {
          setStatus("Connecting again…");
          disconnect?.();
          disconnect = undefined;
          void connect().catch((error) => {
            if (stopped) return;
            if (error instanceof ApiError && error.status < 500) return end();
            timer = setTimeout(refresh, 1000);
          });
          return;
        }
        const controller = new AbortController();
        frame = controller;
        const timeout = setTimeout(() => controller.abort(), 3000);
        try {
          const result = await api.screen({ ...bound, action: "frame" }, controller.signal);
          if (stopped) return;
          if (result.kind !== "picture" || Date.now() >= deadline) return end();
          deadline = Math.min(deadline, Date.now() + result.remaining);
          lastPicture = Date.now();
          updateControl(result.control);
          setPicture(result.picture);
          setStatus("Connected");
        } catch (error) {
          if (stopped) return;
          if (error instanceof ApiError && error.status < 500) return end();
          if (box?.capabilities?.screenInput) lastPicture = 0;
          setStatus("Connecting again…");
        } finally {
          clearTimeout(timeout);
        }
        timer = setTimeout(refresh, 1500);
      }
      timer = setTimeout(refresh, 1500);
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", end);
    if (document.hidden) end();
    else
      void connect().catch(() => {
        if (!stopped) end();
      });
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", end);
      stop();
    };
  }, [api, bot, surface, target]);
  const lost = status === "Connecting again…";
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:grid-cols-[1fr_auto_1fr]">
        <div className="flex min-w-0 max-w-full items-center gap-3 justify-self-start rounded-full bg-popover px-4 py-2 shadow-sm">
          <Icon as={Monitor} className="size-5 shrink-0" />
          <div className="min-w-0">
            <DialogTitle className="truncate">{name}</DialogTitle>
            <div className="flex flex-wrap gap-x-1 text-xs text-muted-foreground">
              {!lost ? (
                <DialogDescription role="status" className="text-xs">
                  {status}
                </DialogDescription>
              ) : null}
              <span className="tabular-nums">
                {!lost && (control?.state.kind === "mine" || control?.state.kind === "idle")
                  ? "Bot paused"
                  : "View only"}{" "}
                · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} left
              </span>
            </div>
          </div>
        </div>
        {lost ? (
          <DialogDescription
            role="status"
            className="col-span-2 row-start-2 justify-self-center rounded-full bg-popover px-4 py-2.5 text-center text-sm text-popover-foreground shadow-lg md:col-span-1 md:col-start-2 md:row-start-1"
          >
            Connecting again… You see an older picture
          </DialogDescription>
        ) : status === "Connected" && control && control.state.kind !== "view" ? (
          <span
            role="status"
            className="col-span-2 row-start-2 justify-self-center rounded-full bg-foreground px-4 py-2.5 text-center text-sm text-background shadow-lg md:col-span-1 md:col-start-2 md:row-start-1"
          >
            {controlLabel(control.state)}
          </span>
        ) : null}
        <Button
          className="col-start-2 row-start-1 mt-1 self-start justify-self-end rounded-full shadow-md md:col-start-3"
          variant="outline"
          onClick={close}
        >
          Disconnect
        </Button>
      </div>
      {picture ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <img
            alt="Computer screen"
            className={fit ? "size-full object-contain drop-shadow-lg" : "mx-auto max-w-none"}
            src={picture}
            draggable={false}
          />
        </div>
      ) : (
        <div className="m-auto">
          {status === "Session ended" ? (
            <Button onClick={retry}>Try again</Button>
          ) : (
            <Button onClick={close}>Cancel</Button>
          )}
        </div>
      )}
      {picture ? (
        <div className="flex min-h-11 items-center justify-between gap-1 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          <div className="min-w-0 sm:col-start-2">
            {status === "Connected" && control ? <ControlBar key={control.scope.key} session={control} /> : null}
          </div>
          <Button variant="outline" className="shrink-0 justify-self-end rounded-full shadow-md" onClick={toggle}>
            {fit ? "Actual size" : "Fit"}
          </Button>
        </div>
      ) : null}
    </>
  );
}

type ControlSession = {
  scope: Pick<ScreenRequest, "bot" | "targetId" | "surface"> & { key: string; mode: "control" };
  state: ScreenControl;
};

function ControlBar({ session }: { session: ControlSession }) {
  const api = useApiClient();
  const [confirm, setConfirm] = useState<Extract<ScreenControl, { kind: "view" | "other" }>>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const { state, scope } = session;
  const mine = state.kind === "mine" || state.kind === "idle";
  // A new frame can change the action or the controller while the dialog is open.
  const current =
    confirm?.kind === "view"
      ? state.kind === "view"
      : confirm?.kind === "other" && state.kind === "other" && state.id === confirm.id;
  useEffect(() => {
    if (confirm && !current) setConfirm(undefined);
  }, [confirm, current]);
  async function act(keep = false) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || pending || (!mine && !current)) return;
    setConfirm(undefined);
    setPending(true);
    setMessage("");
    try {
      if (state.kind === "mine" || state.kind === "idle") {
        await api.screen({ ...scope, action: keep ? "keep" : "release", id: state.id }, signal);
        if (!keep) setMessage("The Bot can continue.");
      } else if (confirm) {
        const grant = await api.screen(
          confirm.kind === "other" ? { ...scope, action: "move", from: confirm.id } : { ...scope, action: "take" },
          signal,
        );
        if (grant.kind === "busy") {
          setMessage("Wait for the other Runs to finish, then try again.");
          return;
        }
        if (signal.aborted || grant.kind !== "grant") return;
        await api.screen({ ...scope, action: "control", grant: grant.key }, signal);
      }
    } catch {
      if (!signal.aborted) setMessage("Control is unavailable. Check the status and try again.");
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }
  return (
    <div className="flex flex-col items-center gap-2">
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      <div className="flex max-w-full flex-wrap justify-center gap-1 rounded-3xl bg-popover p-1 shadow-lg">
        {state.kind === "idle" ? (
          <Button disabled={pending} onClick={() => void act(true)}>
            Keep control
          </Button>
        ) : null}
        <Button
          variant={state.kind === "idle" ? "ghost" : "default"}
          disabled={pending}
          onClick={() => (mine ? void act() : setConfirm(state))}
        >
          {mine ? "Give back" : state.kind === "other" ? "Use it here" : "Take control"}
        </Button>
      </div>
      <Dialog
        open={current}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <div className="grid gap-1 pr-7">
            <DialogTitle>Take control?</DialogTitle>
            <DialogDescription>
              {confirm?.kind === "other" ? "Control ends on " + confirm.device + ". " : ""}
              The Bot pauses on this Computer. You can give control back at any time.
            </DialogDescription>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => setConfirm(undefined)}>
              Cancel
            </Button>
            <Button disabled={!current} onClick={() => void act()}>
              Take control
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function controlLabel(state?: ScreenControl) {
  switch (state?.kind) {
    case "other":
      return "You have control on " + state.device;
    case "mine":
      return "You have control";
    case "idle":
      return "Still there? Control ends in " + state.seconds + " seconds";
    default:
      return "View only";
  }
}
