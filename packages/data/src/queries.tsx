import * as settings from "./settings-options";
import { useSurfaceHistory, patchSurfacePages, useHistory, changeHistory, saveChatReactions } from "./history";
import { queryKeys } from "./query-keys";
import { DEFAULT_STALE_MS, shouldRetryQuery } from "./query-client";
import {
  meOptions,
  botsOptions,
  groupsOptions,
  channelsOptions,
  recentOptions,
  tasksOptions,
  taskRefreshMs,
  routinesOptions,
  deskOptions,
  deskItemOptions,
  desktopDeskOptions,
  routineOptions,
  runsOptions,
  taskOptions,
} from "./sidebar-options";
import {
  chatFileOptions,
  approvalsOptions,
  secretRequestOptions,
  runTurnsOptions,
  workOptions,
  memorySummaryOptions,
  profileOptions,
  proposalsOptions,
  longTermOptions,
  changelogOptions,
  activityOptions,
  delegationsOptions,
  reportsOptions,
  reportOptions,
  messagesOptions,
  turnsOptions,
  suggestionsOptions,
  groupOptions,
  channelOptions,
  threadOptions,
} from "./chat-options";

export { shouldRetryQuery } from "./query-client";
import {
  focusManager,
  hashKey,
  notifyManager,
  useMutation,
  useMutationState,
  useQueries,
  useQuery,
  useQueryClient,
  type FetchQueryOptions,
  type InvalidateQueryFilters,
  type QueryClient,
  type QueryKey,
  type UseQueryOptions,
} from "@tanstack/react-query";
import type {
  ChatMessage,
  SurfaceMessageReactions,
  GroupState,
  ChannelState,
  ThreadDetail,
  TurnState,
  Approval,
  Bot,
  BotDeletion,
  BotRuns,
  UsageView,
  BotSettings,
  BrainOverrides,
  DataDownload,
  ChannelView,
  ConversationKind,
  ConversationSummary,
  Delegation,
  GroupView,
  LoggedInDevice,
  NotificationDevice,
  ModelCatalog,
  ModelFavorites,
  ModelRef,
  AddCustomProviderInput,
  ChangeCustomProviderInput,
  ConnectAppInput,
  DisconnectAppAccountInput,
  CustomProviderResult,
  ModelSlots,
  TaskStatus,
} from "@duckbot/domain";
import {
  DESKTOP_CHECK_MS,
  isCodingRunActive,
  isFavorite,
  isOpenDelegation,
  MODEL_CATALOG,
  modelKey,
  SESSION_ENDED_CLOSE_CODE,
  TaskView,
  taskDetailLine,
  withCustomModels,
  withFavorite,
} from "@duckbot/domain";
import {
  DUCKBOT_EVENTS,
  parseDuckbotEvent,
  isDuckbotFrame,
  startChatPings,
  type ConversationUpdatedValue,
  type DuckbotEvent,
} from "./ws";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ApiError,
  chatPosition,
  withChatPosition,
  isSignedOut,
  type ApiClient,
  type SignInInput,
  type SignUpInput,
} from "./client";
import type { MeResponse, PauseAllResponse, RouteBody } from "./contract";
import { activeTurn, type LiveState, type LiveStore } from "./live";
import { usePlatform, usePlatformKind, type LaunchAtLogin, type PushPermission } from "./platform";

/**
 * TanStack Query hooks for the routes that exist in this wave. Screens in
 * `packages/features` use only these hooks (never `fetch`, never server functions).
 */

const ApiClientContext = createContext<ApiClient | null>(null);

export function ApiClientProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ApiClientContext.Provider value={client}>{children}</ApiClientContext.Provider>;
}

export function useApiClient(): ApiClient {
  const client = useContext(ApiClientContext);
  if (!client) throw new Error("useApiClient needs <ApiClientProvider>");
  return client;
}

/** Key of the changes that a chat makes itself. They change no Skill, App, or Bot. */
export const CHAT_MUTATION = ["chat"] as const;

const ME_QUERY_HASH = hashKey(queryKeys.me);

function isAuthAllowed(qc: QueryClient): boolean {
  const me = qc.getQueryCache().find({ queryKey: queryKeys.me, exact: true });
  if (!me) return true;
  return !isSignedOut(me.state.error);
}

function useAuthAllowed(): boolean {
  const qc = useQueryClient();
  return useSyncExternalStore(
    useCallback(
      (onChange) =>
        qc.getQueryCache().subscribe((event) => {
          if (event.query.queryHash === ME_QUERY_HASH) onChange();
        }),
      [qc],
    ),
    () => isAuthAllowed(qc),
    () => isAuthAllowed(qc),
  );
}

function resolveAuthRetry<TError>(
  qc: QueryClient,
  retryOption: UseQueryOptions<unknown, TError>["retry"],
): UseQueryOptions<unknown, TError>["retry"] {
  if (retryOption !== undefined) return retryOption;
  const defaultRetry = qc.getDefaultOptions().queries?.retry;
  if (defaultRetry === false) return false;
  return (failureCount, error) => {
    if (!shouldRetryQuery(failureCount, error)) return false;
    if (typeof defaultRetry === "function") return defaultRetry(failureCount, error as Error);
    if (typeof defaultRetry === "number") return failureCount < defaultRetry;
    if (defaultRetry === true) return true;
    return failureCount < 3;
  };
}

/** Expo keeps covered screens mounted. Only the visible screen observes its queries. */
export const QueryScreen = createContext(true);

function useAuthQuery<
  TQueryFnData = unknown,
  TError = Error,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>) {
  const qc = useQueryClient();
  const authAllowed = useAuthAllowed();
  const visible = useContext(QueryScreen);
  const { enabled = true, retry, refetchInterval, ...rest } = options;
  const safeRefetchInterval: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>["refetchInterval"] =
    typeof refetchInterval === "number"
      ? (query) => (isSignedOut(query.state.error) ? false : refetchInterval)
      : refetchInterval;
  return useQuery({
    ...rest,
    subscribed: visible,
    enabled: (query) =>
      visible && authAllowed && isAuthAllowed(qc) && (typeof enabled === "function" ? enabled(query) : enabled),
    retry: resolveAuthRetry(qc, retry),
    ...(safeRefetchInterval !== undefined ? { refetchInterval: safeRefetchInterval } : {}),
  });
}

export function useChatFileBlob(place: string, id: string, enabled: boolean, local?: () => Promise<Blob>) {
  return useAuthQuery({ ...chatFileOptions(useApiClient(), place, id, local), enabled });
}

export function useSignInAccounts(userId?: string) {
  return useAuthQuery(settings.signInMethodsOptions(useApiClient(), userId));
}
export function useSignInIdentity(id: string, provider: "google" | "github") {
  return useAuthQuery(settings.signInIdentityOptions(useApiClient(), id, provider));
}
export function useDesktopPairing(id?: string | null) {
  return useAuthQuery(settings.desktopPairingOptions(useApiClient(), id));
}
export function useLaunchAtLogin(launch: LaunchAtLogin) {
  return useAuthQuery(settings.launchAtLoginOptions(launch));
}
export function useSkillReview(slug: string) {
  return useAuthQuery(settings.skillReviewOptions(slug));
}

type Directory = "bot" | "group" | "channel";

function directoryWrite(kind: Directory, id: string) {
  const mutationKey = ["directory", kind, id];
  return { mutationKey, scope: { id: mutationKey.join("/") }, networkMode: "always", retry: false } as const;
}

// Keep the server rows intact. A refresh or live event changes the value under the pending name.
function useShownName(kind: Directory) {
  const changes = useMutationState({
    filters: { mutationKey: ["directory", kind], status: "pending" },
    select: (m) => ({ id: m.options.mutationKey?.[2], name: (m.state.variables as { name?: string }).name }),
  });
  return useCallback(
    <T extends { name: string }>(row: T, id: string): T => {
      const name = changes.filter((c) => c.id === id && c.name !== undefined).at(-1)?.name;
      return name === undefined ? row : { ...row, name };
    },
    [changes],
  );
}

export function useMe(fresh = false) {
  const shown = useShownName("bot");
  const api = useApiClient();
  return useQuery({
    ...meOptions(api, usePlatformKind() === "mobile"),
    subscribed: useContext(QueryScreen),
    select: useCallback(
      (me: MeResponse) => (me.bots ? { ...me, bots: me.bots.map((b) => shown(b, b.slug)) } : me),
      [shown],
    ),
    ...(fresh ? { refetchOnMount: "always" as const } : {}),
  });
}

export function useBots() {
  const api = useApiClient();
  const shown = useShownName("bot");
  return useAuthQuery({
    ...botsOptions(api),
    select: useCallback((rows: Bot[]) => rows.map((row) => shown(row, row.slug)), [shown]),
  });
}

/** The open conversation gets live events on its socket. The others have no socket, so the list polls. */
const CONVERSATIONS_REFRESH_MS = 15_000;

/** Last message, unread count, and open Approval of each conversation. Polls only while the page is visible. */
export function useConversations() {
  const api = useApiClient();
  return useAuthQuery({
    ...recentOptions(api),
    refetchInterval: CONVERSATIONS_REFRESH_MS,
    refetchOnWindowFocus: true,
  });
}

/**
 * Web and Desktop: a window that gets the focus counts as a return to the app. The browser event for
 * a hidden tab does not cover a window that stays visible behind another one.
 */
