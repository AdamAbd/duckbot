import {
  DUCKBOT_EVENTS,
  activeTurn,
  createLiveStore,
  queryKeys,
  useApiClient,
  useApprovals,
  useCodingRuns,
  useLiveInvalidation,
  useLiveNotifications,
  useLiveState,
  useMessages,
  usePlatform,
  useStopRun,
  useTurns,
} from "@duckbot/data";
import type { CodingRun, Quote, TurnState } from "@duckbot/domain";
import { useChat } from "@tanstack/ai-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@duckbot/ui";
import type { OutgoingMessage } from "./chat-uploads";
import { BotSocket, messageProps, type SocketStatus } from "./bot-socket";
import type { OverlayMessage, PendingUserMessage, ThreadInput } from "./thread-model";

/**
 * Chat state of one Bot thread. Server truth (messages, turns, Approvals over HTTP, refreshed by
 * live events) plus a live overlay of the streaming reply from `useChat` over one persistent
 * socket. Every send, steer, retry, edit and stop goes through the socket or REST; the hook never
 * marks anything done on its own.
 */
export function useBotChat(bot: string, threadId = "main") {
  const api = useApiClient();
  const platform = usePlatform();
  const qc = useQueryClient();
  const socket = useMemo(
    () => new BotSocket({ api, bot, bearer: platform.tokens !== null }),
    [api, bot, platform.tokens],
  );
  const store = useMemo(() => createLiveStore(), [socket]);
  const [status, setStatus] = useState<SocketStatus>(socket.status);
  const [runErrors, setRunErrors] = useState<Record<string, string>>({});
  const [liveSecrets, setLiveSecrets] = useState<Record<string, string | null>>({});
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pending, setPending] = useState<PendingUserMessage[]>([]);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const wasOpen = useRef(false);

  useEffect(() => {
    const offStatus = socket.onStatus((s) => {
      setStatus(s);
      if (s === "open") {
        // After a reconnect, refetch what may have changed while the socket was down.
        if (wasOpen.current) void qc.invalidateQueries({ queryKey: ["bots", bot] });
        // The first time, only the thread: the cache can be older than the socket, which sends only new events.
        else
          for (const queryKey of [queryKeys.messages(bot, threadId), queryKeys.turns(bot, threadId)])
            void qc.invalidateQueries({ queryKey });
        wasOpen.current = true;
      }
    });
    const offChunk = socket.onChunk((chunk, runId) => {
      if (chunk.type === "RUN_ERROR") {
        const run = typeof chunk.runId === "string" ? chunk.runId : runId;
        if (run) setRunErrors((e) => ({ ...e, [run]: typeof chunk.code === "string" ? chunk.code : "error" }));
        return;
      }
      if (chunk.type !== "CUSTOM" || typeof chunk.name !== "string") return;
      const event = store.dispatch(chunk.name, chunk.value);
      if (!event) return;
      if (event.name === DUCKBOT_EVENTS.secretRequested) {
        setLiveSecrets((s) => ({ ...s, [event.value.requestId]: event.value.runId ?? null }));
      } else if (event.name === DUCKBOT_EVENTS.secretUpdated) {
        void qc.invalidateQueries({ queryKey: queryKeys.secretRequest(event.value.requestId) });
      } else if (event.name === DUCKBOT_EVENTS.steerRead) {
        setReadIds((s) => new Set([...s, ...event.value.messageIds]));
      } else if (event.name === DUCKBOT_EVENTS.error) {
        toast.error(event.value.message);
      }
    });
    socket.start();
    return () => {
      offStatus();
      offChunk();
      socket.stop();
    };
  }, [socket, store, qc, bot, threadId]);

  // Desk changes the Bot reports while this thread is open: a toast on web and mobile, a native
  // notification on Desktop (Phase 1: no action buttons; a click focuses the app).
  useLiveNotifications(store, (n) => {
    if (platform.kind === "desktop") {
      void platform.notify({
        title: n.title,
        ...(n.body ? { body: n.body } : {}),
        // M8: native Approve / Deny on "Needs you" Approvals (the server still decides).
        ...(n.kind === "approval-needed" && n.deskItemId && !n.openOnly
          ? { approval: { deskItemId: n.deskItemId, bot } }
          : {}),
      });
    } else toast(n.title, n.body ? { description: n.body } : undefined);
  });

  const connection = useMemo(() => socket.connection(), [socket]);
  const chat = useChat({ connection, threadId, live: true });

  useLiveInvalidation(bot, store, threadId);
  const live = useLiveState(store);
  const messages = useMessages(bot, threadId);
  const turns = useTurns(bot, threadId);
  const approvals = useApprovals(bot);
  const codingRunsQuery = useCodingRuns(bot);
  const stop = useStopRun(bot);

  // Ids that were ever persisted: a retry deletes the old reply; the overlay must not bring it back.
  const everPersisted = useRef(new Set<string>());
  for (const m of messages.data ?? []) everPersisted.current.add(m.id);

  // Drop optimistic messages once the server has them.
  useEffect(() => {
    const persisted = messages.data ?? [];
    setPending((list) => {
      const next = list.filter(
        (p) =>
          !persisted.some(
            (m) =>
              m.role === "user" &&
              (m.runId === p.runId ||
                (Date.parse(m.createdAt) >= p.createdAt - 5000 &&
                  m.parts.some((x) => x.type === "text" && x.content === p.text))),
          ),
      );
      return next.length === list.length ? list : next;
    });
  }, [messages.data]);

  const mergedTurns = useMemo(() => {
    const byRun = new Map<string, ThreadInput["turns"][number]>();
    for (const t of turns.data ?? []) byRun.set(t.runId, t);
    for (const t of Object.values(live.turns)) {
      if (t.threadId !== threadId) continue;
      const http = byRun.get(t.runId) as TurnState | undefined;
      byRun.set(t.runId, {
        ...http,
        ...t,
        origin: t.origin as TurnState["origin"],
        steps: t.steps.length > 0 ? t.steps : (http?.steps ?? []),
        assistantMessageId: http?.assistantMessageId ?? null,
      });
    }
    return [...byRun.values()];
  }, [turns.data, live.turns, threadId]);

  const overlay: OverlayMessage[] = useMemo(
    () =>
      chat.messages
        .filter((m) => m.role === "assistant")
        .map((m) => ({ ...(m as unknown as OverlayMessage), runId: socket.runOf(m.id) })),
    [chat.messages, socket],
  );

  const active = useMemo(() => {
    const fromLive = activeTurn(live, threadId);
    if (fromLive) return fromLive;
    return mergedTurns.find((t) => t.status === "working" || t.status === "waiting") ?? null;
  }, [live, threadId, mergedTurns]);

  // Stopping… lasts until the server confirms the turn ended.
  useEffect(() => {
    if (stopping.size === 0) return;
    const still = [...stopping].filter((r) => mergedTurns.some((t) => t.runId === r && t.status === "working"));
    if (still.length !== stopping.size) setStopping(new Set(still));
  }, [mergedTurns, stopping]);

  const send = useCallback(
    ({ text, project, quote }: Pick<OutgoingMessage, "text" | "project" | "quote">) => {
      const runId = socket.sendText({
        text,
        threadId,
        forwardedProps: messageProps({ project, quote }),
      });
      setPending((list) => [...list, { runId, text, quote, createdAt: Date.now() }]);
      return runId;
    },
    [socket, threadId],
  );
  const retry = useCallback(() => socket.retry(threadId), [socket, threadId]);
  const edit = useCallback(
    (messageId: string, text: string, quote?: Quote) => socket.edit(messageId, text, quote, threadId),
    [socket, threadId],
  );
  const stopActive = useCallback(() => {
    if (!active) return;
    const runId = active.runId;
    setStopping((s) => new Set([...s, runId]));
    socket.abort(runId);
    stop.mutate(runId, {
      onError: () => {
        setStopping((s) => new Set([...s].filter((r) => r !== runId)));
        toast.error("Couldn't stop. Try again.");
      },
    });
  }, [active, socket, stop]);

  // Stored Runs plus the newest live state from this socket, only those of this thread.
  const liveCodingRuns = live.codingRuns;
  const codingRuns = useMemo(() => {
    const byId = new Map<string, CodingRun>();
    for (const r of codingRunsQuery.data ?? []) byId.set(r.id, r);
    for (const r of Object.values(liveCodingRuns ?? {})) byId.set(r.id, r);
    return [...byId.values()].filter((r) => r.threadId === threadId);
  }, [codingRunsQuery.data, liveCodingRuns, threadId]);

  const refetchAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.messages(bot, threadId) });
    void qc.invalidateQueries({ queryKey: queryKeys.turns(bot, threadId) });
  }, [qc, bot, threadId]);

  return {
    status,
    loading: messages.isPending || turns.isPending,
    loadError: messages.error ?? turns.error,
    refetchAll,
    input: {
      messages: messages.data ?? [],
      turns: mergedTurns,
      approvals: approvals.data ?? [],
      approvalStatus: live.approvals,
      overlay,
      everPersisted: everPersisted.current,
      removedIds: live.removedIds,
      pending,
      readIds,
      liveSecrets,
      liveReactions: live.reactions,
      stopping,
      runErrors,
      codingRuns,
    } satisfies Omit<ThreadInput, "mode" | "now">,
    /** Live store of this thread (Coding Agent Run output). */
    store,
    active,
    send,
    retry,
    edit,
    stop: stopActive,
  };
}
