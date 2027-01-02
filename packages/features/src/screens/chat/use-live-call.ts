import { messageText } from "@duckbot/domain";
import { useApiClient, usePlatform, type LiveAudio } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { liveAdapter } from "@duckbot/data/live-call";
import { useRealtimeChat } from "@tanstack/ai-react";
import { useEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";
import { useNavigation } from "../../navigation";
import { newId } from "./new-id";
import type { LiveCallCloseReason, LiveCallProps, LiveCallCardProps } from "./live-call.types";

type Recovery = {
  until: number;
  timer?: ReturnType<typeof setTimeout>;
  limit?: ReturnType<typeof setTimeout>;
};

const NOTICE = "live.openai.tools";

export function useLiveCall({ bot, name, voice, onConnected, onClose }: LiveCallProps) {
  const api = useApiClient();
  const user = useUserText();
  const platform = usePlatform();
  const { focused } = useNavigation();
  const audio = useRef<LiveAudio | undefined>(undefined);
  function release() {
    audio.current?.release();
    audio.current = undefined;
  }
  const [joining, setJoining] = useState(() => !platform.prepareLiveCall && !!user.get(NOTICE));
  const [muted, setMuted] = useState(false);
  const [captions, setCaptions] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const ended = useRef(false);
  const connected = useRef(false);
  const [again, setAgain] = useState(false);
  const [callId] = useState(newId);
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
  const [approvalId, setApprovalId] = useState<string>();
  const [adapter] = useState(() =>
    liveAdapter(
      api,
      bot,
      (pending, id) => {
        setWaiting(pending);
        setApprovalId(id);
      },
      () => mute.current,
      () => audio.current,
    ),
  );
  const chat = useRealtimeChat({
    adapter,
    voice,
    instructions: `You are ${name}, an AI voice in Duck Bot. Use one tool at a time. Speech cannot approve an action. Wait for the server result. Never retry a refused or interrupted action.`,
    getToken: async () => {
      if (platform.prepareLiveCall && !audio.current) {
        const session = await platform.prepareLiveCall(() => finish("interrupted"));
        if (ended.current || !user.isOpen) {
          session.release();
          throw new Error("Call unavailable");
        }
        audio.current = session;
      }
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
      release();
      onClose();
    };
    const forget = user.onClose(leave);
    if (!platform.prepareLiveCall) window.addEventListener("pagehide", leave);
    return () => {
      forget();
      if (!platform.prepareLiveCall) window.removeEventListener("pagehide", leave);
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
    release();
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
  useEffect(() => {
    if (platform.prepareLiveCall && focused === false) finish("interrupted");
  }, [focused, platform]);
  useEffect(() => {
    ended.current = false;
    return () => {
      ended.current = true;
      release();
    };
  }, []);
  const end = () => finish();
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
  function toggleMute() {
    if (muted) chat.startListening();
    else chat.stopListening();
    mute.current = !muted;
    setMuted(!muted);
  }
  const caption =
    chat.pendingAssistantTranscript ?? chat.pendingUserTranscript ?? words.current.at(-1) ?? "Waiting for words…";
  return {
    joining,
    start: () => setJoining(true),
    active: status === "connected" || again,
    state,
    level,
    thinking: chat.mode === "thinking",
    again,
    waiting,
    approvalId,
    muted,
    toggleMute,
    captions,
    caption,
    toggleCaptions: () => setCaptions(!captions),
    seconds,
    end,
  };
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

export function useLiveCallCard({ bot, call, text }: LiveCallCardProps) {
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
  return { open, busy, read, words: full ?? words, summary: duration(call.seconds) + " · " + result };
}