export function useWindowFocus(): void {
  useEffect(() => {
    const onFocus = () => focusManager.onFocus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
}

/** False while the browser tab is hidden or the app is in the background. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    useCallback((onChange) => focusManager.subscribe(onChange), []),
    () => focusManager.isFocused(),
    () => false,
  );
}

/**
 * Move the read position of the open conversation, so its unread count is zero on every Surface.
 * `seenAt`: time of the newest message on the screen. Nothing moves while the page is hidden, and
 * nothing moves during a stream, because a message gets its time when the server saves it.
 */
export function useMarkConversationRead(kind: ConversationKind, id: string | undefined, seenAt: string | undefined) {
  const api = useApiClient();
  const qc = useQueryClient();
  const visible = usePageVisible();
  const { data } = useConversations();
  const row = data?.find((c) => c.kind === kind && c.id === id);
  const due = visible && !!seenAt && !!row && row.unread > 0 && (!row.readAt || row.readAt < seenAt);
  const { mutate } = useMutation({
    mutationKey: CHAT_MUTATION,
    mutationFn: (args: { id: string; upTo: string }) => api.readConversation(kind, args.id, args.upTo),
    networkMode: "always",
    retry: shouldRetryQuery,
    onSuccess: async (next) => {
      // A list request from before this write would show the old count again. It can also be there for
      // another change, so the list loads again.
      const loading = qc.getQueryState(queryKeys.conversations)?.fetchStatus === "fetching";
      await qc.cancelQueries({ queryKey: queryKeys.conversations });
      qc.setQueryData<Array<typeof next>>(queryKeys.conversations, (list) =>
        // A late answer must not hide a newer message.
        list?.map((c) =>
          c.kind === next.kind && c.id === next.id && (c.lastMessage?.at ?? "") <= (next.lastMessage?.at ?? "")
            ? next
            : c,
        ),
      );
      if (loading) void qc.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
  // One request for each new message. The answer or a refresh of the list must not start another one.
  useEffect(() => {
    if (due && id && seenAt) mutate({ id, upTo: seenAt });
  }, [due, id, seenAt, mutate]);
}

/** Another Surface, or this one, read the conversation. The event has the new values, so the list does not load. */
function showConversationRead(qc: QueryClient, { kind, id, read, summary }: ConversationUpdatedValue) {
  const queryKey = queryKeys.conversations;
  const state = qc.getQueryState(queryKey);
  const update = summary ?? read;
  if (!state || !update) return;
  // The answer to this request can be older than the event.
  if (state.fetchStatus !== "idle") return refreshLive(qc, { queryKey });
  qc.setQueryData<ConversationSummary[]>(
    queryKey,
    (list) =>
      list?.map((c) =>
        c.kind === kind && c.id === id && (c.readAt ?? "") <= (update.readAt ?? "") ? { ...c, ...update } : c,
      ),
    // The other conversations are as old as before.
    { updatedAt: state.dataUpdatedAt },
  );
}

function resetHistory(qc: QueryClient, key: QueryKey) {
  const queryKey = queryKeys.historyFor(key);
  if (queryKey) void qc.resetQueries({ queryKey });
}
function updatePositioned<T extends object>(
  qc: QueryClient,
  queryKey: QueryKey,
  previous: number,
  position: number,
  patch: (rows: T) => T,
  valid = true,
) {
  const query = qc.getQueryCache().find({ queryKey });
  if (!query) return;
  const apply = () => {
    if (qc.getQueryCache().get(query.queryHash) !== query) return;
    if (query.state.fetchStatus === "fetching" && query.promise) {
      void query.promise.then(apply, () => {});
      return;
    }
    const saved = chatPosition(query.state.data);
    if (saved !== undefined && saved >= position) return;
    if (saved !== previous || !valid) {
      resetHistory(qc, queryKey);
      void qc.invalidateQueries({ queryKey, exact: true });
      return;
    }
    qc.setQueryData<T>(queryKey, (rows) => rows && withChatPosition(patch(rows), position));
  };
  apply();
}
// The socket tells us which answers changed. Read them when the User next opens the page.
function markSettingsOld(qc: QueryClient, bot: string, event: DuckbotEvent) {
  const mark = (...keys: QueryKey[]) => {
    for (const queryKey of keys) void qc.invalidateQueries({ queryKey, refetchType: "none" });
  };
  switch (event.name) {
    case DUCKBOT_EVENTS.ringUpdated: {
      const limit = event.value.runsPerDay;
      const key = queryKeys.botSettings(bot);
      const saved = qc.getQueryData<BotSettings>(key);
      if (limit !== undefined && saved && saved.runLimit.runsPerDay !== limit) mark(key);
      break;
    }
    case DUCKBOT_EVENTS.secretUpdated:
      mark(...secretUsers);
      break;
    case DUCKBOT_EVENTS.workStep: {
      const { toolName, status } = event.value.step;
      if (toolName === "send_email" && (status === "error" || status === "done")) mark(queryKeys.emailSettings);
      break;
    }
    case DUCKBOT_EVENTS.turnStatus:
      switch (event.value.problem?.code) {
        case "app_sign_in":
          mark(queryKeys.apps);
          break;
        case "mcp":
          mark(queryKeys.apps, queryKeys.mcp);
          break;
        case "model_key":
          mark(queryKeys.vendors, queryKeys.secrets, queryKeys.onboarding);
          break;
        case "model_stopped":
          mark(queryKeys.modelCatalog, queryKeys.modelSlots, queryKeys.botSettings(bot));
          break;
        case "agent_computer":
          mark(queryKeys.computers, queryKeys.botSettings(bot), queryKeys.modelSlots);
          break;
      }
  }
}

/** Each list has its own HTTP position. A running read must finish before the change applies. */
export function applyChatChange(qc: QueryClient, bot: string, event: DuckbotEvent) {
  markSettingsOld(qc, bot, event);
  if (event.name === DUCKBOT_EVENTS.reactionUpdated && event.value.threadId === "main") {
    saveChatReactions(qc, bot, event.value.messageId, event.value.reactions);
    return;
  }
  if (event.name !== DUCKBOT_EVENTS.threadUpdated && event.name !== DUCKBOT_EVENTS.turnStatus) return;
  const { change, threadId } = event.value;
  if (!change) return;
  const { previous, position, message, turn } = change;
  const removed = event.name === DUCKBOT_EVENTS.threadUpdated ? event.value.removed : undefined;
  changeHistory(qc, bot, threadId, position, message, turn, removed);
  const savedTurnPosition = chatPosition(qc.getQueryData(queryKeys.turns(bot, threadId)));

  function update<T>(queryKey: QueryKey, patch: (rows: T[]) => T[]) {
    updatePositioned(
      qc,
      queryKey,
      previous,
      position,
      patch,
      (!message || message.threadId === threadId) && (!turn || turn.threadId === threadId),
    );
  }
  update<ChatMessage>(queryKeys.messages(bot, threadId), (rows) => {
    const next = rows.filter((m) => !removed?.messageIds.includes(m.id));
    if (message) {
      const i = next.findIndex((m) => m.id === message.id);
      if (i >= 0) next[i] = { ...message, hasOlder: next[i]?.hasOlder, hasNewer: next[i]?.hasNewer };
      else if (message.seq === undefined || !rows[0]?.seq || message.seq >= rows[0].seq) next.push(message);
    }
    return next;
  });
  update<TurnState>(queryKeys.turns(bot, threadId), (rows) => {
    const next = rows.filter((t) => !removed?.runIds.includes(t.runId));
    if (turn) {
      const i = next.findIndex((t) => t.runId === turn.runId);
      if (i < 0) next.push(turn);
      else next[i] = turn;
    }
    return next.slice(-50);
  });
  if (turn && turn.status !== "working" && (savedTurnPosition === undefined || savedTurnPosition < position)) {
    const tools = turn.steps.filter((s) => s.status === "done").map((s) => s.toolName);
    if (tools.some((name) => name && /^(create|update|claim|release)_task$/.test(name)))
      refreshLive(qc, { queryKey: queryKeys.allTasks });
    if (tools.some((name) => name && /^(create|update|pause|resume|delete)_(routine|trigger)$/.test(name))) {
      refreshLive(qc, { queryKey: queryKeys.allRoutines });
      refreshLive(qc, { queryKey: queryKeys.botRoutines(bot) });
    }
    if (tools.includes("remember")) refreshLive(qc, { queryKey: queryKeys.memory(bot) });
  }
}

/** Wait for an earlier read before comparing. A missing position means the server needs the old second load. */
export function checkChatPosition(qc: QueryClient, queryKey: QueryKey, position: number | undefined) {
  for (const query of qc.getQueryCache().findAll({ queryKey })) {
    const check = () => {
      if (qc.getQueryCache().get(query.queryHash) !== query) return;
      const saved = chatPosition(query.state.data);
      if (position === undefined || saved === undefined || saved < position) {
        resetHistory(qc, query.queryKey);
        void qc.invalidateQueries({ queryKey: query.queryKey, exact: true });
      }
    };
    if (query.state.fetchStatus === "fetching" && query.promise) void query.promise.then(check, check);
    else check();
  }
}

/** Only prefetch reads. No live connection, read receipt, or retry after the User moves away. */
export function usePageIntent() {
  const qc = useQueryClient();
  const api = useApiClient();
  const platform = usePlatform();
  return (path: string, filter: { bot?: string; type?: string; from?: string; to?: string } = {}) => {
    const [, page, id] = path.split("/");
    const load = () => {
      if (!isAuthAllowed(qc)) return;
      const prefetch = <T, K extends QueryKey>(options: FetchQueryOptions<T, Error, T, K>) =>
        void qc.prefetchQuery({
          ...options,
          // Once the page opens, this request belongs to the page and uses its retry policy.
          retry: (count, error) =>
            !!qc.getQueryCache().find({ queryKey: options.queryKey })?.isActive() && shouldRetryQuery(count, error),
        });
      if (page === "chat" && id) prefetch(messagesOptions(api, id));
      if (page === "groups" && id) prefetch(groupOptions(api, id));
      if (page === "channels" && id) prefetch(channelOptions(api, id));
      if (page === "tasks") prefetch(tasksOptions(api));
      if (page === "routines") prefetch(routinesOptions(api, filter));
      if (page === "desk") prefetch(deskOptions(api, filter));
      if (page === "chat" && !id) prefetch(recentOptions(api));
    };
    if (platform.saveData) {
      void platform.saveData().then(
        (save) => {
          if (!save) load();
        },
        () => {},
      );
      return;
    }
    const connection = (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection;
    if (!connection?.saveData) load();
  };
}

export function useChatHistory(bot: string, thread: string, latest: ChatMessage[], target?: string) {
  return useHistory(useApiClient(), useAuthAllowed(), bot, thread, latest, target);
}

export function useMessages(bot: string, thread?: string) {
  const api = useApiClient();
  return useAuthQuery(messagesOptions(api, bot, thread));
}

/** `pollId`: for a page without a Bot socket (a Group, a Channel). It stops when any Surface answered this Approval. */
export function useApprovals(bot: string, status?: string, { pollId }: { pollId?: string } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...approvalsOptions(api, bot, status),
    refetchInterval: (query) =>
      pollId &&
      query.state.data?.some((a) => a.id === pollId && a.status === "pending") &&
      !isSignedOut(query.state.error)
        ? 10_000
        : false,
  });
}

/**
 * `heard`: true when the socket of this Bot already sent the answer to this Approval. Then its events also load
 * the lists, each one when it has the answer. A dead socket can still look open, so its status is no proof.
 */
export function useResolveApproval(bot: string, { heard }: { heard?: (id: string) => boolean } = {}) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: CHAT_MUTATION,
    mutationFn: (args: { id: string } & RouteBody<"resolveApproval">) =>
      api.resolveApproval(bot, args.id, {
        approved: args.approved,
        editedArgs: args.editedArgs,
        ...(args.choice === undefined ? {} : { choice: args.choice }),
        ...(args.account === undefined ? {} : { account: args.account }),
      }),
    // Offline, fail now. An answer that waits would run the action later without a click.
    networkMode: "always",
    // The confirmed answer shows also when the next read fails.
    onSuccess: (saved) =>
      qc.setQueryData<Approval[]>(queryKeys.approvals(bot), (list) =>
        list?.map((a) => (a.id === saved.id ? saved : a)),
      ),
    // The card shows "Approved" only from this server-confirmed state. After an error the server can
    // have the answer too: another Surface was first, or the reply was lost.
    onSettled: (_saved, error, { id }) => {
      if (!error && heard?.(id)) return;
      void qc.invalidateQueries({ queryKey: queryKeys.allTasks });
      void qc.invalidateQueries({ queryKey: queryKeys.conversations });
      void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
      return qc.invalidateQueries({ queryKey: queryKeys.allApprovals(bot) });
    },
  });
}

export function useSecrets() {
  const api = useApiClient();
  return useAuthQuery(settings.secretsOptions(api));
}

/** `poll`: for a page without a Bot socket (Desk, a Group, a Channel). It stops when any Surface answered the card. */
export function useSecretRequest(id: string, { poll = false }: { poll?: boolean } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...secretRequestOptions(api, id),
    refetchInterval: (query) =>
      poll && query.state.data?.status === "pending" && !isSignedOut(query.state.error) ? 10_000 : false,
  });
}

export function useSaveSecret() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body: RouteBody<"saveSecret">) => api.saveSecret(body),
    // Offline, fail now. An answer that waits would go out later without a click.
    networkMode: "always",
    onSuccess: async (_saved, { requestId }) => {
      if (requestId) await qc.invalidateQueries({ queryKey: queryKeys.secretRequest(requestId) });
      await refreshSecretUsers(qc);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
      if (requestId) void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
    },
    // Another Surface answered the card first: show that answer.
    onError: (error, { requestId }) => {
      if (!requestId || !(error instanceof ApiError) || error.status !== 409) return;
      void qc.invalidateQueries({ queryKey: queryKeys.secretRequest(requestId) });
      void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
    },
  });
}

/** Everything that shows if a key is there. */
const secretUsers = [
  queryKeys.secrets,
  queryKeys.computers,
  queryKeys.vendors,
  queryKeys.apps,
  queryKeys.mcp,
  queryKeys.onboarding,
];
async function refreshSecretUsers(qc: QueryClient) {
  await Promise.all(secretUsers.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useDeleteSecret() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, keepValue }: { id: string; keepValue?: boolean }) => api.deleteSecret(id, keepValue),
    // Offline, fail now. A delete that waits would go out later without a click.
    networkMode: "always",
    // Also after an error: another Surface can have deleted or disconnected it.
    onSettled: () => refreshSecretUsers(qc),
  });
}

export function useModelSlots() {
  const api = useApiClient();
  return useAuthQuery(settings.modelSlotsOptions(api));
}

/** Each change waits for the one before it and starts from its result, so two fast choices are both saved. */
export function useSetModelSlots() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    scope: { id: queryKeys.modelSlots.join("/") },
    // Offline, fail now. A choice that waits would go out later without a click.
    networkMode: "always",
    mutationFn: async (change: (saved: ModelSlots) => RouteBody<"setModelSlots">) =>
      api.setModelSlots(change(qc.getQueryData<ModelSlots>(queryKeys.modelSlots) ?? (await api.getModelSlots()))),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.modelSlots, data);
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

/** The Model catalog of the server. The snapshot of this app replaces it until the server answers. */
export function useModelCatalog(): ModelCatalog {
  const api = useApiClient();
  const { data } = useAuthQuery(settings.modelCatalogOptions(api));
  const vendors = useVendors().data;
  const catalog = data ?? MODEL_CATALOG;
  // The User gives the Effort levels of the Models of a custom provider.
  return useMemo(
    () =>
      withCustomModels(
        catalog,
        (vendors ?? []).flatMap((v) => (v.provider ? v.models : [])),
      ),
    [catalog, vendors],
  );
}

export function useModelFavorites() {
  const api = useApiClient();
  return useAuthQuery(settings.modelFavoritesOptions(api));
}

const SET_MODEL_FAVORITE = ["settings", "model-favorites", "set"] as const;

/**
 * Shows the star at once. If the save fails, only this star goes back, and `onError` runs, also after the screen
 * closes.
 */
export function useSetModelFavorite(onError: (error: unknown) => void) {
  const api = useApiClient();
  const qc = useQueryClient();
  type Star = RouteBody<"setModelFavorite">;
  const show = (star: Star) =>
    qc.setQueryData<ModelFavorites>(queryKeys.modelFavorites, (saved) => saved && withFavorite(saved, star));
  return useMutation({
    mutationKey: SET_MODEL_FAVORITE,
    // One save at a time: the last choice of the User is the last write.
    scope: { id: SET_MODEL_FAVORITE.join("/") },
    // Offline, fail now. A choice that waits would go out later without a click.
    networkMode: "always",
    mutationFn: (star: Star) => api.setModelFavorite(star),
    onMutate: async (star) => {
      await qc.cancelQueries({ queryKey: queryKeys.modelFavorites });
      const before = isFavorite(qc.getQueryData<ModelFavorites>(queryKeys.modelFavorites) ?? [], star.model);
      show(star);
      return { before };
    },
    onError: (error, star, saved) => {
      onError(error);
      if (!saved) return;
      // A newer choice for the same Model stays. If it fails too, the star before this one comes back.
      const newer = qc
        .getMutationCache()
        .findAll({ mutationKey: SET_MODEL_FAVORITE, status: "pending" })
        // This save is still `pending` here.
        .find(({ state: { variables: v } }) => v !== star && modelKey((v as Star).model) === modelKey(star.model));
      const waiting = newer?.state.context as typeof saved | undefined;
      if (waiting) waiting.before = saved.before;
      else show({ ...star, favorite: saved.before });
    },
    // While a newer save waits, the answer of the server is older than the stars on the screen.
    onSettled: () =>
      qc.isMutating({ mutationKey: SET_MODEL_FAVORITE }) > 1
        ? undefined
        : qc.invalidateQueries({ queryKey: queryKeys.modelFavorites }),
  });
}

const UPDATE_ME = ["me", "update"] as const;

/** Shows the new values at once. If the save fails, the old values come back. */
export function useUpdateMe() {
  const api = useApiClient();
  const qc = useQueryClient();
  type Me = Awaited<ReturnType<typeof api.me>>;
  return useMutation({
    mutationKey: UPDATE_ME,
    // One save at a time: the last choice of the User is the last write.
    scope: { id: "me" },
    // Without a network, the save fails at once and does not wait for the network.
    networkMode: "always",
    mutationFn: (body: RouteBody<"updateMe">) => api.updateMe(body),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: queryKeys.me });
      const before = qc.getQueryData<Me>(queryKeys.me)?.user;
      qc.setQueryData<Me>(queryKeys.me, (me) => me && { ...me, user: { ...me.user, ...body } });
      return { before };
    },
    onError: (_error, body, saved) => {
      const old = saved?.before;
      if (!old) return;
      // A newer choice stays.
      const restore = (user: Me["user"]): Me["user"] => {
        const failed = (Object.keys(body) as (keyof typeof body)[]).filter((key) => user[key] === body[key]);
        return { ...user, ...Object.fromEntries(failed.map((key) => [key, old[key]])) };
      };
      qc.setQueryData<Me>(queryKeys.me, (me) => me && { ...me, user: restore(me.user) });
      // A newer save that waits must not go back to the value that failed.
      for (const m of qc.getMutationCache().findAll({ mutationKey: UPDATE_ME, status: "pending" })) {
        const waiting = m.state.context as typeof saved;
        if (waiting?.before) waiting.before = restore(waiting.before);
      }
    },
    // The Time zone decides on which day a Run counts.
    onSuccess: (_user, body) => {
      if (!body.timezone) return;
      void qc.invalidateQueries({ queryKey: queryKeys.allUsage });
      // Also the day of each event in the Activity Log.
      void qc.invalidateQueries({ predicate: ({ queryKey }) => queryKeys.isBotMemory(queryKey) });
    },
    // While a newer save waits, the answer of the server is older than the choice on the screen.
    onSettled: () =>
      qc.isMutating({ mutationKey: UPDATE_ME }) > 1 ? undefined : qc.invalidateQueries({ queryKey: queryKeys.me }),
  });
}

/** While the server prepares the file: some seconds for a small account, and minutes for a large one. */
const DATA_DOWNLOAD_POLL_MS = 3_000;

/** State of `Download your data` (M42). It reads again only while the server prepares the file. */
export function useDataDownload({ enabled = true }: { enabled?: boolean } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.dataDownloadOptions(api),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.status === "preparing" && !isSignedOut(query.state.error) ? DATA_DOWNLOAD_POLL_MS : false,
  });
}

