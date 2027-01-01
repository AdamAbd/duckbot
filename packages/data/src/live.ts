import type { CodingRun, Reaction, WorkStep } from "@duckbot/domain";
import {
  DUCKBOT_EVENTS,
  parseDuckbotEvent,
  type CodingOutputValue,
  type ConversationUpdatedValue,
  type DuckbotEvent,
  type NotificationValue,
  type TurnStatusValue,
} from "./ws";

/**
 * Live chat state built from Duck Bot sync events. Feed it from `useChat({ onCustomEvent })`
 * (`store.dispatch(name, value)`) or from raw frames (`store.dispatchFrame(frame)`). It holds only
 * what the WS adds on top of the HTTP queries: the Worked Trace row per turn, `Waiting…` state of
 * steer messages, open Secret request cards, and confirmed Approval states.
 */

export interface LiveTurn extends TurnStatusValue {
  position?: number | undefined;
  steps: WorkStep[];
}

export interface LiveState {
  turns: Record<string, LiveTurn>;
  /** Only status events need a read. The greeting has its own position check. */
  turnRefresh?: string;
  legacyStatus?: TurnStatusValue;
  /** Messages sent while the Bot works and not read yet (show `Waiting…`). */
  waitingMessageIds: string[];
  /** Secret request cards announced on this socket (render from `GET /api/vault/requests/:id`). */
  secretRequestIds: string[];
  /** Server-confirmed Approval states (render cards only from these and `GET .../approvals`). */
  approvals: Record<string, "pending" | "approved" | "denied" | "expired">;
  /** Bumps with each Approval event, also when only the saved result changed: refetch `useApprovals`. */
  approvalVersion?: number;
  /** Bumps when a message was persisted: refetch `useMessages`. */
  threadVersion: Record<string, number>;
  /** Reactions by message id, for a reply that still streams. A saved message has them in `useMessages`. */
  reactions?: Record<string, Reaction[]>;
  /** Message ids and run ids that Retry or Edit deleted on the server. Hide them before the refetch ends. */
  removedIds?: readonly string[];
  /** Bumps when a Desk item was added or changed: refetch `useDesk`. */
  deskVersion: number;
  /** Bumps when the server wrote a new summary of this chat: refetch `useConversations`. */
  conversationVersion?: number;
  /** Newest event that has only a new read position of this chat. */
  conversationRead?: ConversationUpdatedValue;
  /** Newest notification event (toast or Desktop native), with a counter so repeats show again. */
  notification: (NotificationValue & { seq: number }) | null;
  /** M3: newest state of Coding Agent Runs seen on this socket (`duckbot.coding-run`). */
  codingRuns?: Record<string, CodingRun>;
  /** M3: live (redacted) output per Run, in `seq` order, newest {@link LIVE_OUTPUT_LIMIT} chunks. */
  codingOutput?: Record<string, CodingOutputValue[]>;
}

/** Live output chunks kept per Run on a Surface (older chunks: `GET .../coding-runs/:id`). */
export const LIVE_OUTPUT_LIMIT = 500;

export function emptyLiveState(): LiveState {
  return {
    turns: {},
    waitingMessageIds: [],
    secretRequestIds: [],
    approvals: {},
    threadVersion: {},
    deskVersion: 0,
    notification: null,
    codingRuns: {},
    codingOutput: {},
  };
}

