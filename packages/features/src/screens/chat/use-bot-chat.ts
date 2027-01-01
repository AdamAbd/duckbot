import {
  ApiError,
  DUCKBOT_EVENTS,
  chatPosition,
  applyChatChange,
  createLiveStore,
  checkChatPosition,
  queryKeys,
  readSessionAgain,
  showRingCount,
  useApiClient,
  useApprovals,
  useCodingRuns,
  useLiveInvalidation,
  useLiveNotifications,
  useLiveState,
  useMessages,
  useChatHistory,
  usePlatform,
  useStopRun,
  useTurns,
} from "@duckbot/data";
import { MAX_USER_MESSAGE_CHARS, userMessageId, type CodingRun, type Quote, type TurnState } from "@duckbot/domain";
import { useChat } from "@tanstack/ai-react";
import { focusManager, onlineManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@duckbot/ui";
import { useUserText } from "../../app/config";
import { useNavigation } from "../../navigation";
import type { ReadyMessage } from "./chat-uploads";
import { BotSocket, messageProps, newId, type SocketStatus } from "./bot-socket";
import { surfaceLoad } from "../bots/surface-load";
import { useOutbox, type Deliver } from "./outbox";
import type { OverlayMessage, PendingUserMessage, ThreadInput } from "./thread-model";

/**
 * Chat state of one Bot thread. Server truth (messages, turns, Approvals over HTTP, refreshed by
 * live events) plus a live overlay of the streaming reply from `useChat` over one persistent
 * socket. Every send, steer, retry, edit and stop goes through the socket or REST; the hook never
 * marks anything done on its own.
 *
 * `draftKey` is the key of the Composer draft. The outbox with this key keeps each User message until
 * the server confirms it.
 */
export function useBotChat(bot: string, draftKey = `bot.${bot}`, threadId = "main") {
  const api = useApiClient();
  const platform = usePlatform();
  const qc = useQueryClient();
  const nav = useNavigation();
  const userText = useUserText();
  const { outbox, items: unsent } = useOutbox(draftKey);
  const socket = useMemo(
    () =>
      new BotSocket({
        api,
        bot,
        bearer: platform.tokens !== null,
        maySend: () => userText.isOpen,
        onClosed: (event) => readSessionAgain(qc, event),
      }),
    [api, bot, platform.tokens, qc, userText],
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
        if (wasOpen.current && platform.kind !== "mobile") {
          for (const queryKey of [queryKeys.conversations, queryKeys.allDesk, queryKeys.allTasks])
            void qc.invalidateQueries({ queryKey });
          void qc.invalidateQueries({
            queryKey: queryKeys.bot(bot),
            predicate: ({ queryKey: [, , kind] }) =>
              kind !== "history" && kind !== "messages" && kind !== "turns" && kind !== "suggestions",
          });
          void qc.invalidateQueries({ queryKey: queryKeys.bots, exact: true });
        }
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
      if (!event) {
        if (chunk.name.startsWith("duckbot.")) {
          checkChatPosition(qc, queryKeys.messages(bot, threadId), undefined);
          checkChatPosition(qc, queryKeys.turns(bot, threadId), undefined);
        }
        return;
      }
      applyChatChange(qc, bot, event);
      if (event.name === DUCKBOT_EVENTS.hello) {
        checkChatPosition(qc, queryKeys.messages(bot, threadId), event.value.position);
        checkChatPosition(qc, queryKeys.turns(bot, threadId), event.value.position);
      } else if (event.name === DUCKBOT_EVENTS.ringUpdated) {
        showRingCount(qc, event.value);
      } else if (event.name === DUCKBOT_EVENTS.secretRequested) {
        setLiveSecrets((s) => ({ ...s, [event.value.requestId]: event.value.runId ?? null }));
      } else if (event.name === DUCKBOT_EVENTS.secretUpdated) {
        void qc.invalidateQueries({ queryKey: queryKeys.secretRequest(event.value.requestId) });
      } else if (event.name === DUCKBOT_EVENTS.steerRead) {
        setReadIds((s) => new Set([...s, ...event.value.messageIds]));
      } else if (event.name === DUCKBOT_EVENTS.error) {
        toast.error(event.value.message);
      }
    });
    // The server uses open chat sockets to suppress Approval alerts. Closing this
    // socket keeps the Run alive. Reopening it refreshes the chat and pending sends.
    const mobile = platform.kind === "mobile";
    // Expo keeps earlier screens mounted. Only the top chat may reconnect on return.
    // Leave after the server confirms any User message already on its way.
    const activeRoute = !mobile || nav.focused !== false;
    const sync = () => {
      if (!activeRoute || (mobile && !focusManager.isFocused())) socket.leave();
      else if (mobile && !onlineManager.isOnline()) {
        socket.stop();
        setStatus("reconnecting");
      } else socket.start();
    };
    const unsubscribe = mobile ? focusManager.subscribe(sync) : undefined;
    const network = mobile ? onlineManager.subscribe(sync) : undefined;
    sync();
    return () => {
      network?.();
      unsubscribe?.();
      offStatus();
      offChunk();
      socket.leave();
    };
  }, [socket, store, qc, bot, threadId, platform.kind, nav.focused]);

  // Desk changes the Bot reports while this thread is open: a toast on web and mobile. The Desktop app has its
  // own alerts on every page (`DesktopAlerts`).
  useLiveNotifications(store, (n) => {
    if (platform.kind === "desktop") return;
    toast(n.title, {
      ...(n.body ? { description: n.body } : {}),
      action: { label: "Open", onClick: () => nav.navigate(`/desk?item=${encodeURIComponent(n.deskItemId)}`) },
    });
  });

  const connection = useMemo(() => socket.connection(), [socket]);
  const chat = useChat({ connection, threadId, live: true });

  useLiveInvalidation(bot, store, threadId);
  const live = useLiveState(store);
  const messages = useMessages(bot, threadId);
  const history = useChatHistory(bot, threadId, messages.data ?? [], nav.search["message"] ?? nav.search["messageId"]);
  const turns = useTurns(bot, threadId);
  const approvals = useApprovals(bot);
  const codingRunsQuery = useCodingRuns(bot);
  const stop = useStopRun(bot);

  // Ids that were ever persisted: a retry deletes the old reply; the overlay must not bring it back.
  const everPersisted = useRef(new Set<string>());
  for (const m of messages.data ?? []) everPersisted.current.add(m.id);

  // Drop optimistic and unsent messages once the server has them.
  useEffect(() => {
    const saved = new Set((messages.data ?? []).map((m) => m.id));
    for (const { key } of outbox.getItems()) {
      if (!saved.has(userMessageId(key))) continue;
      socket.confirm(key);
      outbox.remove(key);
    }
    setPending((list) => {
      const next = list.filter((p) => !saved.has(userMessageId(p.runId)));
      return next.length === list.length ? list : next;
    });
  }, [messages.data, outbox, socket, unsent]);

  // Messages from before the User left this chat are only in the outbox.
  const allPending = useMemo(() => {
    const failed = new Set(unsent.flatMap((i) => (i.status === "failed" ? [i.key] : [])));
    const shown = pending.filter((p) => !failed.has(p.runId));
    const known = new Set(shown.map((p) => p.runId));
    const others = unsent
      .filter((i) => i.status === "sending" && !known.has(i.key))
      .map(({ key, text, quote, createdAt }) => ({ runId: key, text, quote, createdAt }));
    return [...shown, ...others].sort((a, b) => a.createdAt - b.createdAt);
  }, [pending, unsent]);

  const mergedTurns = useMemo(() => {
    const byRun = new Map<string, ThreadInput["turns"][number]>();
    for (const t of turns.data ?? []) byRun.set(t.runId, t);
    const savedPosition = chatPosition(turns.data);
    for (const t of Object.values(live.turns)) {
      // A late status cannot replace a newer Turn or bring back Stop.
      if (savedPosition !== undefined && t.position !== undefined && savedPosition >= t.position) continue;
      if (t.threadId !== threadId) continue;
      const http = byRun.get(t.runId) as TurnState | undefined;
      byRun.set(t.runId, {
        ...http,
        ...t,
        origin: t.origin as TurnState["origin"],
        steps: t.steps.length > 0 ? t.steps : (http?.steps ?? []),
        pictures: t.pictures ?? http?.pictures,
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
    return (
      mergedTurns
        .filter((t) => t.status === "working" || t.status === "waiting")
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null
    );
  }, [mergedTurns]);

  // Stopping… lasts until the server confirms the turn ended.
  useEffect(() => {
    if (stopping.size === 0) return;
    const still = [...stopping].filter((r) => mergedTurns.some((t) => t.runId === r && t.status === "working"));
    if (still.length !== stopping.size) setStopping(new Set(still));
  }, [mergedTurns, stopping]);

  const deliver: Deliver = useCallback(
    async (text, runId, quote, project) => {
      // A frame that is too large can close the socket, so it must not go out again and again.
      if (text.length > MAX_USER_MESSAGE_CHARS) throw new ApiError(400, "bad_request", "This message is too long.");
      const off = userText.onClose(() => socket.discard());
      try {
        await socket.deliver({ text, runId, threadId, forwardedProps: messageProps({ project, quote }) });
      } finally {
        off();
      }
    },
    [socket, threadId, userText],
  );
  /** The outbox has the message before `first` starts, so the message stays when the User leaves the chat. */
  const { open: openPage } = history;
  const send = useCallback(
    ({ text, project, quote }: ReadyMessage, first?: () => Promise<unknown>) => {
      openPage(undefined);
      const key = newId("run");
      setPending((list) => [...list, { runId: key, text, quote, createdAt: Date.now() }]);
      outbox.send({ key, markdown: text, text, quote, ...(project ? { project } : {}) }, async (...message) => {
        await first?.().catch(() => {});
        await deliver(...message);
      });
    },
    [outbox, deliver, openPage],
  );
  const resend = useCallback(
    (key: string) => {
      const item = outbox.getItems().find((i) => i.key === key);
      if (!item) return;
      const { text, quote, createdAt } = item;
      setPending((list) => [...list.filter((p) => p.runId !== key), { runId: key, text, quote, createdAt }]);
      outbox.retry(key, deliver);
    },
    [outbox, deliver],
  );
  const discard = useCallback(
    (key: string) => {
      setPending((list) => list.filter((p) => p.runId !== key));
      outbox.remove(key);
    },
    [outbox],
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
    load: messages.data ? "ready" : surfaceLoad(messages) === "loading" ? "loading" : "failed",
    turnsReady: turns.data !== undefined,
    turnsFailed: Boolean(turns.error) || turns.fetchStatus === "paused",
    retryTurns: () => void turns.refetch(),
    refreshFailed: Boolean(messages.error),
    refetchAll,
    history,
    input: {
      messages: history.messages,
      turns: history.detached ? history.turns : [...history.turns, ...mergedTurns],
      approvals: approvals.data ?? [],
      approvalStatus: live.approvals,
      overlay: history.detached ? [] : overlay,
      everPersisted: everPersisted.current,
      removedIds: live.removedIds,
      pending: history.detached ? [] : allPending,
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
    failed: unsent.filter((i) => i.status === "failed"),
    resend,
    discard,
    retry,
    edit,
    stop: stopActive,
  };
}
