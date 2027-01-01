import { useInfiniteQuery, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import type { ChatMessage, TurnState } from "@duckbot/domain";
import { withChatPosition, chatPosition, type ApiClient } from "./client";
import { queryKeys } from "./query-keys";

export interface HistoryRow {
  id: string;
  seq?: number | undefined;
  hasOlder?: boolean | undefined;
  hasNewer?: boolean | undefined;
}
interface Page<T = ChatMessage> {
  messages: T[];
  turns: TurnState[];
  before?: string | undefined;
  after?: string | undefined;
}

async function readPage(api: ApiClient, bot: string, thread: string, page: string): Promise<Page> {
  const [messages, turns] = await Promise.all([api.listMessages(bot, thread, page), api.listTurns(bot, thread, page)]);
  return makePage(messages, turns);
}

function makePage<T extends HistoryRow>(messages: T[], turns: TurnState[] = []): Page<T> {
  const first = messages[0],
    last = messages.at(-1);
  return {
    messages,
    turns,
    before: first?.hasOlder ? "before:" + first.seq : undefined,
    after: last?.hasNewer ? "after:" + last.seq : undefined,
  };
}

// Keep the live window independent. A gap discards older pages without replaying every cursor.
export function useHistory(
  api: ApiClient,
  allowed: boolean,
  bot: string,
  thread: string,
  latest: ChatMessage[],
  link?: string,
) {
  return usePages(queryKeys.history(bot, thread), allowed, latest, (page) => readPage(api, bot, thread, page), link);
}

export const surfaceHistoryKey = (key: QueryKey) => ["surface-history", ...key];

export function useSurfaceHistory<T extends HistoryRow>(
  key: QueryKey,
  allowed: boolean,
  latest: T[],
  read: (page: string) => Promise<T[]>,
  link?: string,
) {
  return usePages(surfaceHistoryKey(key), allowed, latest, async (page) => makePage(await read(page)), link);
}

function usePages<T extends HistoryRow>(
  key: QueryKey,
  allowed: boolean,
  latest: T[],
  read: (page: string) => Promise<Page<T>>,
  link?: string,
) {
  const [target, open] = useState(link);
  useEffect(() => open(link), [link]);
  const first = latest[0];
  const around = target && !latest.some((m) => m.id === target);
  const origin = around ? "around:" + target : "before:" + first?.seq;
  const query = useInfiniteQuery({
    queryKey: [...key, origin],
    initialPageParam: origin,
    queryFn: ({ pageParam }) => read(pageParam),
    enabled: allowed && !!around,
    getPreviousPageParam: (page) => page.before,
    getNextPageParam: (page) => (around ? page.after : undefined),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    structuralSharing: false,
  });
  const pages = query.data?.pages ?? [];
  const olderRows = pages.flatMap((p) => p.messages);
  const detached = !!around && !!pages.at(-1)?.after && (olderRows.at(-1)?.seq ?? 0) < (first?.seq ?? Infinity);
  const messages = new Map(olderRows.map((m) => [m.id, m]));
  if (!detached) for (const m of latest) messages.set(m.id, m);
  const hasOlder = query.data ? query.hasPreviousPage : !!first?.hasOlder;
  const older = () => {
    if (allowed && hasOlder && !query.isFetching) void query.fetchPreviousPage({ cancelRefetch: false });
  };
  const newer = () => {
    if (allowed && detached && !query.isFetching) void query.fetchNextPage({ cancelRefetch: false });
  };
  return {
    messages: pages.length ? [...messages.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)) : latest,
    paged: pages.length > 0,
    turns: pages.flatMap((p) => p.turns),
    target,
    open,
    detached,
    older,
    newer,
    hasOlder,
    loading: query.isFetching,
    failed: query.isError,
    retry: query.isFetchNextPageError ? newer : query.isFetchPreviousPageError ? older : () => void query.refetch(),
  };
}

function patchHistory<T = ChatMessage>(qc: QueryClient, queryKey: QueryKey, patch: (page: Page<T>) => Page<T>) {
  for (const query of qc.getQueryCache().findAll({ queryKey })) {
    const apply = () => {
      if (qc.getQueryCache().get(query.queryHash) !== query) return;
      qc.setQueryData<InfiniteData<Page<T>>>(
        query.queryKey,
        (data) => data && { ...data, pages: data.pages.map(patch) },
      );
    };
    if (query.state.fetchStatus === "fetching" && query.promise) void query.promise.then(apply, apply);
    else apply();
  }
}

export function changeHistory(
  qc: QueryClient,
  bot: string,
  thread: string,
  position: number,
  message?: ChatMessage,
  turn?: TurnState,
  removed?: { messageIds: string[]; runIds: string[] },
) {
  patchHistory(qc, queryKeys.history(bot, thread), (page) => ({
    ...page,
    messages:
      (chatPosition(page.messages) ?? -1) >= position
        ? page.messages
        : withChatPosition(
            page.messages
              .filter((m) => !removed?.messageIds.includes(m.id))
              .map((m) => (message?.id === m.id ? message : m)),
            position,
          ),
    turns:
      (chatPosition(page.turns) ?? -1) >= position
        ? page.turns
        : withChatPosition(
            page.turns
              .filter((t) => !removed?.runIds.includes(t.runId))
              .map((t) => (turn?.runId === t.runId ? turn : t)),
            position,
          ),
  }));
}

export function saveChatReactions(
  qc: QueryClient,
  bot: string,
  id: string,
  reactions: NonNullable<ChatMessage["reactions"]>,
) {
  const patch = (rows: ChatMessage[]) => {
    const next = rows.map((m) => (m.id === id ? { ...m, reactions } : m));
    const position = chatPosition(rows);
    return position === undefined ? next : withChatPosition(next, position);
  };
  const queryKey = queryKeys.messages(bot);
  qc.setQueryData<ChatMessage[]>(queryKey, (rows) => rows && patch(rows));
  patchHistory(qc, queryKeys.history(bot), (page) => ({ ...page, messages: patch(page.messages) }));
  if (qc.getQueryState(queryKey)?.fetchStatus === "fetching") void qc.invalidateQueries({ queryKey });
}

export function patchSurfacePages<T extends HistoryRow>(
  qc: QueryClient,
  key: QueryKey,
  patch: (row: T) => T,
  position?: number,
) {
  patchHistory<T>(qc, surfaceHistoryKey(key), (page) => {
    const previous = chatPosition(page.messages);
    if (position !== undefined && previous !== undefined && previous >= position) return page;
    const messages = page.messages.map(patch);
    const next = position ?? previous;
    return { ...page, messages: next === undefined ? messages : withChatPosition(messages, next) };
  });
}