/** `Prepare file` and `Stop`. */
export function useChangeDataDownload() {
  const api = useApiClient();
  const qc = useQueryClient();
  const run = (change: () => Promise<DataDownload>) => async () => {
    const state = await change();
    // An answer from before this change is old.
    await qc.cancelQueries({ queryKey: queryKeys.dataDownload });
    qc.setQueryData(queryKeys.dataDownload, state);
    void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
    return state;
  };
  return { start: run(() => api.startDataDownload()), stop: (id: string) => run(() => api.stopDataDownload(id))() };
}

/** What `Delete account` takes away (M42). */
export function useAccountDeletion() {
  const api = useApiClient();
  return useAuthQuery(settings.accountDeletionOptions(api));
}

/** Stops the account. This device forgets the User, as after a log out. `onDate` runs before the session goes away. */
export function useDeleteAccount(onDate: (finalDate: string) => void) {
  const api = useApiClient();
  const qc = useQueryClient();
  return async (email: string) => {
    const userId = qc.getQueryData<Awaited<ReturnType<typeof api.me>>>(queryKeys.me)?.user.id;
    const { finalDate } = await api.deleteAccount(email);
    onDate(finalDate);
    forgetSession(qc, userId);
  };
}

/** `Keep account`. After it, `me` answers again, and the page of the address opens. */
export function useKeepAccount() {
  const api = useApiClient();
  const qc = useQueryClient();
  return async () => {
    await api.keepAccount();
    await qc.refetchQueries({ queryKey: queryKeys.me, exact: true });
  };
}

/** The bytes of the account picture. A new picture has a new ID, so an old one never shows in its place. */
export function useAccountPicture() {
  const api = useApiClient();
  const id = useMe().data?.user.picture;
  return useAuthQuery({
    ...settings.accountPictureOptions(api, id ?? ""),
    enabled: !!id,
  });
}

/** Saves a new picture, or removes it (`null`). After a failure, the old picture stays. */
export function useSetAccountPicture() {
  const api = useApiClient();
  const qc = useQueryClient();
  type Me = Awaited<ReturnType<typeof api.me>>;
  return useMutation({
    // Without a network, the save fails at once and does not wait for the network.
    networkMode: "always",
    mutationFn: async (picture: Blob | null) => {
      const saved = await (picture ? api.setAccountPicture(picture) : api.removeAccountPicture());
      const id = saved.picture;
      // Load it first, so that the initials do not show between the two pictures. The picture is saved, so a failure
      // here must not hold the dialog.
      if (id)
        await qc.prefetchQuery({
          ...settings.accountPictureOptions(api, id),
          networkMode: "always",
          retry: false,
        });
      return saved;
    },
    onSuccess: async ({ picture }) => {
      // An answer from before this save has the old picture.
      await qc.cancelQueries({ queryKey: queryKeys.me });
      qc.setQueryData<Me>(queryKeys.me, (me) => me && { ...me, user: { ...me.user, picture } });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.me }),
  });
}

export function useSignUp() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SignUpInput) => api.signUpEmail(input),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useSignIn() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SignInInput) => api.signInEmail(input),
    onSuccess: () => qc.invalidateQueries(),
  });
}

/** `Forgot password?` shows only when the server can send the link. An earlier server has no such route. */
export function usePasswordRecovery() {
  const api = useApiClient();
  const { data } = useQuery({
    ...settings.passwordResetOptions(api),
    retry: false,
  });
  return data;
}

const signOutListeners = new WeakMap<QueryClient, Set<(userId: string) => void>>();

/**
 * Runs after each successful sign-out, with the User who signed out. Delete the local data of the
 * User here, not in a sign-out control: each control uses `useSignOut`, so none can forget it.
 */
export function useOnSignOut(listener: (userId: string) => void) {
  const qc = useQueryClient();
  useEffect(() => {
    let listeners = signOutListeners.get(qc);
    if (!listeners) signOutListeners.set(qc, (listeners = new Set()));
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, [qc, listener]);
}

/** Forget the session in this window: `me` becomes 401 and all other cached data goes away. */
export function clearSessionCache(qc: QueryClient) {
  // A late answer must not bring the User back.
  void qc.cancelQueries({ queryKey: queryKeys.me }, { revert: false, silent: true });
  // Seed `me` with 401 first, then remove all other cached queries in one batch so mounted
  // background screens stay gated (`isAuthAllowed === false`) instead of firing a 401 burst.
  notifyManager.batch(() => {
    qc.getQueryCache()
      .build(qc, { queryKey: queryKeys.me })
      .setState({
        data: undefined,
        dataUpdatedAt: 0,
        error: new ApiError(401, "unauthorized", "Signed out"),
        errorUpdatedAt: Date.now(),
        fetchFailureCount: 0,
        fetchFailureReason: null,
        fetchStatus: "idle",
        status: "error",
      });
    qc.removeQueries({ predicate: (q) => q.queryHash !== ME_QUERY_HASH });
    qc.getMutationCache().clear();
  });
}

/** The server closed a socket because its session ended. `me` then answers 401. */
export function readSessionAgain(qc: QueryClient, closed: { code?: number } | undefined): void {
  if (closed?.code !== SESSION_ENDED_CLOSE_CODE) return;
  void qc.refetchQueries({ queryKey: queryKeys.me, exact: true }, { cancelRefetch: false });
}

/**
 * Runs when the session of a signed-in User ended on another device. A failed refresh keeps the old data of `me`, so
 * without this the app stays open with errors. `me` decides: a 401 of another request only loads it again.
 */
export function useSessionEnded(listener: () => void) {
  const qc = useQueryClient();
  useEffect(() => {
    const onError = (error: unknown, isMe: boolean) => {
      if (!isSignedOut(error) || !qc.getQueryData(queryKeys.me)) return;
      if (isMe) listener();
      else void qc.refetchQueries({ queryKey: queryKeys.me, exact: true }, { cancelRefetch: false });
    };
    const stops = [
      qc.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "error")
          onError(event.action.error, event.query.queryHash === ME_QUERY_HASH);
      }),
      qc.getMutationCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "error") onError(event.action.error, false);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [qc, listener]);
}

function forgetSession(qc: QueryClient, userId: string | undefined) {
  if (userId) for (const listener of signOutListeners.get(qc) ?? []) listener(userId);
  clearSessionCache(qc);
}

export function useSignOut() {
  const api = useApiClient();
  const qc = useQueryClient();
  const { phonePush } = usePlatform();
  return useMutation({
    // Offline, fail now. A sign-out that waits would run later without a click.
    networkMode: "always",
    mutationFn: async () => {
      const userId = qc.getQueryData<Awaited<ReturnType<typeof api.me>>>(queryKeys.me)?.user.id;
      // The device endpoint requires the current session. A push failure must not block sign-out.
      await phonePush?.(api, "sign-out").catch(() => {});
      await api.signOut();
      return userId;
    },
    onSuccess: (userId) => forgetSession(qc, userId),
  });
}

// ------------------------------------------------------------------ turns and Runs

export function useTurns(bot: string, thread?: string) {
  const api = useApiClient();
  return useAuthQuery(turnsOptions(api, bot, thread));
}

/** The steps of one ended Run and its continuations, for `Show steps` in a Group or a Thread. */
export function useRunTurns(bot: string, run: string) {
  const api = useApiClient();
  return useAuthQuery(runTurnsOptions(api, bot, run));
}

export function useStopRun(bot: string) {
  const api = useApiClient();
  return useMutation({
    mutationFn: (runId: string) => api.stopRun(bot, runId),
    // Offline, fail now. A stop that waits would go out later without a click.
    networkMode: "always",
  });
}

/**
 * What the Bot does now, in all threads, from the server. A change on the socket of the chat loads it
 * again. `refreshMs` finds the changes that the socket did not send.
 */
export function useActiveWork(bot: string, store: LiveStore, refreshMs: number) {
  const api = useApiClient();
  const qc = useQueryClient();
  const live = useLiveState(store);
  // `useLiveInvalidation` of the chat loads the Activity Log after these changes.
  const statuses = [
    live.approvalVersion ?? 0,
    ...Object.values(live.turns).map((t) => `${t.runId}:${t.status}`),
  ].join();
  const changes = [
    statuses,
    ...Object.values(live.turns).map((t) => t.step),
    ...Object.values(live.codingRuns ?? {}).map((r) => `${r.id}:${r.status}`),
  ].join();
  const seen = useRef({ changes, statuses });
  useEffect(() => {
    const before = seen.current;
    if (before.changes === changes) return;
    seen.current = { changes, statuses };
    refreshLive(qc, { queryKey: queryKeys.work(bot) });
    if (before.statuses === statuses) refreshLive(qc, { queryKey: queryKeys.allActivity(bot) });
  }, [qc, bot, changes, statuses]);
  return useAuthQuery({
    ...workOptions(api, bot),
    refetchInterval: refreshMs,
  });
}

/** The same work, for a page without the live store of the chat. */
export function useWork(bot: string, { enabled, refreshMs }: { enabled: boolean; refreshMs: number }) {
  const api = useApiClient();
  return useAuthQuery({
    ...workOptions(api, bot),
    refetchInterval: refreshMs,
    enabled,
  });
}

/** Kill switch: stop every active turn and Run of the User now. */
/** `onDone` also runs when the page that sent the request is closed. */
export function usePauseAll(onDone?: (result: PauseAllResponse) => void) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.pauseAll(),
    // Offline, fail now. A stop that waits would go out later without a click.
    networkMode: "always",
    onSuccess: (result) => {
      onDone?.(result);
      return Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.bots }),
        qc.invalidateQueries({ queryKey: queryKeys.computers }),
      ]);
    },
  });
}

// ------------------------------------------------------------------- Bot settings

export function useBotSettings(bot: string) {
  const api = useApiClient();
  return useAuthQuery(settings.botSettingsOptions(api, bot));
}

/** The settings of more than one Bot, in the order of `bots`. It uses the same cache as `useBotSettings`. */
export function useSettingsOfBots(bots: readonly string[]) {
  const api = useApiClient();
  const qc = useQueryClient();
  const authAllowed = useAuthAllowed();
  return useQueries({
    subscribed: useContext(QueryScreen),
    queries: bots.map((bot) => ({
      ...settings.botSettingsOptions(api, bot),
      enabled: () => authAllowed && isAuthAllowed(qc),
      retry: resolveAuthRetry(qc, undefined),
    })),
  });
}

/** The server also changes the App switches of the Bots, so that `Off` stays after a new connection. */
const refreshBotSettings = (qc: QueryClient) =>
  qc.invalidateQueries({ predicate: ({ queryKey }) => queryKeys.isBotSettings(queryKey) });

/** All saves of one Bot use this key and its scope. */
const botSettingsSave = (bot: string) => [...queryKeys.botSettings(bot), "save"];

/** Shows a choice before its save. Start the save in the same event. If it fails, the saved settings come back. */
export function showBotSettings(qc: QueryClient, bot: string, patch: Partial<BotSettings>) {
  const queryKey = queryKeys.botSettings(bot);
  const now = qc.getQueryData<BotSettings>(queryKey);
  if (!now) return;
  const confirmedKey = queryKeys.confirmedSettings(bot);
  if (!qc.getQueryData(confirmedKey)) {
    qc.setQueryDefaults(confirmedKey, { gcTime: Infinity });
    qc.setQueryData(confirmedKey, now);
  }
  qc.setQueryData<BotSettings>(queryKey, { ...now, ...patch });
}

function useBotSettingsMutation<B>(
  bot: string,
  fn: (api: ApiClient, body: B) => ReturnType<ApiClient["getBotSettings"]>,
  onSaved?: () => void,
) {
  const api = useApiClient();
  const qc = useQueryClient();
  const queryKey = queryKeys.botSettings(bot);
  const mutationKey = botSettingsSave(bot);
  const confirmedKey = queryKeys.confirmedSettings(bot);
  /** False while a newer save waits. An older answer must not replace a newer choice on the screen. */
  const isLast = () => qc.isMutating({ mutationKey }) === 1;
  return useMutation({
    mutationKey,
    // One save at a time for each Bot: the server gets the choices in the order of the User.
    scope: { id: mutationKey.join("/") },
    // Offline, fail now. A choice that waits would go out later without a click.
    networkMode: "always",
    mutationFn: (body: B) => fn(api, body),
    onSuccess: (data) => {
      onSaved?.();
      if (isLast()) {
        qc.setQueryData(queryKey, data);
        qc.removeQueries({ queryKey: confirmedKey, exact: true });
      } else qc.setQueryData(confirmedKey, data);
    },
    onError: () => {
      if (!isLast()) return;
      // Without a network, this is the only way back to the saved settings.
      const confirmed = qc.getQueryData<BotSettings>(confirmedKey);
      if (confirmed) qc.setQueryData(queryKey, confirmed);
      qc.removeQueries({ queryKey: confirmedKey, exact: true });
      // The answers to the older saves were not used, so read the settings again.
      void qc.invalidateQueries({ queryKey, exact: true });
    },
  });
}

/** Give the Bot access to the App Account that the User selects in the first chat. */
export function useAllowAppAccount(bot: string) {
  const qc = useQueryClient();
  return useBotSettingsMutation(
    bot,
    (api, body: RouteBody<"allowAppAccount">) => api.allowAppAccount(bot, body),
    () => refreshSuggestions(qc, "@", bot),
  );
}

export function useUpdateBotSettings(bot: string) {
  const qc = useQueryClient();
  return useBotSettingsMutation(bot, async (api, body: RouteBody<"updateBotSettings">) => {
    const saved = await api.updateBotSettings(bot, body);
    if (body.disabledApps || body.disabledMcpServers || body.appAccountChoices) refreshSuggestions(qc, "@", bot);
    if (body.runLimit) void qc.invalidateQueries({ queryKey: queryKeys.allUsage });
    if (body.disabledSkills) refreshSuggestions(qc, "/", bot);
    return saved;
  });
}

/**
 * Policy preset or levels. The server refuses permanent Allow for spend/destructive (ApiError `conflict`).
 * `onSaved` runs for each saved change, also when the panel is closed.
 */
export function useUpdatePolicy(bot: string, onSaved?: () => void) {
  return useBotSettingsMutation(bot, (api, body: RouteBody<"updatePolicy">) => api.updatePolicy(bot, body), onSaved);
}

/** Changes the saved Models of the Bot. It reads them first: the request replaces all of them, and an earlier save can be new. */
export function useSetBotBrain(bot: string) {
  return useBotSettingsMutation(bot, async (api, change: (saved: BrainOverrides) => RouteBody<"setBotBrain">) =>
    api.setBotBrain(bot, change((await api.getBotSettings(bot)).brain)),
  );
}

function refreshSuggestions(qc: QueryClient, trigger: "@" | "/", bot?: string) {
  refreshLive(qc, {
    predicate: ({ queryKey }) => queryKeys.isSuggestion(queryKey, trigger, bot),
  });
}

