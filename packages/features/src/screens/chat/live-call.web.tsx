import { messageText } from "@duckbot/domain";
import { useApiClient } from "@duckbot/data";
import { ActionDialog, Button, DuckAvatar, Spinner, toast } from "@duckbot/ui";
import { liveAdapter } from "@duckbot/data/live-call";
import { useRealtimeChat } from "@tanstack/ai-react";
import { MessageSquare, Mic, MicOff, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";
import type { LiveCallCloseReason, LiveCallProps, LiveCallCardProps } from "./live-call.types";

type Recovery = {
  until: number;
  timer?: ReturnType<typeof setTimeout>;
  limit?: ReturnType<typeof setTimeout>;
};

const NOTICE = "live.openai.tools";
const bars = [4, 24, 9, 6, 11, 16, 20, 26, 13, 7, 15, 5, 10, 28, 14, 21, 8, 5, 11, 6];

export function LiveCall({ bot, name, character, voice, onConnected, onClose }: LiveCallProps) {
  const api = useApiClient();
  const user = useUserText();
  const [joining, setJoining] = useState(() => !!user.get(NOTICE));
  const [muted, setMuted] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const ended = useRef(false);
  const connected = useRef(false);
  const [again, setAgain] = useState(false);
  const [callId] = useState(() => crypto.randomUUID());
  const started = useRef(0);
  const retry = useRef<Recovery | null>(null);
  const mute = useRef(false);
  function cancelRetry() {
    clearTimeout(retry.current?.timer);
    clearTimeout(retry.current?.limit);
    retry.current = null;
  }
  useEffect(() => () => cancelRetry(), []);
  // A channel can close before React renders the last finalized message.
  const words = useRef<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [adapter] = useState(() => liveAdapter(api, bot, setWaiting, () => mute.current));
  const chat = useRealtimeChat({
    adapter,
    voice,
    instructions: `You are ${name}, an AI voice in Duck Bot. Use one tool at a time. Speech cannot approve an action. Wait for the server result. Never retry a refused or interrupted action.`,
    getToken: async () => {
      const [{ token, expiresAt, model, context }, tools] = await Promise.all([
        api.liveToken(bot, retry.current ? words.current.join("\n\n") : undefined),
        api.liveTools(bot),
      ]);
      if (expiresAt <= Date.now() || ended.current || !user.isOpen) throw new Error("Call unavailable");
      return {
        token,
        expiresAt,
        provider: "openai",
        config: { model, tools, ...(context ? { instructions: context } : {}) },
      };
    },
    onMessage: (message) => {
      const text = message.parts
        .map((part) => (part.type === "audio" ? part.transcript : part.type === "text" ? part.content : ""))
        .join("")
        .trim();
      if (text) words.current.push((message.role === "user" ? "You" : name) + ": " + text);
    },
    onConnect: () => {
      if (ended.current || (retry.current && Date.now() >= retry.current.until)) {
        finish("ended");
        return;
      }
      cancelRetry();
      setAgain(false);
      if (!connected.current) started.current = Date.now();
      connected.current = true;
      user.set(NOTICE, "1");
      onConnected?.();
    },
    onError: (error) => {
      if (connected.current && error.name === "OpenAIRealtimeEventError") return;
      if (!connected.current) {
        finish(error.message.includes("Microphone access required") ? "blocked" : "failed");
        return;
      }
      if (ended.current || retry.current) return;
      setWaiting(false);
      setAgain(true);
      const attempt: Recovery = { until: Date.now() + 60000 };
      retry.current = attempt;
      attempt.limit = setTimeout(() => finish("ended"), 60000);
      const schedule = async (delay: number) => {
        await disconnect();
        if (retry.current !== attempt) return;
        attempt.timer = setTimeout(() => {
          if (retry.current !== attempt) return;
          if (Date.now() >= attempt.until) {
            finish("ended");
            return;
          }
          void connect().catch(() => {
            if (retry.current === attempt) void schedule(5000);
          });
        }, delay);
      };
      void schedule(1000);
    },
  });
  const { connect, disconnect, status } = chat;
  useEffect(() => {
    const leave = () => {
      cancelRetry();
      ended.current = true;
      void disconnect();
      onClose();
    };
    const forget = user.onClose(leave);
    window.addEventListener("pagehide", leave);
    return () => {
      forget();
      window.removeEventListener("pagehide", leave);
    };
  }, [user, disconnect, onClose]);
  useEffect(() => {
    if (!joining) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled && !ended.current)
        void connect().catch(() => {
          /* onError handles the failure. */
        });
    });
    return () => {
      cancelled = true;
    };
  }, [joining, connect]);
  useEffect(() => {
    if (!connected.current) return;
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [status]);
  function finish(reason?: LiveCallCloseReason) {
    if (ended.current) return;
    cancelRetry();
    ended.current = true;
    void disconnect();
    onClose(reason);
    if (connected.current)
      void api
        .saveCall(bot, words.current.join("\n\n"), {
          id: callId,
          seconds: Math.max(0, Math.floor((Date.now() - started.current) / 1000)),
          lost: reason === "ended",
        })
        .catch(() => toast.error("Couldn’t save the words of this call."));
  }
  const end = () => finish();
  if (status !== "connected" && !again)
    return (
      <ActionDialog
        open
        wide
        title={"Talk with " + name}
        onOpenChange={(open) => {
          if (!open) end();
        }}
        description="You hear an AI voice. OpenAI gets the sound, tool descriptions and tool results."
        primaryAction={{
          label: "Start",
          loading: joining,
          loadingLabel: "Connecting…",
          cancelWhileLoading: true,
          onAction: () => setJoining(true),
        }}
        secondaryAction={{ label: "Not now", onAction: end }}
      >
        <div className="divide-y rounded-surface border px-3.5 text-sm font-medium shadow-sm">
          <div className="flex items-center gap-3 py-3.5">
            <MessageSquare className="size-4 shrink-0" />
            The words are saved in this chat
          </div>
          <div className="flex items-center gap-3 py-3.5">
            <Mic className="size-4 shrink-0" />
            The sound is not saved
          </div>
          <div className="flex items-center gap-3 py-3.5">
            <ShieldCheck className="size-4 shrink-0" />
            Approvals need a tap
          </div>
        </div>
      </ActionDialog>
    );
  const state = again
    ? "Connecting again…"
    : waiting
      ? "Needs your Approval"
      : muted
        ? "You are muted"
        : chat.mode === "thinking"
          ? "Thinking…"
          : chat.mode === "speaking"
            ? "Speaking"
            : "Listening";
  const level = chat.mode === "speaking" ? chat.outputLevel : chat.inputLevel;
  return (
    <div className="w-full max-w-chat-column rounded-4xl bg-card px-3 py-4 text-sm shadow-md ring-1 ring-border md:px-4">
      {captions ? (
        <div aria-live="polite" className="mb-3 max-h-32 overflow-auto whitespace-pre-wrap">
          {chat.pendingAssistantTranscript ??
            chat.pendingUserTranscript ??
            words.current.at(-1) ??
            "Waiting for words…"}
        </div>
      ) : null}
      <div className="flex items-center gap-2 md:gap-4">
        <DuckAvatar character={character} size={48} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p role="status" className="font-medium">
            {state}
          </p>
          <p className="text-muted-foreground">
            {again ? (
              "The call stays open for a minute"
            ) : waiting ? (
              "Tap Approve or Deny"
            ) : (
              <>
                {name} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </>
            )}
          </p>
        </div>
        {again ? (
          <Spinner className="hidden size-6 md:block" />
        ) : (
          <div aria-hidden className="hidden items-center gap-[3px] md:flex">
            {bars.map((height, i) => (
              <span
                key={i}
                className="w-[3px] rounded-full bg-foreground"
                style={{
                  height: waiting || muted || chat.mode === "thinking" ? 3 : Math.min(28, height * (1 + level)),
                }}
              />
            ))}
          </div>
        )}
        <Button
          disabled={again}
          variant={muted ? "default" : "outline"}
          size="icon-lg"
          aria-label={muted ? "Unmute" : "Mute"}
          onClick={() => {
            if (muted) chat.startListening();
            else chat.stopListening();
            mute.current = !muted;
            setMuted(!muted);
          }}
        >
          {muted ? <MicOff /> : <Mic />}
        </Button>
        <Button
          variant="outline"
          size="icon-lg"
          aria-label="Captions"
          aria-pressed={captions}
          onClick={() => setCaptions(!captions)}
        >
          <MessageSquare />
        </Button>
        <Button variant="danger" size="icon-lg" aria-label="End call" onClick={end}>
          <X />
        </Button>
      </div>
    </div>
  );
}

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [
    minutes && minutes + (minutes === 1 ? " minute" : " minutes"),
    rest || !minutes ? rest + (rest === 1 ? " second" : " seconds") : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function LiveCallCard({ bot, call, text }: LiveCallCardProps) {
  const api = useApiClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState<string>();
  const words = text.replace(/^Live Call\n\n/, "");
  const replies = words.split("\n\n").filter((line) => !line.startsWith("You: "));
  const result = call.lost
    ? "Connection lost"
    : words === "No words."
      ? "No words"
      : (replies.at(-1)?.replace(/^[^:]{1,128}: /, "") ?? "Words saved");
  async function read() {
    if (!open && !full && call.count > 1) {
      setBusy(true);
      try {
        const rows = await api.listMessages(bot, undefined, "call:" + call.id);
        if (rows.length !== call.count) throw new Error("Missing words");
        setFull(rows.map((m) => messageText(m).replace(/^Live Call\n\n/, "")).join("\n\n"));
      } catch {
        toast.error("Couldn’t load the words of this call.");
        return;
      } finally {
        setBusy(false);
      }
    }
    setOpen(!open);
  }
  return (
    <div className="w-full rounded-surface border bg-card p-1 text-sm shadow-sm">
      <div className="flex flex-col gap-1 px-3 py-2.5">
        <p className="font-medium">Call ended</p>
        <p className="truncate text-muted-foreground">
          {duration(call.seconds)} · {result}
        </p>
      </div>
      <div className="p-2">
        <Button size="sm" aria-expanded={open} disabled={busy} onClick={() => void read()}>
          {open ? "Hide the words" : "Read the words"}
        </Button>
      </div>
      {open ? (
        <div className="max-h-[50vh] overflow-auto whitespace-pre-wrap px-3 pb-3 [overflow-wrap:anywhere]">
          {full ?? words}
        </div>
      ) : null}
    </div>
  );
}
