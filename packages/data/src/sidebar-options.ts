import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "./client";
import { queryKeys } from "./query-keys";

export function meOptions(api: ApiClient, mobile = false) {
  return queryOptions({
    queryKey: queryKeys.me,
    queryFn: async ({ client }) => {
      const me = await api.me();
      const previous = client.getQueryData<typeof me>(queryKeys.me);
      if (previous && previous.user.id !== me.user.id) {
        client.removeQueries({ predicate: (query) => query.queryKey[0] !== queryKeys.me[0] });
        client.getMutationCache().clear();
      }
      return me;
    },
    staleTime: 5 * 60_000,
    retry: false,
    ...(mobile
      ? {}
      : {
          networkMode: "always" as const,
          refetchOnWindowFocus: "always" as const,
          refetchOnReconnect: "always" as const,
        }),
  });
}

export function botsOptions(api: ApiClient) {
  return queryOptions({
    queryKey: queryKeys.bots,
    queryFn: () => api.listBots(),
    staleTime: 60_000,
  });
}

export function groupsOptions(api: ApiClient) {
  return queryOptions({
    queryKey: queryKeys.groups,
    queryFn: () => api.listGroups(),
    staleTime: 60_000,
  });
}

export function channelsOptions(api: ApiClient) {
  return queryOptions({
    queryKey: queryKeys.channels,
    queryFn: () => api.listChannels(),
    staleTime: 60_000,
  });
}

export function recentOptions(api: ApiClient) {
  return queryOptions({
    queryKey: queryKeys.conversations,
    queryFn: () => api.listConversations(),
    staleTime: 60_000,
  });
}

export function deskOptions(api: ApiClient, filter: { bot?: string; type?: string } = {}) {
  return queryOptions({
    queryKey: queryKeys.desk(filter.bot, filter.type),
    queryFn: () => api.listDesk(filter),
    staleTime: 0,
  });
}

export function taskRefreshMs(tasks: readonly { status: string }[] | undefined) {
  return tasks?.some((task) => task.status === "in_progress") ? 10_000 : 60_000;
}

export function tasksOptions(api: ApiClient, query: Parameters<ApiClient["listTasks"]>[0] = {}) {
  return queryOptions({
    queryKey: queryKeys.tasks(query.bot, query.status, query.label),
    queryFn: () => api.listTasks(query),
    staleTime: ({ state }) => taskRefreshMs(state.data),
    refetchOnWindowFocus: true,
  });
}
export function routinesOptions(api: ApiClient, query: Parameters<ApiClient["listRoutines"]>[0]) {
  return queryOptions({
    queryKey: queryKeys.routines(query?.bot, query?.from, query?.to),
    queryFn: () => api.listRoutines(query),
  });
}

export function deskItemOptions(api: ApiClient, id: string) {
  return queryOptions({ queryKey: queryKeys.deskItem(id), queryFn: () => api.getDeskItem(id), staleTime: 0 });
}
export function desktopDeskOptions(api: ApiClient, connection: string | null | undefined, online: boolean) {
  return queryOptions({
    queryKey: queryKeys.deskAlerts(connection),
    queryFn: () => api.listDesk({ desktop: "1", ...(online && connection ? { deskConnection: connection } : {}) }),
    staleTime: 0,
  });
}
export function routineOptions(api: ApiClient, bot: string, id: string) {
  return queryOptions({ queryKey: queryKeys.routine(bot, id), queryFn: () => api.getRoutine(bot, id) });
}
export function runsOptions(api: ApiClient, bot: string, routine?: string) {
  return queryOptions({
    queryKey: queryKeys.runs(bot, routine),
    queryFn: () => api.listRuns(bot, routine ? { routine } : {}),
  });
}
export function taskOptions(api: ApiClient, task: string) {
  return queryOptions({ queryKey: queryKeys.task(task), queryFn: () => api.getTask(task) });
}