/** Composer suggestions: `@` Apps, `/` Skills. */
export function useSuggestions(bot: string, trigger: "@" | "/" | null, q = "") {
  const api = useApiClient();
  return useAuthQuery(suggestionsOptions(api, bot, trigger, q));
}

// ---------------------------------------------------------- Desk, Usage, onboarding

/** Desk has no socket: while the page is visible, it looks for answers from other Surfaces. */
const DESK_REFRESH_MS = 10_000;

/** The first check binds the signed-in session. Only a confirmed connection can stop the fallback. */
export function useDesktopDesk(connection: string | null | undefined, online: boolean) {
  const api = useApiClient();
  const qc = useQueryClient();
  const options = desktopDeskOptions(api, connection, online);
  const { data, dataUpdatedAt } = useAuthQuery({
    ...options,
    enabled: connection !== undefined,
    refetchInterval: ({ state }) =>
      isSignedOut(state.error) || (online && !state.error && state.data?.live) ? false : DESKTOP_CHECK_MS,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
  });
  return { data, dataUpdatedAt, refresh: () => refreshLive(qc, { queryKey: options.queryKey }) };
}

const DISMISS = ["desk", "dismiss"];

function useDismissals() {
  return useMutationState({
    filters: { mutationKey: DISMISS, status: "pending" },
    select: (m) => m.state.variables as string,
  });
}

export function useDesk(filter: { bot?: string; type?: string } = {}, { live = false }: { live?: boolean } = {}) {
  const api = useApiClient();
  const closing = useDismissals();
  const mobile = usePlatformKind() === "mobile";
  return useAuthQuery({
    ...deskOptions(api, filter),
    // The mobile tab count can reuse a fresh answer. Desk itself always checks.
    ...(!live && mobile ? { staleTime: DEFAULT_STALE_MS } : {}),
    select: useCallback(
      (desk: Awaited<ReturnType<ApiClient["listDesk"]>>) => {
        const visible = (item: { id: string }) => !closing.includes(item.id);
        return closing.length
          ? { ...desk, needsYou: desk.needsYou.filter(visible), doneWhileAway: desk.doneWhileAway.filter(visible) }
          : desk;
      },
      [closing],
    ),
    ...(live
      ? {
          refetchInterval: DESK_REFRESH_MS,
          refetchOnWindowFocus: true,
        }
      : {}),
  });
}

export function useUsageRing() {
  const api = useApiClient();
  // A Run on another Surface or a new Desktop snapshot has no event in this chat.
  return useAuthQuery({ ...settings.usageRingOptions(api), refetchInterval: 60_000 });
}

export function showRingCount(qc: QueryClient, row: BotRuns) {
  // The ring has one day. Each saved period also includes the other days and token totals.
  void qc.invalidateQueries({
    queryKey: queryKeys.allUsage,
    predicate: (query) => queryKeys.isUsagePeriod(query.queryKey),
    refetchType: "none",
  });
  const queryKey = queryKeys.usageRing;
  if (qc.getQueryState(queryKey)?.fetchStatus === "fetching") return refreshLive(qc, { queryKey });
  qc.setQueryData<UsageView>(queryKey, (view) => {
    if (!view || view.bots.days.at(-1) !== row.day) return view;
    const runs = view.bots.runs.filter((r) => r.botId !== row.botId);
    if (row.runs) runs.push(row);
    return { ...view, bots: { ...view.bots, runs } };
  });
}

export function useUsage(days = 7) {
  const api = useApiClient();
  return useAuthQuery(settings.usageOptions(api, days));
}

export function useOnboarding(enabled = true) {
  const api = useApiClient();
  return useAuthQuery({ enabled, ...settings.onboardingOptions(api) });
}

export function useApplyOnboarding() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"applyOnboarding">) => api.applyOnboarding(body),
    onSuccess: async (data) => {
      qc.setQueryData(queryKeys.onboarding, data);
      await qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

// ---------------------------------------------------------------------- Vault v2

export function useCreateSecretRequest() {
  const api = useApiClient();
  return useMutation({ mutationFn: (body: RouteBody<"createSecretRequest">) => api.createSecretRequest(body) });
}

export function useCancelSecretRequest() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelSecretRequest(id),
    // Offline, fail now. An answer that waits would go out later without a click.
    networkMode: "always",
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.secretRequest(data.id), data);
      void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
    },
  });
}

export function useVaultStatus() {
  const api = useApiClient();
  return useAuthQuery(settings.vaultStatusOptions(api));
}

function useVaultMutation<B>(fn: (api: ApiClient, body: B) => ReturnType<ApiClient["getVaultStatus"]>) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body: B) => fn(api, body),
    // Offline, fail now. A change that waits would go out later without a click.
    networkMode: "always",
    onSuccess: async (data) => {
      qc.setQueryData(queryKeys.vaultStatus, data);
      await refreshSecretUsers(qc);
    },
  });
}

export function useConnectInfisical() {
  return useVaultMutation((api, body: RouteBody<"connectInfisical">) => api.connectInfisical(body));
}

export function useDisconnectInfisical() {
  return useVaultMutation((api, _body: void) => api.disconnectInfisical());
}

export function useSetVaultDefault() {
  return useVaultMutation((api, body: RouteBody<"setVaultDefault">) => api.setVaultDefault(body));
}

// ------------------------------------------------------------------ Model vendors

/** The voices of a Speech Model. */
export function useSpeechVoices(model: ModelRef | null) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.voicesOptions(api, model),
    enabled: model !== null,
  });
}

/** The quality and the shapes of an Image Model. */
export function usePictureOptions(model: ModelRef | null) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.pictureCatalogOptions(api, model),
    enabled: model !== null,
  });
}

/** `Try again` and `Make again` (with `attempt`), and `Not now` and `Stop` (without). The new state comes on the socket too. */
export function usePictureAction(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, attempt }: { id: string; attempt?: number }) => {
      if (attempt === undefined) await api.closePicture(bot, id);
      else await api.makePictureAgain(bot, id, attempt);
    },
    // A press that waits for the network must not cost money later.
    networkMode: "always",
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.allTurns(bot) });
      void qc.invalidateQueries({ queryKey: queryKeys.groups });
      void qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useVendors() {
  const api = useApiClient();
  return useAuthQuery(settings.vendorsOptions(api));
}

function useVendorMutation<B>(fn: (api: ApiClient, body: B) => ReturnType<ApiClient["listVendors"]>) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: B) => fn(api, body),
    networkMode: "always",
    gcTime: 0,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.vendors, data);
      void qc.invalidateQueries({ queryKey: queryKeys.secrets });
      void qc.invalidateQueries({ queryKey: queryKeys.modelFavorites });
    },
  });
}

export function useAddVendor() {
  return useVendorMutation((api, body: RouteBody<"addVendor">) => api.addVendor(body));
}

export function useUpdateVendor() {
  return useVendorMutation((api, args: { vendor: string } & RouteBody<"updateVendor">) => {
    const { vendor, ...body } = args;
    return api.updateVendor(vendor, body);
  });
}

export function useRemoveVendor() {
  return useVendorMutation((api, vendor: string) => api.removeVendor(vendor));
}

/**
 * One connection test of a custom provider: `connect` adds or changes it, and `cancel` stops the test. A test in progress
 * ignores a second `connect`. This is not a mutation: its variables, with the key, would stay in the cache.
 */
