import { useApiClient } from "@duckbot/data";
import { ActionDialog, Button, DuckAvatar, toast } from "@duckbot/ui";
import { liveAdapter } from "@duckbot/data/live-call";
import { useRealtimeChat } from "@tanstack/ai-react";
import { MessageSquare, Mic, MicOff, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";
import type { LiveCallCloseReason, LiveCallProps } from "./live-call.types";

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
  // A channel can close before React renders the last finalized message.
  const words = useRef<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [adapter] = useState(() => liveAdapter(api, bot, setWaiting));
  const chat = useRealtimeChat({
    adapter,
    voice,
    instructions: `You are ${name}, an AI voice in Duck Bot. Use one tool at a time. Speech cannot approve an action. Wait for the server result. Never retry a refused or interrupted action.`,
    getToken: async () => {
      const [{ token, expiresAt, model }, tools] = await Promise.all([api.liveToken(bot), api.liveTools(bot)]);
      if (expiresAt <= Date.now() || ended.current || !user.isOpen) throw new Error("Call unavailable");
      return { token, expiresAt, provider: "openai", config: { model, tools } };
    },
    onMessage: (message) => {
      const text = message.parts
        .map((part) => (part.type === "audio" ? part.transcript : part.type === "text" ? part.content : ""))
        .join("")
        .trim();
      if (text) words.current.push((message.role === "user" ? "You" : name) + ": " + text);
    },
    onConnect: () => {
      connected.current = true;
      user.set(NOTICE, "1");
      onConnected?.();
    },
    onError: (error) => {
      if (connected.current && error.name === "OpenAIRealtimeEventError") return;
      finish(connected.current ? "ended" : error.message.includes("Microphone access required") ? "blocked" : "failed");
    },
  });
  const { connect, disconnect, status } = chat;
  useEffect(() => {
    const leave = () => {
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
    if (status !== "connected") return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [status]);
  function finish(reason?: LiveCallCloseReason) {
    if (ended.current) return;
    ended.current = true;
    void disconnect();
    onClose(reason);
    if (connected.current && words.current.length)
      void api
        .saveCall(bot, words.current.join("\n\n"))
        .catch(() => toast.error("Couldn’t save the words of this call."));
  }
  const end = () => finish();
  if (status !== "connected")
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
  const state = waiting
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
          <p className="truncate text-muted-foreground">
            {waiting ? (
              "Tap Approve or Deny"
            ) : (
              <>
                {name} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </>
            )}
          </p>
        </div>
        <div aria-hidden className="hidden items-center gap-[3px] md:flex">
          {bars.map((height, i) => (
            <span
              key={i}
              className="w-[3px] rounded-full bg-foreground"
              style={{ height: waiting || muted || chat.mode === "thinking" ? 3 : Math.min(28, height * (1 + level)) }}
            />
          ))}
        </div>
        <Button
          variant={muted ? "default" : "outline"}
          size="icon-lg"
          aria-label={muted ? "Unmute" : "Mute"}
          onClick={() => {
            if (muted) chat.startListening();
            else chat.stopListening();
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
