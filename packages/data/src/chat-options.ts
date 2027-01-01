import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "./client";
import { queryKeys } from "./query-keys";

export function messagesOptions(api: ApiClient, bot: string, thread?: string) {
  return queryOptions({
    queryKey: queryKeys.messages(bot, thread),
    queryFn: () => api.listMessages(bot, thread, "latest"),
    staleTime: 5 * 60_000,
    // The socket compares positions on return. A second load can replace a newer reply.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    structuralSharing: false,
  });
}

export function turnsOptions(api: ApiClient, bot: string, thread?: string) {
  return queryOptions({
    queryKey: queryKeys.turns(bot, thread),
    queryFn: () => api.listTurns(bot, thread, "latest"),
    staleTime: 5 * 60_000,
    // The socket compares positions on return. A second load can replace a newer reply.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    structuralSharing: false,
  });
}

export function suggestionsOptions(api: ApiClient, bot: string, trigger: "@" | "/" | null, q = "") {
  return queryOptions({
    queryKey: queryKeys.suggestions(bot, trigger ?? "", q),
    queryFn: () => api.suggestions(bot, trigger!, q || undefined),
    staleTime: 10 * 60_000,
    enabled: trigger !== null,
  });
}

export function groupOptions(api: ApiClient, group: string) {
  return queryOptions({
    queryKey: queryKeys.groupState(group),
    queryFn: () => api.groupState(group, "latest"),
    staleTime: 5 * 60_000,
    structuralSharing: false,
  });
}
export function channelOptions(api: ApiClient, channel: string) {
  return queryOptions({
    queryKey: queryKeys.channelState(channel),
    queryFn: () => api.channelState(channel, "latest"),
    staleTime: 5 * 60_000,
    structuralSharing: false,
  });
}

export function threadOptions(api: ApiClient, channel: string, thread: string) {
  return queryOptions({
    queryKey: queryKeys.thread(channel, thread),
    queryFn: () => api.getThread(channel, thread, "latest"),
    staleTime: 5 * 60_000,
    structuralSharing: false,
  });
}