export function useCustomProvider(id?: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const attempt = useRef<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const stop = () => {
    attempt.current = null;
    setConnecting(false);
  };
  const refresh = () =>
    Promise.all(
      [queryKeys.vendors, queryKeys.secrets, queryKeys.modelFavorites].map((queryKey) =>
        qc.invalidateQueries({ queryKey }),
      ),
    );
  return {
    connecting,
    /** `null`: a test runs already, or the User cancelled this one. */
    connect: async (
      input: Omit<AddCustomProviderInput, "attempt"> | Omit<ChangeCustomProviderInput, "attempt">,
    ): Promise<CustomProviderResult | null> => {
      if (attempt.current) return null;
      // Only this User sees it. React Native has no `crypto.randomUUID`.
      const mine = `try_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      attempt.current = mine;
      setConnecting(true);
      try {
        const body = { ...input, attempt: mine };
        const result = id
          ? await api.changeCustomProvider(id, body)
          : await api.addCustomProvider(body as AddCustomProviderInput);
        if (result.status === "saved") {
          qc.setQueryData(queryKeys.vendors, result.vendors);
          void qc.invalidateQueries({ queryKey: queryKeys.secrets });
        }
        return attempt.current === mine ? result : null;
      } catch (error) {
        if (attempt.current !== mine) return null;
        throw error;
      } finally {
        if (attempt.current === mine) stop();
      }
    },
    /** The User closed the form. If the server saved the provider just before, the list shows it. */
    cancel: () => {
      const running = attempt.current;
      if (!running) return;
      stop();
      void api
        .cancelCustomProvider(running)
        .catch(() => undefined)
        .then(refresh);
    },
  };
}

// --------------------------------------------------------------------------- Apps

export function useApps() {
  const api = useApiClient();
  return useAuthQuery(settings.appsOptions(api));
}

/** An account can be through the MCP server of its App. That list has its name and its status. */
const refreshMcpAccounts = (qc: QueryClient) => qc.invalidateQueries({ queryKey: queryKeys.mcp, exact: true });

/** What one App can do, by Action Class. It needs no Composio Key. */
export function useApp(toolkit: string) {
  const api = useApiClient();
  return useAuthQuery(settings.appOptions(api, toolkit));
}

export function useConnectApp() {
  const api = useApiClient();
  return useMutation({
    mutationFn: ({ toolkit, input }: { toolkit: string; input?: ConnectAppInput }) => api.connectApp(toolkit, input),
    networkMode: "always",
  });
}

export function useRenameAppAccount(toolkit: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ account, name }: { account: string; name: string | null }) =>
      api.renameAppAccount(toolkit, account, { name }),
    // The name is private.
    gcTime: 0,
    networkMode: "always",
    onSuccess: async (data) => {
      refreshSuggestions(qc, "@");
      qc.setQueryData(queryKeys.apps, data);
      await refreshMcpAccounts(qc);
    },
  });
}

/** A second open can reuse the last successful Composio check. Sign-in still polls. */
export function useCheckAppConnections() {
  const qc = useQueryClient();
  const { mutate } = useRefreshApps();
  return useCallback(() => {
    const checked = qc.getQueryState(queryKeys.connectionsChecked);
    if (!checked || checked.isInvalidated || Date.now() - checked.dataUpdatedAt >= settings.SETTINGS_MS) mutate();
  }, [mutate, qc]);
}

export function useRefreshApps() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.refreshApps(),
    networkMode: "always",
    onSuccess: async (data) => {
      refreshSuggestions(qc, "@");
      qc.setQueryData(queryKeys.apps, data);
      qc.setQueryData(queryKeys.connectionsChecked, true);
      await qc.invalidateQueries({ queryKey: queryKeys.onboarding });
    },
  });
}

export function useDisconnectApp() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (toolkit: string) => api.disconnectApp(toolkit),
    networkMode: "always",
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.apps, data);
      refreshSuggestions(qc, "@");
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.allRoutines });
      return refreshBotSettings(qc);
    },
  });
}

/** Both steps of `Disconnect` for one account: what pauses, then the Disconnect with exactly that list. */
export function useDisconnectAppAccount() {
  const api = useApiClient();
  const qc = useQueryClient();
  const pauses = useMutation({
    mutationFn: ({ toolkit, account }: { toolkit: string; account: string }) =>
      api.getAppAccountPauses(toolkit, account),
    gcTime: 0,
    networkMode: "always",
  });
  const disconnect = useMutation({
    mutationFn: ({ toolkit, account, ...body }: { toolkit: string; account: string } & DisconnectAppAccountInput) =>
      api.disconnectAppAccount(toolkit, account, body),
    gcTime: 0,
    networkMode: "always",
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.apps, data);
      refreshSuggestions(qc, "@");
    },
    // A `Disconnect` that stops in the middle can already change the status of the account.
    onError: () => qc.invalidateQueries({ queryKey: queryKeys.apps }),
    onSettled: async () => {
      await refreshMcpAccounts(qc);
      void refreshBotSettings(qc);
      void qc.invalidateQueries({ queryKey: queryKeys.allRoutines });
      void qc.invalidateQueries({ predicate: ({ queryKey }) => queryKeys.isBotRoutine(queryKey) });
    },
  });
  return { pauses, disconnect };
}

export function useAppsWebhook() {
  const api = useApiClient();
  return useAuthQuery(settings.appsWebhookOptions(api));
}

// ---------------------------------------------------------------------------- MCP

export function useMcpServers() {
  const api = useApiClient();
  return useAuthQuery(settings.mcpOptions(api));
}

function useMcpMutation<B, R>(
  fn: (api: ApiClient, body: B) => Promise<R>,
  also: ReadonlyArray<readonly string[]> = [],
  onDone?: (qc: QueryClient) => Promise<void>,
) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: B) => fn(api, body),
    // The body can have a client secret, so it does not stay in the cache.
    gcTime: 0,
    networkMode: "always",
    // Also after an error: a tool that changed must show its new definition.
    onSuccess: () => refreshSuggestions(qc, "@"),
    onSettled: () =>
      Promise.all([...[queryKeys.mcp, ...also].map((queryKey) => qc.invalidateQueries({ queryKey })), onDone?.(qc)]),
  });
}

export function useAddMcpServer() {
  return useMcpMutation((api, body: RouteBody<"addMcpServer">) => api.addMcpServer(body), [queryKeys.secrets]);
}

const SIGN_IN_POLL_MS = 2_000;

/** Reads a sign-in until it ends. The vendor page is in front, so it also reads in the background. */
export function useMcpSignIn(id: string | null) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.mcpSignInOptions(api, id),
    enabled: id !== null,
    gcTime: 0,
    refetchInterval: (query) =>
      isSignedOut(query.state.error) || (query.state.data && query.state.data.status !== "waiting")
        ? false
        : SIGN_IN_POLL_MS,
    refetchIntervalInBackground: true,
  });
}

export function useCancelMcpSignIn() {
  return useMcpMutation((api, id: string) => api.cancelMcpSignIn(id));
}

export function useConfirmMcpTools() {
  return useMcpMutation(
    (api, args: { id: string } & RouteBody<"confirmMcpTools">) => api.confirmMcpTools(args.id, { tools: args.tools }),
    [],
    refreshBotSettings,
  );
}

export function useRefreshMcpServer() {
  return useMcpMutation((api, id: string) => api.refreshMcpServer(id));
}

/** Starts a new sign-in. The server does not change until the User finishes it. */
export function useSignInMcpServer() {
  return useMcpMutation((api, args: { id: string } & RouteBody<"signInMcpServer">) =>
    api.signInMcpServer(args.id, { signIn: args.signIn, ...(args.client ? { client: args.client } : {}) }),
  );
}

export function useRemoveMcpServer() {
  return useMcpMutation((api, id: string) => api.removeMcpServer(id), [], refreshBotSettings);
}

// ------------------------------------------------------------------------- Skills

export function useSkills() {
  const api = useApiClient();
  return useAuthQuery(settings.skillsOptions(api));
}

/** Newer versions and missing sources. It is a second request, so a failed check never hides the installed Skills. */
export function useSkillChecks() {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.skillChecksOptions(api),
    retry: false,
  });
}

/** `installedAt`: the files change only with an installation. The same commit can come from another folder. */
export function useSkillFile(slug: string, installedAt: string, path: string, { enabled = true } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.skillFileOptions(api, slug, installedAt, path),
    enabled,
  });
}

export function useRepositorySkills() {
  const api = useApiClient();
  return useMutation({
    mutationFn: (body: RouteBody<"listRepositorySkills">) => api.listRepositorySkills(body),
    networkMode: "always",
  });
}

/** Step 1: fetch every file for review (nothing installs yet). */
export function useReviewSkill() {
  const api = useApiClient();
  return useMutation({ mutationFn: (body: RouteBody<"reviewSkill">) => api.reviewSkill(body), networkMode: "always" });
}

export function useReviewSkillUpdate() {
  const api = useApiClient();
  return useMutation({ mutationFn: (slug: string) => api.reviewSkillUpdate(slug), networkMode: "always" });
}

/** Step 2: install exactly the reviewed files. */
export function useInstallSkill() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"installSkill">) => api.installSkill(body),
    networkMode: "always",
    onSuccess: async (_, input) => {
      refreshSuggestions(qc, "/");
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.skills }),
        qc.invalidateQueries({ queryKey: queryKeys.skillCatalog }),
      ]);
      if (input.copyBot) await qc.invalidateQueries({ queryKey: queryKeys.botSettings(input.copyBot) });
    },
  });
}

export function useRemoveSkill() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => api.removeSkill(slug),
    networkMode: "always",
    onSuccess: () => {
      refreshSuggestions(qc, "/");
      return Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.skills }),
        qc.invalidateQueries({ queryKey: queryKeys.skillCatalog }),
        refreshBotSettings(qc),
      ]);
    },
  });
}

// ------------------------------------------------------------------- live state

/** Subscribe to a `LiveStore` (fed by `useChat({ onCustomEvent })`). */
export function useLiveState(store: LiveStore): LiveState {
  return useSyncExternalStore(
    (onChange) => store.subscribe(onChange),
    () => store.getState(),
    () => store.getState(),
  );
}

/** The working or waiting turn of a thread (Worked Trace row, round Stop button). */
export function useActiveTurn(store: LiveStore, threadId = "main") {
  return activeTurn(useLiveState(store), threadId);
}

/**
 * Invalidate after a live event. React Query does not start a new request while the first one is still loading, and
 * that request can be older than the event. So load these queries one more time after it.
 */
function refreshLive(qc: QueryClient, filters: InvalidateQueryFilters) {
  const firstLoad = qc
    .getQueryCache()
    .findAll(filters)
    .some((q) => q.state.data === undefined && q.state.fetchStatus !== "idle");
  const done = qc.invalidateQueries(filters);
  if (firstLoad) void done.then(() => qc.invalidateQueries(filters));
}

/**
 * Keep HTTP queries fresh from live events: refetch messages on `thread-updated`, Approvals on
 * `approval-updated`, and turns when a turn waits or ends. Each event loads only what it can change: one
 * Approval has about 20 events, so a read that is not necessary counts many times (#246).
 */
export function useLiveInvalidation(bot: string, store: LiveStore, threadId = "main") {
  const qc = useQueryClient();
  const state = useLiveState(store);
  const version = state.threadVersion[threadId] ?? 0;
  const approvalVersion = state.approvalVersion ?? 0;
  const legacy = state.legacyStatus;
  const statuses = legacy && `${legacy.runId}:${legacy.status}`;
  const waitingOrEnded = state.turnRefresh;
  const ended = legacy?.status !== "working" && legacy?.status !== "waiting" && statuses;
  useEffect(() => {
    if (version > 0) refreshLive(qc, { queryKey: queryKeys.messages(bot, threadId) });
  }, [qc, bot, threadId, version]);
  useEffect(() => {
    if (approvalVersion === 0) return;
    refreshLive(qc, { queryKey: queryKeys.allApprovals(bot) });
    // An event of the Activity Log shows if its Approval still waits.
    refreshLive(qc, { queryKey: queryKeys.allActivity(bot) });
    // A Task shows the open Approval of the Run that works on it.
    refreshLive(qc, { queryKey: queryKeys.allTasks });
  }, [qc, bot, approvalVersion]);
  useEffect(() => {
    if (waitingOrEnded) refreshLive(qc, { queryKey: queryKeys.turns(bot, threadId) });
  }, [qc, bot, threadId, waitingOrEnded]);
  useEffect(() => {
    // The Sidebar has its message, count, and status from the conversations. Names and `Paused` have no event.
    if (ended) refreshLive(qc, { queryKey: queryKeys.bots, exact: true });
  }, [qc, ended]);
  useEffect(() => {
    if (!statuses) return;
    // The event has all data of a Turn that starts, for this page. The next page must load it.
    void qc.invalidateQueries({ queryKey: queryKeys.turns(bot, threadId), refetchType: "none" });
    // Bot tools change Routines, Tasks, and Memory during turns.
    refreshLive(qc, { queryKey: queryKeys.allRoutines });
    refreshLive(qc, { queryKey: queryKeys.botRoutines(bot) });
    refreshLive(qc, { queryKey: queryKeys.allTasks });
    refreshLive(qc, { queryKey: queryKeys.memory(bot) });
  }, [qc, bot, threadId, statuses]);
  const deskVersion = state.deskVersion ?? 0;
  useEffect(() => {
    if (deskVersion > 0) refreshLive(qc, { queryKey: queryKeys.allDesk });
  }, [qc, deskVersion]);
  const { conversationRead } = state;
  useEffect(() => {
    if (conversationRead) showConversationRead(qc, conversationRead);
  }, [qc, conversationRead]);
  const conversationVersion = state.conversationVersion ?? 0;
  useEffect(() => {
    if (conversationVersion > 0) refreshLive(qc, { queryKey: queryKeys.conversations });
  }, [qc, conversationVersion]);
}

/**
 * Notification events (`duckbot.notification`) as a callback: the shell shows a toast on web and
 * mobile. The Desktop app reads Desk for its alerts (`DesktopAlerts`). Text is fixed sentences only.
 */
export function useLiveNotifications(
  store: LiveStore,
  onNotify: (n: {
    kind: string;
    title: string;
    body: string;
    deskItemId: string;
    openOnly?: boolean | undefined;
  }) => void,
) {
  const n = useLiveState(store).notification;
  const seq = n?.seq ?? 0;
  useEffect(() => {
    if (n && seq > 0) onNotify(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per event
  }, [seq]);
}

// ------------------------------------------------------------- Desk (M2)

export function useDeskItem(id: string | undefined) {
  const api = useApiClient();
  const closing = useDismissals();
  const query = useAuthQuery({ ...deskItemOptions(api, id ?? ""), enabled: !!id });
  return { ...query, dismissing: !!query.data && closing.includes(query.data.id) };
}

export function useDismissDeskItem(item?: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  // A pending dismissal unmounts the card. Its replacement must still see the refusal.
  const last = useMutationState({
    filters: { mutationKey: DISMISS, predicate: (m) => m.state.variables === item },
    select: (m) => m.state.error,
  }).at(-1);
  const mutation = useMutation({
    mutationKey: DISMISS,
    mutationFn: (id: string) => api.dismissDeskItem(id),
    // Offline, fail now. An answer that waits would run the action later without a click.
    networkMode: "always",
    // Also after an error: another Surface can have the first answer, or the reply was lost.
    onSettled: (_data, error) => {
      const loaded = qc.invalidateQueries({ queryKey: queryKeys.allDesk });
      // The error shows at once.
      return error ? undefined : loaded;
    },
  });
  return { ...mutation, error: item ? (last ?? null) : mutation.error };
}

export function useResolveMissedRun() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { bot: string; id: string; action: "run" | "skip" }) =>
      api.resolveMissedRun(args.bot, args.id, args.action),
    // Offline, fail now. An answer that waits would run the action later without a click.
    networkMode: "always",
    // Also after an error: another Surface can have the first answer, or the reply was lost.
    onSettled: (_data, error) => {
      const loaded = Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.allDesk }),
        qc.invalidateQueries({ queryKey: queryKeys.allRoutines }),
      ]);
      return error ? undefined : loaded;
    },
  });
}

// ----------------------------------------------------------- Memory (M2)

const ACTIVITY_REFRESH_MS = 15_000;

export function useMemorySummary(bot: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...memorySummaryOptions(api, bot),
    // Background work and a new day change the counts without an event on the socket.
    refetchInterval: ACTIVITY_REFRESH_MS,
  });
}

export function useProfile(bot: string) {
  const api = useApiClient();
  return useAuthQuery(profileOptions(api, bot));
}

/** One change of Memory by the User. */
function useMemoryMutation<Args, Result>(bot: string, mutationFn: (args: Args) => Promise<Result>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    // Offline, fail now. A change that waits would run later without a click.
    networkMode: "always",
    // Also after an error: another Surface can have changed the entry, or the reply was lost.
    onSettled: (_data, error) => {
      const loaded = qc.invalidateQueries({ queryKey: queryKeys.memory(bot) });
      return error ? undefined : loaded;
    },
  });
}

export function useSetProfileEntry(bot: string) {
  const api = useApiClient();
  return useMemoryMutation(bot, (body: RouteBody<"setProfileEntry">) => api.setProfileEntry(bot, body));
}

export function useProfileProposals(bot: string, status?: string) {
  const api = useApiClient();
  return useAuthQuery(proposalsOptions(api, bot, status));
}

export function useResolveProposal(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; approved: boolean }) => api.resolveProposal(bot, args.id, args.approved),
    // Offline, fail now. An answer that waits would run the action later without a click.
    networkMode: "always",
    // Also after an error: another Surface can have the first answer, or the reply was lost.
    onSettled: (_data, error) => {
      const loaded = Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.memory(bot) }),
        qc.invalidateQueries({ queryKey: queryKeys.allDesk }),
      ]);
      return error ? undefined : loaded;
    },
  });
}

export function useLongTermMemory(bot: string, q = "") {
  const api = useApiClient();
  return useAuthQuery(longTermOptions(api, bot, q));
}

export function useAddLongTerm(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => api.addLongTerm(bot, content),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.memory(bot) }),
  });
}

export function useUpdateLongTerm(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; content: string }) => api.updateLongTerm(bot, args.id, args.content),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.memory(bot) }),
  });
}

export function useDeleteLongTerm(bot: string) {
  const api = useApiClient();
  return useMemoryMutation(bot, (id: string) => api.deleteLongTerm(bot, id));
}

export function useMemoryChangelog(bot: string, run?: string) {
  const api = useApiClient();
  return useAuthQuery(changelogOptions(api, bot, run));
}

export function useUndoMemoryChange(bot: string) {
  const api = useApiClient();
  return useMemoryMutation(bot, (id: string) => api.undoMemoryChange(bot, id));
}

export function useActivityLog(
  bot: string,
  query: { day?: string; q?: string } = {},
  options: { refreshMs?: number } = {},
) {
  const api = useApiClient();
  return useAuthQuery({
    ...activityOptions(api, bot, query),
    // An answer on another Surface ends the wait of an event, also on a past day and in a search.
    refetchInterval: ({ state }) =>
      options.refreshMs ?? (state.data?.entries.some((e) => e.waiting) ? ACTIVITY_REFRESH_MS : false),
  });
}

/** Export: returns `{ filename, mimeType, content }`. The Surface saves it (download or share sheet). */
export function useExportMemory(bot: string) {
  const api = useApiClient();
  return useMutation({
    mutationFn: (format: "markdown" | "json") => api.exportMemory(bot, format),
    // Offline, fail now, so the dialog can offer `Retry`.
    networkMode: "always",
  });
}

export function useDreamNow(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.dreamNow(bot),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.memory(bot) });
      await qc.invalidateQueries({ queryKey: queryKeys.allDesk });
    },
  });
}

// -------------------------------------------------- Routines, Runs, Tasks (M2)

/** Read-only week agenda, Routines, and Triggers. Routines change only through chat. */
export function useRoutines(
  query: { bot?: string; from?: string; to?: string } = {},
  { enabled = true }: { enabled?: boolean } = {},
) {
  const api = useApiClient();
  return useAuthQuery({
    enabled,
    ...routinesOptions(api, query),
  });
}

/** One Routine with its Runs and Missed Runs. An empty `id` or `bot` loads nothing. */
export function useRoutine(bot: string, id: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...routineOptions(api, bot, id),
    enabled: Boolean(bot && id),
    // Follow a working Run until it has a result.
    refetchInterval: ({ state }) => (state.data?.runs[0]?.status === "running" && !state.error ? 5_000 : false),
  });
}

export function useReviewRoutine(bot: string, id: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prompt: string) => api.reviewRoutine(bot, id, { prompt }),
    networkMode: "always",
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.routine(bot, id), data);
      void qc.invalidateQueries({ queryKey: queryKeys.allRoutines });
    },
  });
}

export function useRunRoutineNow(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.runRoutineNow(bot, id),
    // Offline, fail now. A request that waits would start the Run later without a click.
    networkMode: "always",
    // Not awaited: the dialog closes when the Run started, not when the lists are fresh.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.allRoutines });
      void qc.invalidateQueries({ queryKey: queryKeys.botRoutines(bot) });
    },
  });
}

export function useRuns(bot: string, routine?: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...runsOptions(api, bot, routine),
  });
}

export function useTasks(
  query: { bot?: string; status?: string; label?: string } = {},
  options: { poll?: boolean } = {},
) {
  const api = useApiClient();
  const shown = useShownTask();
  const creating = useMutationState({
    filters: { mutationKey: TASK_CREATE, status: "pending" },
    select: (m) => m.state.context as PendingTask | undefined,
  });
  const { bot, status, label } = query;
  return useAuthQuery({
    ...tasksOptions(api, query),
    select: useCallback(
      (tasks: TaskView[]) => {
        const rows = tasks.map(shown);
        for (const pending of creating) {
          if (!pending) continue;
          const { row, known } = pending;
          if (
            (bot && bot !== pending.bot) ||
            (status && status !== row.status) ||
            (label && !row.labels.includes(label))
          )
            continue;
          // A poll can see the new Task before the POST returns its ID.
          if (!tasks.some((t) => !known.has(t.id) && t.assignedBotId === row.assignedBotId && t.title === row.title))
            rows.push(row);
        }
        return rows;
      },
      [shown, creating, bot, status, label],
    ),
    refetchInterval: ({ state }) => (options.poll && !isSignedOut(state.error) ? taskRefreshMs(state.data) : false),
  });
}

// ---------------------------------------------------- Kanban and Task detail (M7)

interface TaskMove {
  task: string;
  status: TaskStatus;
}
const TASK_CHANGE = ["tasks", "change"];
const TASK_MOVE = [...TASK_CHANGE, "move"];
const TASK_EDIT = [...TASK_CHANGE, "edit"];
const TASK_CREATE = ["tasks", "create"];
type TaskEdit = { task: string; body: RouteBody<"updateTask"> };
type PendingTask = { row: TaskView; bot: string; known: Set<string> };

/**
 * Show pending edits and moves in order. A refusal removes only the change that failed.
 */
function useShownTask(): (task: TaskView) => TaskView {
  const changes = useMutationState({
    filters: { mutationKey: TASK_CHANGE, status: "pending" },
    select: (m) => m.state.variables as TaskMove | TaskEdit,
  });
  return useCallback(
    (task) => {
      let row = task;
      for (const change of changes) {
        if (change.task !== task.id) continue;
        if ("body" in change) {
          row = { ...row, ...change.body } as TaskView;
          if (change.body.detail !== undefined) row.detailLine = taskDetailLine(row);
        } else row = { ...row, status: change.status };
      }
      return row;
    },
    [changes],
  );
}

/** One Task (Task detail panel). `null` turns it off. */
export function useTask(task: string | null, options: { refetchInterval?: number } = {}) {
  const api = useApiClient();
  const shown = useShownTask();
  return useAuthQuery({
    ...taskOptions(api, task ?? ""),
    select: shown,
    enabled: !!task,
    // A removed Task does not come back.
    refetchInterval: ({ state }) =>
      state.error instanceof ApiError && [401, 404].includes(state.error.status)
        ? false
        : (options.refetchInterval ?? false),
  });
}

function useTaskMutation<V>(fn: (api: ApiClient, vars: V) => Promise<unknown>) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: V) => fn(api, vars),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.allTasks }),
  });
}

export function useCreateTask() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TASK_CREATE,
    networkMode: "always",
    retry: false,
    mutationFn: (body: RouteBody<"createTask">) => api.createTask(body),
    onMutate: ({ bot, ...input }): PendingTask | undefined => {
      const bots = qc.getQueryData<Bot[]>(queryKeys.bots) ?? qc.getQueryData<MeResponse>(queryKeys.me)?.bots;
      const assignedBotId = bots?.find((b) => b.slug === bot)?.id ?? bot;
      const now = new Date().toISOString();
      const draft = TaskView.safeParse({
        ...input,
        id: "pending:" + now,
        assignedBotId,
        status: input.status ?? "todo",
        origin: { kind: "user" },
        detailLine: input.detail || "From you",
        createdAt: now,
        updatedAt: now,
      });
      if (!draft.success) return;
      const known = new Set(qc.getQueryData<TaskView[]>(queryKeys.tasks())?.map((t) => t.id));
      return { bot, known, row: draft.data };
    },
    onSuccess: (saved) => {
      qc.setQueryData<TaskView[]>(queryKeys.tasks(), (rows) =>
        rows && !rows.some((t) => t.id === saved.id) ? [...rows, saved] : rows,
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.allTasks }),
  });
}

/**
 * Moves a Task. `useTasks` and `useTask` show the new status at once. `onRefused` runs only for the
 * newest move of a Task, also when the User already moved another Task.
 */
export function useMoveTask(onRefused?: (error: Error) => void) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TASK_MOVE,
    // One move at a time: the server gets the moves in the order of the User.
    scope: { id: TASK_CHANGE.join("/") },
    // Offline, fail now. A move that waits would run later without a click.
    networkMode: "always",
    retry: false,
    mutationFn: (vars: TaskMove) => api.moveTask(vars.task, { status: vars.status }),
    onSuccess: (saved) => saveTask(qc, saved),
    onError: (error, { task }) => {
      const waiting = qc.getMutationCache().findAll({
        mutationKey: TASK_MOVE,
        status: "pending",
        predicate: (m) => (m.state.variables as TaskMove).task === task,
      });
      if (waiting.length === 1) onRefused?.(error);
    },
    // Not awaited: the next move must not wait for the refresh.
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.allTasks }),
  });
}

function saveTask(qc: QueryClient, saved: TaskView) {
  qc.setQueriesData<TaskView | TaskView[]>({ queryKey: queryKeys.allTasks }, (data) => {
    if (Array.isArray(data)) return data.map((t) => (t.id === saved.id ? saved : t));
    return data?.id === saved.id ? saved : data;
  });
}

export function useUpdateTask() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TASK_EDIT,
    scope: { id: TASK_CHANGE.join("/") },
    networkMode: "always",
    retry: false,
    mutationFn: ({ task, body }: TaskEdit) => api.updateTask(task, body),
    onSuccess: (saved) => saveTask(qc, saved),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.allTasks }),
  });
}

/**
 * A Task action that must succeed or fail now. The default mode waits for the network without an
 * error, and then runs later without a click. The answer of the server shows at once. The refresh
 * is not awaited; after a lost answer it shows the real state.
 */
function useTaskAction<V>(fn: (api: ApiClient, vars: V) => Promise<TaskView>) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: V) => fn(api, vars),
    networkMode: "always",
    retry: false,
    onSuccess: (task) => {
      qc.setQueryData(queryKeys.task(task.id), task);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.allTasks }),
  });
}

export function useReleaseTask() {
  return useTaskAction((api, task: string) => api.releaseTask(task));
}

export function useLinkTaskThread() {
  return useTaskAction((api, vars: { task: string; body: RouteBody<"linkTaskThread"> }) =>
    api.linkTaskThread(vars.task, vars.body),
  );
}

export function useUnlinkTaskThread() {
  return useTaskMutation((api, task: string) => api.unlinkTaskThread(task));
}

// ---------------------------------------------------- MCP Control Plane (M7)

/** Coding Agents with access (Settings `Apps` → `Agents with access`). */
export function useAgents() {
  const api = useApiClient();
  return useAuthQuery(settings.agentsOptions(api));
}

export function useRevokeAgent() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (clientId: string) => api.revokeAgent(clientId),
    networkMode: "always",
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}

/** `Where you're logged in`. Without a network, the page shows the error and does not load forever. */
export function useDevices() {
  const api = useApiClient();
  return useAuthQuery({ ...settings.devicesOptions(api), networkMode: "always" });
}

/** Without an ID: all other devices. */
export function useLogOutDevice() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useCallback(
    async (id?: string) => {
      await (id === undefined ? api.logOutOtherDevices() : api.logOutDevice(id));
      // The server confirmed it, also if the next load fails.
      qc.setQueryData<LoggedInDevice[]>(queryKeys.devices, (all) =>
        all?.filter((d) => d.current || (id !== undefined && d.id !== id)),
      );
      void qc.invalidateQueries({ queryKey: queryKeys.devices });
    },
    [api, qc],
  );
}

/** Consent screen data for the signed query's `client_id` and `scope`. */
export function useConsentInfo(query: { client_id: string; scope?: string } | null) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.consentOptions(api, query),
    enabled: !!query,
    retry: false,
  });
}

