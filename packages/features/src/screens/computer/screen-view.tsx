import { ApiError, useApiClient, usePlatform } from "@duckbot/data";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Icon } from "@duckbot/ui";
import { Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigation } from "../../navigation";
import { useOverlayNavigation } from "../settings/navigation";

export function OpenScreen({ bot }: { bot: string }) {
  const nav = useOverlayNavigation();
  if (usePlatform().kind === "mobile") return null;
  return (
    <Button variant="outline" onClick={() => nav.navigate("/chat/" + bot + "?view=screen")}>
      Open
    </Button>
  );
}

export function ScreenView({ bot }: { bot: string }) {
  const nav = useNavigation();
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
          key={attempt}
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
  bot,
  close,
  retry,
  fit,
  toggle,
}: {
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
    async function connect() {
      const [settings, view] = await Promise.all([api.getBotSettings(bot), api.getComputers()]);
      if (stopped) return;
      const box = (view.sandboxes ?? [view.computer]).find(
        (b) => (b.account ?? "PRIMARY") === (settings.sandboxAccount ?? "PRIMARY"),
      );
      if (settings.execution !== "computer" || !box?.computer || !box.capabilities?.screenView || surface === "mobile")
        return end();
      setName(box.computer.name);
      const scope = { bot, targetId: box.computer.id, surface, mode: "view" } as const;
      const grant = await api.screen({ ...scope, action: "issue" });
      if (stopped || grant.kind !== "grant") return;
      const session = await api.screen({ ...scope, action: "connect", key: grant.key });
      if (session.kind !== "picture") return end();
      const bound = { ...scope, key: session.key };
      disconnect = () => void api.screen({ ...bound, action: "disconnect" }).catch(() => undefined);
      if (stopped) return stop();
      deadline = Date.now() + session.remaining;
      setPicture(session.picture);
      setStatus("Connected");
      async function refresh() {
        if (stopped) return;
        const controller = new AbortController();
        frame = controller;
        const timeout = setTimeout(() => controller.abort(), 3000);
        try {
          const result = await api.screen({ ...bound, action: "frame" }, controller.signal);
          if (stopped) return;
          if (result.kind !== "picture" || Date.now() >= deadline) return end();
          deadline = Math.min(deadline, Date.now() + result.remaining);
          setPicture(result.picture);
          setStatus("Connected");
        } catch (error) {
          if (stopped) return;
          if (error instanceof ApiError && error.status < 500) return end();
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
  }, [api, bot, surface]);
  const lost = status === "Connecting again…";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-popover px-4 py-2 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <Icon as={Monitor} className="size-4" />
          <DialogTitle className="truncate">{name}</DialogTitle>
        </div>
        <DialogDescription role="status" className="text-sm">
          {status}
          {lost ? " You see an older picture" : ""}
        </DialogDescription>
        <span className="text-sm tabular-nums">
          View only · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} left
        </span>
        {picture ? (
          <Button variant="outline" onClick={toggle}>
            {fit ? "Actual size" : "Fit"}
          </Button>
        ) : null}
        <Button onClick={close}>Disconnect</Button>
      </div>
      {picture ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <img
            alt="Computer screen"
            className={fit ? "size-full object-contain" : "mx-auto max-w-none"}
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
    </>
  );
}