export function reduceLive(state: LiveState, event: DuckbotEvent): LiveState {
  switch (event.name) {
    case DUCKBOT_EVENTS.hello: {
      // A Turn that is not in the list ended while the socket was down. The HTTP query has its result.
      const turns = Object.fromEntries(
        Object.entries(state.turns)
          .filter(([, t]) => t.status !== "working" && t.status !== "waiting")
          // `Make again` can end while the socket is down, and the HTTP query has that picture too.
          .map(([id, t]): [string, LiveTurn] => [id, { ...t, pictures: undefined }]),
      );
      for (const t of event.value.activeTurns) {
        turns[t.runId] = { ...t, origin: t.origin, steps: t.steps };
      }
      return { ...state, turns };
    }
    case DUCKBOT_EVENTS.turnStatus: {
      const prev = state.turns[event.value.runId];
      if (event.value.change && prev?.position !== undefined && prev.position >= event.value.change.position)
        return state;
      const turnRefresh =
        event.value.change || event.value.status === "working"
          ? state.turnRefresh
          : `${event.value.runId}:${event.value.status}`;
      return {
        ...state,
        ...(turnRefresh ? { turnRefresh } : {}),
        ...(!event.value.change ? { legacyStatus: event.value } : {}),
        turns: {
          ...state.turns,
          [event.value.runId]: {
            ...event.value,
            change: undefined,
            position: event.value.change?.position,
            steps: event.value.change?.turn.steps ?? prev?.steps ?? [],
          },
        },
      };
    }
    case DUCKBOT_EVENTS.workStep: {
      const step = event.value.step;
      const prev = state.turns[step.runId];
      const steps = prev ? [...prev.steps] : [];
      const i = steps.findIndex((s) => s.id === step.id);
      if (i >= 0) steps[i] = step;
      else steps.push(step);
      const turn: LiveTurn = prev
        ? { ...prev, steps }
        : {
            runId: step.runId,
            threadId: event.value.threadId,
            status: "working",
            step: step.label,
            failedSteps: 0,
            origin: "user",
            parentRunId: null,
            startedAt: step.startedAt,
            endedAt: null,
            steps,
          };
      return { ...state, turns: { ...state.turns, [step.runId]: turn } };
    }
    case DUCKBOT_EVENTS.steer:
      return state.waitingMessageIds.includes(event.value.messageId)
        ? state
        : { ...state, waitingMessageIds: [...state.waitingMessageIds, event.value.messageId] };
    case DUCKBOT_EVENTS.steerRead:
      return {
        ...state,
        waitingMessageIds: state.waitingMessageIds.filter((id) => !event.value.messageIds.includes(id)),
      };
    case DUCKBOT_EVENTS.secretRequested:
      return state.secretRequestIds.includes(event.value.requestId)
        ? state
        : { ...state, secretRequestIds: [...state.secretRequestIds, event.value.requestId] };
    case DUCKBOT_EVENTS.approvalUpdated:
      return {
        ...state,
        approvalVersion: (state.approvalVersion ?? 0) + 1,
        approvals: { ...state.approvals, [event.value.approvalId]: event.value.status },
      };
    case DUCKBOT_EVENTS.reactionUpdated: {
      const { threadId, messageId, reactions } = event.value;
      return {
        ...state,
        reactions: { ...state.reactions, [messageId]: reactions },
        threadVersion: { ...state.threadVersion, [threadId]: (state.threadVersion[threadId] ?? 0) + 1 },
      };
    }
    case DUCKBOT_EVENTS.threadUpdated:
      return {
        ...state,
        threadVersion: event.value.change
          ? state.threadVersion
          : {
              ...state.threadVersion,
              [event.value.threadId]: (state.threadVersion[event.value.threadId] ?? 0) + 1,
            },
        ...(event.value.removed
          ? {
              removedIds: [
                ...(state.removedIds ?? []),
                ...event.value.removed.messageIds,
                ...event.value.removed.runIds,
              ],
            }
          : {}),
      };
    case DUCKBOT_EVENTS.deskUpdated:
      return { ...state, deskVersion: (state.deskVersion ?? 0) + 1 };
    case DUCKBOT_EVENTS.conversationUpdated:
      if (event.value.read || event.value.summary) return { ...state, conversationRead: event.value };
      return { ...state, conversationVersion: (state.conversationVersion ?? 0) + 1 };
    case DUCKBOT_EVENTS.notification:
      return { ...state, notification: { ...event.value, seq: (state.notification?.seq ?? 0) + 1 } };
    case DUCKBOT_EVENTS.codingRun:
      return { ...state, codingRuns: { ...state.codingRuns, [event.value.run.id]: event.value.run } };
    case DUCKBOT_EVENTS.codingOutput: {
      const prev = state.codingOutput?.[event.value.runId] ?? [];
      if (prev.length > 0 && prev[prev.length - 1]!.seq >= event.value.seq) return state;
      const next = [...prev, event.value].slice(-LIVE_OUTPUT_LIMIT);
      return { ...state, codingOutput: { ...state.codingOutput, [event.value.runId]: next } };
    }
    default:
      return state;
  }
}

/** The working or waiting turn of a thread, if any (drives the round Stop button). */
export function activeTurn(state: LiveState, threadId = "main"): LiveTurn | null {
  return (
    Object.values(state.turns)
      .filter((t) => t.threadId === threadId && (t.status === "working" || t.status === "waiting"))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null
  );
}

export interface LiveStore {
  getState(): LiveState;
  subscribe(listener: () => void): () => void;
  /** For `useChat({ onCustomEvent: (name, value) => store.dispatch(name, value) })`. */
  dispatch(name: string, value: unknown): DuckbotEvent | null;
  /** For a raw server frame (string or object). */
  dispatchFrame(frame: unknown): DuckbotEvent | null;
  reset(): void;
}

export function createLiveStore(initial: LiveState = emptyLiveState()): LiveStore {
  let state = initial;
  const listeners = new Set<() => void>();
  const apply = (event: DuckbotEvent | null) => {
    if (!event) return null;
    const next = reduceLive(state, event);
    if (next !== state) {
      state = next;
      for (const l of listeners) l();
    }
    return event;
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch: (name, value) => apply(parseDuckbotEvent({ type: "CUSTOM", name, value })),
    dispatchFrame: (frame) => apply(parseDuckbotEvent(frame)),
    reset() {
      state = emptyLiveState();
      for (const l of listeners) l();
    },
  };
}