export function useDecideConsent() {
  const qc = useQueryClient();
  const api = useApiClient();
  return useMutation({
    mutationFn: (body: RouteBody<"decideConsent">) => api.decideConsent(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}

// ---------------------------------------------------- Notifications (M2)

/** M8 Settings > Email. Also tells the send-preview card when the daily send limit is reached. */
export function useEmailSettings(options: { enabled?: boolean } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.emailSettingsOptions(api),
    refetchInterval: (query) => (query.state.data?.connection?.status === "waiting" ? 15000 : false),
    enabled: options.enabled ?? true,
  });
}

export function useUpdateEmailSettings() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"updateEmailSettings">) => api.updateEmailSettings(body),
    networkMode: "always",
    onSuccess: (data) => qc.setQueryData(queryKeys.emailSettings, data),
  });
}

export function useTelegramSettings(options: { enabled?: boolean; pollWhileWaiting?: boolean } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.telegramSettingsOptions(api),
    refetchInterval: (query) => {
      if (!options.pollWhileWaiting) return false;
      const data = query.state.data;
      if (!data || data.status !== "waiting") return false;
      if (data.linkExpiresAt !== null && Date.now() >= data.linkExpiresAt) return false;
      return 2000;
    },
    enabled: options.enabled ?? true,
  });
}

export function useChangeTelegramConnection() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"changeTelegramConnection">) => api.changeTelegramConnection(body),
    networkMode: "always",
    onSuccess: (data) => qc.setQueryData(queryKeys.telegramSettings, data.settings),
  });
}

export function useUpdateTelegramSettings() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    scope: { id: queryKeys.telegramSettings.join("/") },
    mutationFn: (body: RouteBody<"updateTelegramSettings">) => api.updateTelegramSettings(body),
    networkMode: "always",
    onSuccess: (data) => qc.setQueryData(queryKeys.telegramSettings, data),
  });
}

export function useNotificationSettings() {
  const api = useApiClient();
  return useAuthQuery(settings.notificationSettingsOptions(api));
}

export function useUpdateNotificationSettings() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    // One at a time: an older answer must not replace a newer one.
    scope: { id: queryKeys.notificationSettings.join("/") },
    mutationFn: (body: RouteBody<"updateNotificationSettings">) => api.updateNotificationSettings(body),
    networkMode: "always",
    onSuccess: (data) => qc.setQueryData(queryKeys.notificationSettings, data),
  });
}

/** `Send a test`. This Desktop looks for the test at once, and does not wait for its next check of Desk. */
export function useSendTestNotification() {
  const api = useApiClient();
  const qc = useQueryClient();
  const { kind } = usePlatform();
  return useMutation({
    mutationFn: () => api.sendTestNotification(),
    networkMode: "always",
    onSuccess: () => {
      if (kind === "desktop") void qc.invalidateQueries({ queryKey: queryKeys.desk() });
    },
  });
}

/** `Devices` in Settings > Notifications. Without a network, the page shows the error and does not load forever. */
export function useNotificationDevices() {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.notificationDevicesOptions(api),
    networkMode: "always",
  });
}

/** Turns one other device on or off. A device that left the list goes away without an error. */
export function useSwitchNotificationDevice() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useCallback(
    async (id: string, enabled: boolean) => {
      const change = (next: (all: NotificationDevice[]) => NotificationDevice[]) =>
        qc.setQueryData<NotificationDevice[]>(queryKeys.notificationDevices, (all) => all && next(all));
      try {
        await api.switchNotificationDevice(id, enabled);
        await qc.cancelQueries({ queryKey: queryKeys.notificationDevices });
        change((all) => all.map((d) => (d.id === id ? { ...d, state: enabled ? "on" : "off" } : d)));
      } catch (error) {
        const code = error instanceof ApiError ? error.code : null;
        if (code !== "not_found" && code !== "conflict") throw error;
        // It is gone, or it blocks notifications now.
        change((all) =>
          code === "not_found"
            ? all.filter((d) => d.id !== id)
            : all.map((d) => (d.id === id ? { ...d, state: "blocked" } : d)),
        );
      }
      void qc.invalidateQueries({ queryKey: queryKeys.notificationDevices });
    },
    [api, qc],
  );
}

/**
 * The Web Push of this browser. `register` saves it after each start and does not change the switch. `enable` is the
 * User who turns it on. `disable` removes it from the browser too, so no other device can turn it on again.
 * `permission` is `unsupported` on Desktop and mobile (they use native notifications).
 */
export function usePushDevice() {
  const api = useApiClient();
  const platform = usePlatform();
  const [permission, setPermission] = useState<PushPermission>(() => platform.push?.permission() ?? "unsupported");
  const save = useCallback(
    async (changes: { enabled: boolean; changed?: true }) => {
      if (!platform.push) return null;
      const { publicKey } = await api.vapidKey();
      // The User did not refuse: this server has no Web Push.
      if (!publicKey) throw new Error("No Web Push on this server");
      const sub = await platform.push.subscribe(publicKey);
      setPermission(platform.push.permission());
      if (!sub) return null;
      return (await api.savePushSubscription({ surface: "web", ...sub, ...changes })).enabled;
    },
    [api, platform],
  );
  /** `enabled`: the last state that this browser knows. Null: no registration. */
  const register = useCallback((enabled: boolean) => save({ enabled }), [save]);
  const enable = useCallback(async () => (await save({ enabled: true, changed: true })) !== null, [save]);
  const disable = useCallback(async () => {
    const endpoint = await platform.push?.unsubscribe();
    if (endpoint) await api.removePushSubscription(endpoint);
    setPermission(platform.push?.permission() ?? "unsupported");
  }, [api, platform]);
  return { permission, register, enable, disable };
}

/**
 * D7 rule: ask for browser notification permission only when the first `Needs you` item
 * arrives, never at sign-up. `shouldAsk` is true once per browser until the User answers.
 */
export function useNotificationPrompt(needsYouCount: number) {
  const push = usePushDevice();
  const key = "duckbot.notifyPromptDismissed";
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, "1");
    } catch {
      // storage unavailable: remember for this session only
    }
  }, []);
  const shouldAsk = needsYouCount > 0 && push.permission === "default" && !dismissed;
  return {
    shouldAsk,
    allow: async () => {
      await push.enable().catch(() => false);
      dismiss();
    },
    dismiss,
  };
}

// ------------------------------------------------------------------- M3: Desktops and Computer

/** Settings > Computers (G6 / F lane): Desktops with presence, and the Computer. Polls presence. */
export function useComputers(options: { refreshMs?: number } = {}) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.computersOptions(api),
    // Without a network, the page shows the error and does not load forever.
    networkMode: "always",
    refetchOnReconnect: "always",
    refetchInterval: options.refreshMs ?? 15_000,
  });
}

export function useEditComputer() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (edit: Parameters<typeof api.editComputer>[0]) => api.editComputer(edit),
    networkMode: "always",
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

/** Another Surface can change a Main model or start a Run while Settings stays open. */
export function useRefreshAgentAssignments() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({
        predicate: ({ queryKey }) => queryKeys.isAssignment(queryKey),
      }),
      qc.invalidateQueries({ queryKey: queryKeys.modelSlots }),
      qc.invalidateQueries({ queryKey: queryKeys.computers }),
    ]);
}

export function useComputerAction() {
  const refreshAssignments = useRefreshAgentAssignments();
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: Parameters<typeof api.computerAction>[0]) => api.computerAction(action),
    networkMode: "always",
    onError: async (_, action) => {
      if (typeof action !== "string" && action.action === "remove-agent") {
        await refreshAssignments();
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

/** Pair a Desktop with the code it shows. Errors: `invalid_code`, `expired_code`, `rate_limited`. */
export function useConfirmPairing() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (code: string) => api.confirmDesktopPairing(code),
    networkMode: "always",
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

export function useDesktopFolder(desktopId: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"desktopFolder">) => api.desktopFolder(desktopId, body),
    networkMode: "always",
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

export function useRevokeDesktop() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (desktopId: string) => api.revokeDesktop(desktopId),
    networkMode: "always",
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

export function useDetectDesktopAgents() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (desktopId: string) => api.detectDesktopAgents(desktopId),
    networkMode: "always",
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.computers }),
  });
}

// ------------------------------------------------------------------- M3: Coding Agent Runs

