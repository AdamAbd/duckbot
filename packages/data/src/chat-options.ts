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

/** File bytes never change for a given ID. */
export function chatFileOptions(api: ApiClient, place: string, id: string, local?: () => Promise<Blob>) {
  return queryOptions({
    queryKey: queryKeys.chatFile(place, id),
    queryFn: () => (local ? local() : api.chatFile(place, id)),
    staleTime: Infinity,
  });
}

export function approvalsOptions(api: ApiClient, bot: string, status?: string) {
  return queryOptions({
    queryKey: queryKeys.approvals(bot, status),
    staleTime: 0,
    queryFn: () => api.listApprovals(bot, status),
  });
}

export function secretRequestOptions(api: ApiClient, id: string) {
  return queryOptions({ queryKey: queryKeys.secretRequest(id), staleTime: 0, queryFn: () => api.getSecretRequest(id) });
}

export function runTurnsOptions(api: ApiClient, bot: string, run: string) {
  return queryOptions({ queryKey: queryKeys.runTurns(bot, run), queryFn: () => api.listRunTurns(bot, run) });
}

export function workOptions(api: ApiClient, bot: string) {
  return queryOptions({ queryKey: queryKeys.work(bot), queryFn: () => api.activeWork(bot), staleTime: 0 });
}

export function memorySummaryOptions(api: ApiClient, bot: string) {
  return queryOptions({ queryKey: queryKeys.memorySummary(bot), queryFn: () => api.memorySummary(bot) });
}

export function profileOptions(api: ApiClient, bot: string) {
  return queryOptions({ queryKey: queryKeys.profile(bot), queryFn: () => api.getProfile(bot) });
}

export function proposalsOptions(api: ApiClient, bot: string, status?: string) {
  return queryOptions({ queryKey: queryKeys.proposals(bot, status), queryFn: () => api.listProposals(bot, status) });
}

export function longTermOptions(api: ApiClient, bot: string, q: string) {
  return queryOptions({ queryKey: queryKeys.longTerm(bot, q), queryFn: () => api.listLongTerm(bot, q || undefined) });
}

export function changelogOptions(api: ApiClient, bot: string, run?: string) {
  return queryOptions({
    queryKey: queryKeys.changelog(bot, run),
    queryFn: () => api.memoryChangelog(bot, run ? { run } : {}),
  });
}

export function activityOptions(api: ApiClient, bot: string, query: { day?: string; q?: string }) {
  return queryOptions({
    queryKey: queryKeys.activity(bot, query.day, query.q),
    queryFn: () => api.activityLog(bot, query),
  });
}

export function delegationsOptions(api: ApiClient, bot: string) {
  return queryOptions({ queryKey: queryKeys.delegations(bot), queryFn: () => api.listDelegations(bot) });
}

export function reportsOptions(api: ApiClient) {
  return queryOptions({ queryKey: queryKeys.reports, queryFn: () => api.listReports() });
}

export function reportOptions(api: ApiClient, id: string) {
  return queryOptions({ queryKey: queryKeys.report(id), queryFn: () => api.getReport(id) });
}