/** Settings shows all active Runs, including those outside the first history page. */
export function useActiveCodingRuns(bots: readonly string[]) {
  return useCodingRunLists(bots);
}

export function useCodingRunLists(bots: readonly string[], computerId?: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const authAllowed = useAuthAllowed();
  return useQueries({
    subscribed: useContext(QueryScreen),
    queries: bots.map((bot) => ({
      ...settings.codingRunListOptions(api, bot, computerId),
      enabled: () => authAllowed && isAuthAllowed(qc),
      retry: resolveAuthRetry(qc, undefined),
      refetchInterval: (query: { state: { data?: unknown[]; error: unknown } }) =>
        computerId || isSignedOut(query.state.error) ? false : query.state.data?.length ? 2_000 : 15_000,
    })),
  });
}

export function useCodingRuns(bot: string) {
  const api = useApiClient();
  return useAuthQuery(settings.codingRunsOptions(api, bot));
}

export function useCodingRun(bot: string, id: string | null, watch = false) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.codingRunOptions(api, bot, id),
    // Settings has no thread socket. Also recover missed chunks while the output view is open.
    refetchInterval: ({ state }) =>
      watch && !isSignedOut(state.error) && state.data && isCodingRunActive(state.data.run.status) ? 2000 : false,
    ...(watch ? { staleTime: 0 } : {}),
    enabled: Boolean(id),
  });
}

export function useStartCodingRun(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"startCodingRun">) => api.startCodingRun(bot, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.codingRuns(bot) }),
  });
}

export function useStopCodingRun(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.stopCodingRun(bot, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.codingRuns(bot) }),
  });
}

/**
 * One Run for the Coding Agent Run card: stored output from HTTP, then live chunks and status
 * from the Thread WS (`duckbot.coding-output`, `duckbot.coding-run`) merged in `seq` order.
 */
export function useLiveCodingRun(bot: string, runId: string | null, store: LiveStore | null, watch = false) {
  const detail = useCodingRun(bot, runId, watch);
  const live = useSyncExternalStore(
    store?.subscribe ?? noopSubscribe,
    () => store?.getState() ?? null,
    () => store?.getState() ?? null,
  );
  const liveRun = runId ? live?.codingRuns?.[runId] : undefined;
  const liveOutput = runId ? (live?.codingOutput?.[runId] ?? []) : [];
  const stored = detail.data?.output ?? [];
  const lastStored = stored.length > 0 ? stored[stored.length - 1]!.seq : 0;
  const merged = [...stored, ...liveOutput.filter((c) => c.seq > lastStored)];
  const output = merged.slice(-2000);
  const removedRows = (detail.data?.removedRows ?? 0) + merged.length - output.length;
  // The next live row already includes gaps held at the end of the snapshot.
  const pendingGaps = merged.length === stored.length ? detail.data?.pendingGaps : undefined;
  // A missed final event must not leave the Run active after a reconnect.
  const saved = detail.data?.run;
  const run = saved && !isCodingRunActive(saved.status) ? saved : (liveRun ?? saved ?? null);
  return {
    run,
    output,
    removedRows,
    pendingGaps,
    isLoading: detail.isLoading,
    error: detail.error,
    refetch: detail.refetch,
  };
}

const noopSubscribe = () => () => undefined;

// ---------------------------------------------------------------------------------------------
// M5 Multi-Bot
// ---------------------------------------------------------------------------------------------

function useInvalidateBots() {
  const qc = useQueryClient();
  return async () => {
    void qc.invalidateQueries({ queryKey: queryKeys.conversations });
    await qc.invalidateQueries({ queryKey: queryKeys.bots });
    await qc.invalidateQueries({ queryKey: queryKeys.me });
  };
}

export function useCreateBot() {
  const api = useApiClient();
  const invalidate = useInvalidateBots();
  return useMutation({ mutationFn: (body: RouteBody<"createBot">) => api.createBot(body), onSuccess: invalidate });
}

export function useUpdateBot(bot: string) {
  const api = useApiClient();
  const invalidate = useInvalidateBots();
  const qc = useQueryClient();
  return useMutation({
    ...directoryWrite("bot", bot),
    mutationFn: (body: RouteBody<"updateBot">) => api.updateBot(bot, body),
    // The server can save the name and then fail on the instructions.
    onError: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) });
    },
    onSuccess: async (saved, { instructions }) => {
      // The screens show the saved text also when the reads below fail.
      qc.setQueryData<Bot[]>(queryKeys.bots, (all) => all?.map((b) => (b.id === saved.id ? saved : b)));
      qc.setQueryData<MeResponse>(
        queryKeys.me,
        (me) => me?.bots && { ...me, bots: me.bots.map((b) => (b.id === saved.id ? { ...b, name: saved.name } : b)) },
      );
      if (instructions !== undefined)
        qc.setQueryData<BotSettings>(queryKeys.botSettings(bot), (s) => s && { ...s, instructions });
      await invalidate();
      await qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) });
    },
  });
}

/** `Download first`: returns `{ filename, mimeType, content }`. The Surface saves it. */
export function useExportBot() {
  const api = useApiClient();
  return useMutation({
    mutationFn: (bot: string) => api.exportBot(bot),
    networkMode: "always",
  });
}

type DeletedBot = Pick<Bot, "id" | "slug" | "name">;

/**
 * Delete Bot. `deleting`: a step failed. The server tries it again, and the same request reports the state.
 * `onDone` and `onFailed` also run when the page that sent the request is closed.
 */
export function useDeleteBot(options: {
  onDone: (status: BotDeletion["status"], bot: DeletedBot) => void;
  onFailed: (bot: DeletedBot) => void;
}) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    // Offline, fail now. A deletion that waits would go out later without a click.
    networkMode: "always",
    mutationFn: async (bot: DeletedBot): Promise<BotDeletion> => {
      try {
        return await api.deleteBot(bot.slug, bot.id);
      } catch (error) {
        // The answer to an earlier request was lost, or the server finished the deletion by itself.
        if (error instanceof ApiError && error.status === 404) return { status: "deleted" };
        throw error;
      }
    },
    onSuccess: ({ status }, bot) => {
      void qc.invalidateQueries({ queryKey: queryKeys.allUsage });
      if (status === "deleted") {
        // At once: no list shows the Bot when the refresh fails.
        const others = <T extends { id: string }>(list: T[] | undefined) => list?.filter((b) => b.id !== bot.id);
        qc.setQueryData<Bot[]>(queryKeys.bots, others);
        qc.setQueryData<MeResponse>(queryKeys.me, (me) => me && { ...me, bots: others(me.bots) ?? [] });
        // A new Bot with the same name must not show the old chats.
        qc.removeQueries({ queryKey: queryKeys.bot(bot.slug) });
        void qc.invalidateQueries({ queryKey: queryKeys.bots, exact: true });
        void qc.invalidateQueries({ queryKey: queryKeys.me });
        for (const queryKey of [
          queryKeys.conversations,
          queryKeys.groups,
          queryKeys.channels,
          queryKeys.allDesk,
          queryKeys.allTasks,
        ])
          void qc.invalidateQueries({ queryKey });
        void qc.invalidateQueries({ queryKey: queryKeys.allRoutines });
      }
      options.onDone(status, bot);
    },
    onError: (_error, bot) => options.onFailed(bot),
  });
}

/** Load the list of Bots again, for example after another Surface deleted one. */
export function useRefreshBots() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.bots, exact: true });
    void qc.invalidateQueries({ queryKey: queryKeys.me });
  }, [qc]);
}

/** Bot Panel `Pause this Bot`. `onDone` also runs when the panel is closed. */
export function usePauseBot(bot: string, onDone?: (result: Awaited<ReturnType<ApiClient["pauseBot"]>>) => void) {
  const api = useApiClient();
  const invalidate = useInvalidateBots();
  const qc = useQueryClient();
  const mutationKey = botSettingsSave(bot);
  return useMutation({
    mutationKey,
    scope: { id: mutationKey.join("/") },
    // Offline, fail now. A pause that waits would go out later without a click.
    networkMode: "always",
    mutationFn: (paused: boolean) => api.pauseBot(bot, paused),
    onSuccess: (result) => {
      onDone?.(result);
      return Promise.all([invalidate(), qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) })]);
    },
    // The answer can be lost after the server saved the change. No wait: offline, these reads do not end.
    onError: () => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) });
    },
  });
}

const HANDOFF_REFRESH_MS = 4000;

/**
 * The open Handoffs that these Bots started, with the slug of the Bot (`from`). `workKey` changes when their
 * work changes. The lists poll while a Bot works, because it can hand work over at each
 * moment, and while a list has an open Handoff.
 */
export function useOpenHandoffs(bots: readonly string[], workKey: string): Array<Delegation & { from: string }> {
  const api = useApiClient();
  const authAllowed = useAuthAllowed();
  const lists = useQueries({
    subscribed: useContext(QueryScreen),
    queries: bots.map((bot) => ({
      ...delegationsOptions(api, bot),
      enabled: authAllowed,
      refetchInterval: (query: { state: { data?: Delegation[]; error: unknown } }) =>
        !isSignedOut(query.state.error) && (workKey !== "" || query.state.data?.some(isOpenDelegation))
          ? HANDOFF_REFRESH_MS
          : false,
    })),
  });
  return lists.flatMap((list, i) => (list.data ?? []).filter(isOpenDelegation).map((d) => ({ ...d, from: bots[i]! })));
}

/** Handoff `Pause` / `Reassign`. */
export function useDelegationAction(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string } & RouteBody<"delegationAction">) => {
      const { id, ...body } = args;
      return api.delegationAction(bot, id, body as RouteBody<"delegationAction">);
    },
    // Also after an error: the Handoff can have a new state.
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.delegations(bot) });
      await qc.invalidateQueries({ queryKey: queryKeys.allTurns(bot) });
    },
  });
}

/** M5: share one Long-term Memory with every Bot (or make it private again). */
export function useShareLongTerm(bot: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; shared: boolean }) => api.shareLongTerm(bot, args.id, args.shared),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.memory(bot) }),
  });
}

// ---------------------------------------------------------------------------------------------
// M6 Groups and Channels
// ---------------------------------------------------------------------------------------------

export function useGroups() {
  const api = useApiClient();
  const shown = useShownName("group");
  return useAuthQuery({
    ...groupsOptions(api),
    select: useCallback((rows: GroupView[]) => rows.map((row) => shown(row, row.id)), [shown]),
  });
}

export function useGroupState(group: string, link?: string) {
  const api = useApiClient();
  const shown = useShownName("group");
  const query = useAuthQuery({
    ...groupOptions(api, group),
    select: useCallback((state: GroupState) => ({ ...state, group: shown(state.group, group) }), [shown, group]),
    enabled: !!group,
  });
  const history = useSurfaceHistory(
    queryKeys.groupState(group),
    useAuthAllowed() && !!query.data,
    query.data?.messages ?? [],
    async (page) => {
      const state = await api.groupPage(group, page);
      const pos = chatPosition(state);
      return pos === undefined ? state.messages : withChatPosition(state.messages, pos);
    },
    link,
  );
  return { ...query, history };
}

export function useCreateGroup() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"createGroup">) => api.createGroup(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.conversations });
      return qc.invalidateQueries({ queryKey: queryKeys.groups });
    },
  });
}

export function useUpdateGroup(group: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    ...directoryWrite("group", group),
    mutationFn: (body: RouteBody<"updateGroup">) => api.updateGroup(group, body),
    onSuccess: (view, body) => {
      if (body.name !== undefined) {
        saveSurfaceName<GroupState>(qc, queryKeys.groupState(group), (state) => ({
          ...state,
          group: { ...state.group, name: view.name },
        }));
      }
      updateDirectory(qc, queryKeys.groups, view);
      return refreshOffline(qc, queryKeys.groupState(group));
    },
  });
}

export function useDeleteGroup() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (group: string) => api.deleteGroup(group),
    onSuccess: (_answer, group) => {
      // At once: `Chat` must not open the deleted Group again when the refresh fails.
      qc.setQueryData<GroupView[]>(queryKeys.groups, (list) => list?.filter((g) => g.id !== group));
      // Only the list: a refresh of the open Group returns 404 before the screen can leave it.
      return qc.invalidateQueries({ queryKey: queryKeys.groups, exact: true });
    },
  });
}

/**
 * A User message must succeed or fail now. The default mode waits for the network without an
 * error, and the User then sees no message and no `Retry`. The refresh after the answer is not
 * part of the send: a slow refresh must not keep the message open.
 */
const POST_MESSAGE = { networkMode: "always", retry: false } as const;

export function usePostGroupMessage(group: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    ...POST_MESSAGE,
    mutationFn: (body: RouteBody<"postGroupMessage">) =>
      api.postGroupMessage(group, body.text, body.idempotencyKey, body.attachments, body.quote),
    onSuccess: () => void refreshOffline(qc, queryKeys.groupState(group)),
  });
}

/** Round Limit card actions: `Continue 3 rounds` and `Request summary`. */
export function useGroupRoundActions(group: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const refresh = () => refreshOffline(qc, queryKeys.groupState(group));
  return {
    continueRounds: useMutation({
      mutationFn: (rounds: number = 3) => api.continueGroup(group, rounds),
      onSuccess: refresh,
    }),
    requestSummary: useMutation({ mutationFn: () => api.summarizeGroup(group), onSuccess: refresh }),
  };
}

export function useChannels() {
  const api = useApiClient();
  const shown = useShownName("channel");
  return useAuthQuery({
    ...channelsOptions(api),
    select: useCallback((rows: ChannelView[]) => rows.map((row) => shown(row, row.slug)), [shown]),
  });
}

export function useChannelState(channel: string, link?: string) {
  const api = useApiClient();
  const shown = useShownName("channel");
  const query = useAuthQuery({
    ...channelOptions(api, channel),
    select: useCallback(
      (state: ChannelState) => ({ ...state, channel: shown(state.channel, channel) }),
      [shown, channel],
    ),
    enabled: !!channel,
  });
  const history = useSurfaceHistory(
    queryKeys.channelState(channel),
    useAuthAllowed() && !!query.data,
    query.data?.threads ?? [],
    async (page) => {
      const state = await api.channelPage(channel, page);
      const pos = chatPosition(state);
      return pos === undefined ? state.threads : withChatPosition(state.threads, pos);
    },
    link,
  );
  return { ...query, history };
}

export function useThread(channel: string, thread: string | null, link?: string) {
  const api = useApiClient();
  const query = useAuthQuery({
    ...threadOptions(api, channel, thread ?? ""),
    enabled: !!channel && !!thread,
  });
  const history = useSurfaceHistory(
    queryKeys.thread(channel, thread ?? ""),
    useAuthAllowed() && !!query.data,
    query.data?.replies ?? [],
    async (page) => {
      const state = await api.getThread(channel, thread ?? "", page);
      const pos = chatPosition(state);
      return pos === undefined ? state.replies : withChatPosition(state.replies, pos);
    },
    link,
  );
  return { ...query, history };
}

export function useCreateChannel() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"createChannel">) => api.createChannel(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.conversations });
      return qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useUpdateChannel(channel: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    ...directoryWrite("channel", channel),
    mutationFn: (body: RouteBody<"updateChannel">) => api.updateChannel(channel, body),
    onSuccess: (view, body) => {
      if (body.name !== undefined) {
        saveSurfaceName<ChannelState>(qc, queryKeys.channelState(channel), (state) => ({
          ...state,
          channel: { ...state.channel, name: view.name },
        }));
      }
      updateDirectory(qc, queryKeys.channels, view);
      return refreshOffline(qc, queryKeys.channel(channel));
    },
  });
}

export function useDeleteChannel() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channel: string) => api.deleteChannel(channel),
    onSuccess: (_answer, channel) => {
      // At once: `Chat` must not open the deleted Channel again when the refresh fails.
      qc.setQueryData<ChannelView[]>(queryKeys.channels, (list) => list?.filter((c) => c.slug !== channel));
      // Only the list: a refresh of the open Channel returns 404 before the screen can leave it.
      return qc.invalidateQueries({ queryKey: queryKeys.channels, exact: true });
    },
  });
}

export function usePostThread(channel: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    ...POST_MESSAGE,
    mutationFn: (body: RouteBody<"postThread">) => api.postThread(channel, body),
    onSuccess: () => void refreshOffline(qc, queryKeys.channel(channel)),
  });
}

export function usePostReply(channel: string, thread: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    ...POST_MESSAGE,
    mutationFn: (body: RouteBody<"postReply">) => api.postReply(channel, thread, body),
    onSuccess: () => void refreshOffline(qc, queryKeys.channel(channel)),
  });
}

export function useSetThreadLabels(channel: string, thread: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (labels: Record<string, string>) => api.setThreadLabels(channel, thread, labels),
    onSuccess: () => refreshOffline(qc, queryKeys.channel(channel)),
  });
}

export function useContinueThread(channel: string, thread: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rounds: number = 3) => api.continueThread(channel, thread, rounds),
    onSuccess: () => refreshOffline(qc, queryKeys.channel(channel)),
  });
}

export function useSetChannelSubscriptions(channel: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { member: string } & RouteBody<"setChannelSubscriptions">) =>
      api.setChannelSubscriptions(channel, args.member, { subscriptions: args.subscriptions }),
    onSuccess: (view) => {
      updateDirectory(qc, queryKeys.channels, view);
      return refreshOffline(qc, queryKeys.channel(channel));
    },
  });
}

export function useReports() {
  const api = useApiClient();
  return useAuthQuery(reportsOptions(api));
}

/** The link of one Report, as the server has it. While it is on, another Surface can turn it off. */
export function useReport(id: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...reportOptions(api, id),
    refetchOnWindowFocus: true,
    refetchInterval: (query) =>
      query.state.data?.revokedAt === null && !isSignedOut(query.state.error) ? 30_000 : false,
  });
}

export function useRevokeReport() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeReport(id),
    // Offline, fail now. A request that waits would go out later without a click.
    networkMode: "always",
    onSuccess: async (report) => {
      // A read that started before the change must not turn the link on again in the card.
      await qc.cancelQueries({ queryKey: queryKeys.report(report.id) });
      qc.setQueryData(queryKeys.report(report.id), report);
    },
    // Also after an error: the answer can be lost after the server turned the link off.
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.reports }),
  });
}

export function saveSurfaceReactions(
  qc: QueryClient,
  kind: "group" | "channel",
  address: string,
  { messageId, reactions }: SurfaceMessageReactions,
) {
  const change = <T extends { id: string }>(m: T): T => (m.id === messageId ? { ...m, reactions } : m);
  function patch<T extends object>(key: QueryKey, apply: (old: T) => T) {
    qc.setQueriesData<T>({ queryKey: key }, (old) => {
      if (!old) return old;
      const pos = chatPosition(old);
      return pos === undefined ? apply(old) : withChatPosition(apply(old), pos);
    });
    if (qc.isFetching({ queryKey: key })) void qc.invalidateQueries({ queryKey: key });
  }
  if (kind === "group") patchSurfacePages<GroupState["messages"][number]>(qc, queryKeys.groupState(address), change);
  else {
    patchSurfacePages<ChannelState["threads"][number]>(qc, queryKeys.channelState(address), (t) => ({
      ...t,
      opening: change(t.opening),
    }));
    patchSurfacePages<ThreadDetail["replies"][number]>(qc, queryKeys.threads(address), change);
  }
  if (kind === "group")
    patch<GroupState>(queryKeys.groupState(address), (s) => ({ ...s, messages: s.messages.map(change) }));
  else {
    patch<ChannelState>(queryKeys.channelState(address), (s) => ({
      ...s,
      threads: s.threads.map((t) => ({ ...t, opening: change(t.opening) })),
    }));
    patch<ThreadDetail>(queryKeys.threads(address), (d) => ({
      ...d,
      thread: { ...d.thread, opening: change(d.thread.opening) },
      replies: d.replies.map(change),
    }));
  }
}

function saveSurfaceName<T extends object>(qc: QueryClient, key: QueryKey, rename: (state: T) => T) {
  qc.setQueryData<T>(key, (state) => {
    if (!state) return state;
    const pos = chatPosition(state);
    const next = rename(state);
    return pos === undefined ? next : withChatPosition(next, pos);
  });
}

function updateDirectory<T extends { id: string }>(qc: QueryClient, key: QueryKey, view: T) {
  qc.setQueryData<T[]>(key, (list) => list?.map((item) => (item.id === view.id ? view : item)), {
    updatedAt: qc.getQueryState(key)?.dataUpdatedAt ?? 0,
  });
}

function mergeRows<
  T extends { id: string; seq?: number | undefined; hasOlder?: boolean | undefined; hasNewer?: boolean | undefined },
>(qc: QueryClient, key: QueryKey, rows: T[], changes: T[], position: number) {
  const edits = new Map(changes.map((row) => [row.id, row]));
  const patch = (old: T) => {
    const row = edits.get(old.id);
    return row ? { ...row, hasOlder: old.hasOlder, hasNewer: old.hasNewer } : old;
  };
  patchSurfacePages(qc, key, patch, position);
  const next = rows.map(patch);
  const first = rows[0]?.seq;
  for (const row of changes) {
    if (!rows.some((old) => old.id === row.id) && (first === undefined || row.seq === undefined || row.seq >= first))
      next.push(row);
  }
  return next;
}

// Keep display names and avatars for already loaded messages. Only current members can receive work.
function keepAuthors<T extends GroupView | ChannelView>(old: T, next: T): T {
  const current = new Set(next.members.map((m) => m.id));
  const formerMembers = [...(old.formerMembers ?? []), ...old.members].filter((m) => !current.has(m.id));
  return formerMembers.length ? { ...next, formerMembers } : next;
}

// A successful write can finish before its socket event. Only disconnected screens need a read.
const liveSurfaces = new WeakMap<QueryClient, Set<string>>();
function refreshOffline(qc: QueryClient, queryKey: QueryKey) {
  if (!liveSurfaces.get(qc)?.has(hashKey(queryKey))) return qc.invalidateQueries({ queryKey });
}

export function useSurfaceLive(kind: "group" | "channel", key: string | null) {
  const api = useApiClient();
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!key) return;
    let socket: WebSocket | null = null;
    let stopPings: (() => void) | undefined;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const queryKey = kind === "group" ? queryKeys.groupState(key) : queryKeys.channel(key);
    const live = liveSurfaces.get(qc) ?? new Set<string>();
    liveSurfaces.set(qc, live);
    const refresh = () => {
      resetHistory(qc, queryKey);
      void qc.invalidateQueries({ queryKey });
      void qc.invalidateQueries({ predicate: ({ queryKey }) => queryKeys.isApproval(queryKey) });
    };
    const open = async () => {
      try {
        socket = await api.openSurfaceSocket(kind, key);
      } catch {
        if (!closed) retry = setTimeout(() => void open(), 2000);
        return;
      }
      if (closed) {
        socket.close();
        return;
      }
      socket.onopen = () => {
        live.add(hashKey(queryKey));
        setConnected(true);
        // The socket sends only new events: load what came while it was down, or before it opened.
        refreshLive(qc, { predicate: ({ queryKey }) => queryKeys.isApproval(queryKey) });
      };
      socket.onmessage = (message: MessageEvent) => {
        const event = parseDuckbotEvent(typeof message.data === "string" ? message.data : "");
        if (closed) return;
        if (!event) {
          if (isDuckbotFrame(message.data)) refresh();
          return;
        }
        if (event.name === DUCKBOT_EVENTS.hello && socket && !closed) {
          if (event.value.presence) stopPings ??= startChatPings(socket);
          checkChatPosition(qc, queryKey, event.value.position);
          return;
        }
        if (event.name === DUCKBOT_EVENTS.groupUpdated && kind === "group") {
          if (!event.value.change) return refresh();
          const { previous, position, handoffBot, ...state } = event.value.change;
          updatePositioned<GroupState>(qc, queryKey, previous, position, (old) => {
            updateDirectory(qc, queryKeys.groups, state.group);
            if (handoffBot) refreshLive(qc, { queryKey: queryKeys.delegations(handoffBot) });
            return {
              ...state,
              group: keepAuthors(old.group, state.group),
              messages: mergeRows(qc, queryKey, old.messages, state.messages, position),
            };
          });
          return;
        }
        if (event.name === DUCKBOT_EVENTS.channelUpdated && kind === "channel") {
          if (!event.value.change) return refresh();
          const { previous, position, handoffBot, details, ...state } = event.value.change;
          updatePositioned<ChannelState>(qc, queryKeys.channelState(key), previous, position, (old) => {
            updateDirectory(qc, queryKeys.channels, state.channel);
            if (handoffBot) refreshLive(qc, { queryKey: queryKeys.delegations(handoffBot) });
            return {
              ...state,
              channel: keepAuthors(old.channel, state.channel),
              threads: mergeRows(qc, queryKeys.channelState(key), old.threads, state.threads, position),
            };
          });
          for (const q of qc.getQueryCache().findAll({ queryKey: queryKeys.threads(key) })) {
            const d = details.find((row) => row.thread.id === queryKeys.threadId(q.queryKey));
            updatePositioned<ThreadDetail>(qc, q.queryKey, previous, position, (old) =>
              d
                ? { ...d, replies: mergeRows(qc, q.queryKey, old.replies, d.replies, position) }
                : // Round limits only change in a Thread detail. Archive can stop work across all Threads.
                  { ...old, working: state.working.filter((w) => w.threadId === old.thread.id) },
            );
          }
          return;
        }
        if (event.name === DUCKBOT_EVENTS.conversationUpdated) {
          if (event.value.read || event.value.summary) showConversationRead(qc, event.value);
          else void qc.invalidateQueries({ queryKey: queryKeys.conversations });
        } else refresh();
      };
      socket.onclose = (event: CloseEvent | undefined) => {
        stopPings?.();
        stopPings = undefined;
        if (!closed) live.delete(hashKey(queryKey));
        setConnected(false);
        readSessionAgain(qc, event);
        if (!closed) retry = setTimeout(() => void open(), 2000);
      };
    };
    void open();
    return () => {
      live.delete(hashKey(queryKey));
      closed = true;
      if (retry) clearTimeout(retry);
      stopPings?.();
      socket?.close();
    };
  }, [api, qc, kind, key]);
  return { connected };
}

export function useBotShare(bot: string, id: string) {
  const api = useApiClient();
  return useAuthQuery(settings.botShareOptions(api, bot, id));
}

export function useSharedBot(id: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.sharedBotOptions(api, id),
    retry: false,
    gcTime: 0,
  });
}

export function useAddCopy(id: string) {
  const api = useApiClient();
  const invalidate = useInvalidateBots();
  return useMutation({
    networkMode: "always",
    mutationFn: (body: RouteBody<"addCopy">) => api.addCopy(id, body),
    onSuccess: invalidate,
  });
}

export function useCopyUpdate(bot: string, id: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const preview = useAuthQuery(settings.copyUpdateOptions(api, bot, id));
  const accept = useMutation({
    networkMode: "always",
    mutationFn: ({ version, edited }: { version: string; edited: boolean; changes?: string | undefined }) =>
      api.copyUpdate(bot, { action: "accept", version, edited }),
    onSuccess: async (_, review) => {
      // Desktop keeps the catalog in memory across navigation. Never offer Add from the old card.
      if (review.changes) qc.removeQueries({ queryKey: queryKeys.readyBots, type: "inactive" });
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.botSettings(bot) }),
        qc.invalidateQueries({ queryKey: queryKeys.allRoutines }),
        qc.invalidateQueries({ queryKey: queryKeys.copyUpdate(id) }),
      ]);
    },
    onError: () => void preview.refetch(),
  });
  return { preview, accept };
}

export function useAdminAnalytics(period: 7 | 30 | 90) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.adminAnalyticsOptions(api, period),
    retry: false,
    networkMode: "always",
  });
}

export function useSkillCatalog() {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.skillCatalogOptions(api),
    retry: false,
  });
}

export function useAdminBots() {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.adminBotsOptions(api),
    retry: false,
    networkMode: "always",
  });
}

export function useChangeReadyBot() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"changeReadyBot">) => api.call("changeReadyBot", { body }),
    networkMode: "always",
    onSuccess: async (_, input) => {
      await qc.invalidateQueries({ queryKey: queryKeys.adminBots });
      if (input.action === "publish" || input.action === "off") {
        await qc.invalidateQueries({ queryKey: queryKeys.readyBots });
      }
    },
  });
}

export function useAdminSkills() {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.adminSkillsOptions(api),
    retry: false,
    networkMode: "always",
  });
}

export function useSkillComparison(compare: string | undefined, target?: string) {
  const api = useApiClient();
  return useAuthQuery({
    ...settings.skillComparisonOptions(api, compare, target),
    enabled: !!compare,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function useInstallSource() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (counted: boolean) => api.call("setInstallSource", { body: { counted } }),
    networkMode: "always",
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.adminSkills }),
        qc.invalidateQueries({ queryKey: queryKeys.skillCatalog }),
      ]);
    },
  });
}

export function useChangeCatalog() {
  const api = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RouteBody<"changeCatalog">) => api.call("changeCatalog", { body }),
    networkMode: "always",
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.adminSkills }),
        qc.invalidateQueries({ queryKey: queryKeys.skillCatalog }),
        qc.invalidateQueries({ queryKey: queryKeys.skills }),
        qc.invalidateQueries({ queryKey: queryKeys.skillChecks }),
      ]);
    },
  });
}

export function useReadyBots() {
  const api = useApiClient();
  return useAuthQuery({ ...settings.readyBotsOptions(api), retry: false });
}

export function useAddReadyBot() {
  const api = useApiClient();
  const invalidate = useInvalidateBots();
  return useMutation({
    networkMode: "always",
    mutationFn: (body: RouteBody<"addReadyBot">) => api.addReadyBot(body),
    onSuccess: invalidate,
  });
}
