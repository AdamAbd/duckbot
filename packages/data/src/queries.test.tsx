// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, focusManager, onlineManager, useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createApiClient, ApiError, type ApiClient } from "./client";
import { createQueryClient, botsOptions, meOptions } from "./index";
import { queryKeys } from "./query-keys";
import { createLiveStore } from "./live";
import { PlatformProvider, createBrowserPlatform } from "./platform";
import {
  ApiClientProvider,
  QueryScreen,
  clearSessionCache,
  showBotSettings,
  showRingCount,
  applyChatChange,
  useUsage,
  shouldRetryQuery,
  useApprovals,
  useAgents,
  useApps,
  useDevices,
  useSkills,
  useInstallSkill,
  useRemoveSkill,
  useSignInAccounts,
  useSkillCatalog,
  useComputers,
  useNotificationSettings,
  useSecrets,
  useSaveSecret,
  useDeleteSecret,
  useAdminBots,
  useAdminSkills,
  useBots,
  useBotSettings,
  useConversations,
  useDesk,
  useLiveInvalidation,
  useMarkConversationRead,
  useMcpServers,
  readSessionAgain,
  useAccountPicture,
  useMe,
  useSetAccountPicture,
  useModelFavorites,
  useModelSlots,
  useMoveTask,
  useCreateTask,
  useUpdateTask,
  useGroups,
  useChannels,
  useUpdateGroup,
  useUpdateChannel,
  useUpdateBot,
  useOnboarding,
  useOpenHandoffs,
  useSetModelFavorite,
  useSignIn,
  useSignOut,
  useSessionEnded,
  useSuggestions,
  useRefreshApps,
  useGroupState,
  useDeskItem,
  useRoutine,
  useRuns,
  useThread,
  useRoutines,
  useChannelState,
  useSurfaceLive,
  useTask,
  useTasks,
  useUpdateBotSettings,
  useUpdateMe,
  useUpdatePolicy,
  useVendors,
  useWindowFocus,
} from "./queries";
import { DUCKBOT_EVENTS } from "./ws";

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function makeClient(overrides: Partial<Record<keyof ApiClient, (...args: never[]) => unknown>>): ApiClient {
  return new Proxy({} as ApiClient, {
    get(_target, prop: string) {
      const fn = (overrides as Record<string, unknown>)[prop];
      if (fn) return fn;
      return vi.fn(() => Promise.reject(new Error(`unexpected call: ${prop}`)));
    },
  });
}

function Wrapper({
  client,
  queryClient,
  children,
}: {
  client: ApiClient;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>{children}</PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
}

describe("shouldRetryQuery", () => {
  it("never retries 401, 403, or 404 ApiErrors", () => {
    expect(shouldRetryQuery(0, new ApiError(401, "unauthorized", "Sign in"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(403, "forbidden", "Forbidden"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(404, "not_found", "Not found"))).toBe(false);
  });

  it("retries transient 500 or network errors up to 3 times", () => {
    const serverError = new ApiError(500, "internal", "Oops");
    expect(shouldRetryQuery(0, serverError)).toBe(true);
    expect(shouldRetryQuery(2, serverError)).toBe(true);
    expect(shouldRetryQuery(3, serverError)).toBe(false);
    expect(shouldRetryQuery(0, new Error("network"))).toBe(true);
  });
});

describe("401 query gating", () => {
  it("gates authenticated queries once useMe returns 401", async () => {
    const me = vi.fn().mockRejectedValue(new ApiError(401, "unauthorized", "Sign in to continue"));
    const getOnboarding = vi.fn().mockResolvedValue({});
    const getModelSlots = vi.fn().mockResolvedValue({});
    const listVendors = vi.fn().mockResolvedValue([]);
    const listMcpServers = vi.fn().mockResolvedValue([]);
    const listDelegations = vi.fn().mockResolvedValue([]);
    const client = makeClient({ me, getOnboarding, getModelSlots, listVendors, listMcpServers, listDelegations });
    const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    function Gate() {
      const m = useMe();
      return (
        <div>
          <span>{m.isError ? "guest" : "loading"}</span>
          {m.isError ? <AuthenticatedPanel /> : null}
        </div>
      );
    }

    function AuthenticatedPanel() {
      useOnboarding();
      useModelSlots();
      useVendors();
      useMcpServers();
      useOpenHandoffs(["chief-of-staff"], "");
      return <span>panel</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Gate />
      </Wrapper>,
    );

    expect(await screen.findByText("guest")).toBeTruthy();
    expect(await screen.findByText("panel")).toBeTruthy();
    expect(me).toHaveBeenCalledTimes(1);
    expect(getOnboarding).not.toHaveBeenCalled();
    expect(getModelSlots).not.toHaveBeenCalled();
    expect(listVendors).not.toHaveBeenCalled();
    expect(listMcpServers).not.toHaveBeenCalled();
    expect(listDelegations).not.toHaveBeenCalled();
  });

  it("does not retry authenticated queries that receive 401 directly", async () => {
    const listVendors = vi.fn().mockRejectedValue(new ApiError(401, "unauthorized", "Expired"));
    const client = makeClient({ listVendors });
    const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    function Panel() {
      const vendors = useVendors();
      return <span>{vendors.isError ? "failed" : "loading"}</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Panel />
      </Wrapper>,
    );

    expect(await screen.findByText("failed")).toBeTruthy();
    expect(listVendors).toHaveBeenCalledTimes(1);
  });

  it("loads authenticated queries normally when useMe succeeds", async () => {
    const me = vi.fn().mockResolvedValue({ user: { id: "u_1" }, bots: [] });
    const listVendors = vi.fn().mockResolvedValue([{ vendor: "openai" }]);
    const client = makeClient({ me, listVendors });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function Panel() {
      useMe();
      const vendors = useVendors();
      return <span>{vendors.data ? `vendors:${vendors.data.length}` : "loading"}</span>;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Panel />
      </Wrapper>,
    );

    await waitFor(() => expect(screen.getByText("vendors:1")).toBeTruthy());
    expect(me).toHaveBeenCalledTimes(1);
    expect(listVendors).toHaveBeenCalledTimes(1);
  });

  it("prevents 401 bursts from mounted authenticated queries after useSignOut and re-enables on sign-in", async () => {
    let signedIn = true;
    const me = vi.fn().mockImplementation(() => {
      if (!signedIn) return Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
      return Promise.resolve({ user: { id: "u_1" }, bots: [] });
    });
    const listBots = vi.fn().mockImplementation(() => {
      if (!signedIn) return Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
      return Promise.resolve([{ id: "b_1", slug: "chief-of-staff" }]);
    });
    const listVendors = vi.fn().mockImplementation(() => {
      if (!signedIn) return Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
      return Promise.resolve([{ vendor: "openai" }]);
    });
    const signOut = vi.fn().mockImplementation(async () => {
      signedIn = false;
    });
    const signInEmail = vi.fn().mockImplementation(async () => {
      signedIn = true;
      return { user: { id: "u_1" } };
    });
    const client = makeClient({ me, listBots, listVendors, signOut, signInEmail });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function App() {
      const m = useMe();
      const bots = useBots();
      const vendors = useVendors();
      const out = useSignOut();
      const inMut = useSignIn();
      return (
        <div>
          <span>{m.data ? "signed-in" : m.isError ? "signed-out" : "loading"}</span>
          <span>{`bots:${bots.data?.length ?? 0}`}</span>
          <span>{`vendors:${vendors.data?.length ?? 0}`}</span>
          <button type="button" onClick={() => out.mutate()}>
            Sign out
          </button>
          <button type="button" onClick={() => inMut.mutate({ email: "a@b.com", password: "secret" })}>
            Sign in
          </button>
        </div>
      );
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <App />
      </Wrapper>,
    );

    await waitFor(() => expect(screen.getByText("signed-in")).toBeTruthy());
    await waitFor(() => expect(screen.getByText("bots:1")).toBeTruthy());
    await waitFor(() => expect(screen.getByText("vendors:1")).toBeTruthy());
    expect(listBots).toHaveBeenCalledTimes(1);
    expect(listVendors).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.getByText("signed-out")).toBeTruthy());
    // Mounted background queries must NOT refetch with 401 after sign-out.
    expect(listBots).toHaveBeenCalledTimes(1);
    expect(listVendors).toHaveBeenCalledTimes(1);

    // Signing back in re-enables authenticated queries cleanly.
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByText("signed-in")).toBeTruthy());
    await waitFor(() => expect(listBots).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listVendors).toHaveBeenCalledTimes(2));
  });
});

it("a late `me` answer does not bring the User back after sign-out", async () => {
  const user = { user: { id: "u_1" }, bots: [] };
  let answer!: (value: unknown) => void;
  const me = vi
    .fn()
    .mockResolvedValueOnce(user)
    .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function App() {
    const out = useSignOut();
    return (
      <button type="button" onClick={() => out.mutate()}>
        {useMe().data ? "signed-in" : "signed-out"}
      </button>
    );
  }
  render(
    <Wrapper client={makeClient({ me, signOut: vi.fn().mockResolvedValue(undefined) })} queryClient={qc}>
      <App />
    </Wrapper>,
  );
  await screen.findByText("signed-in");
  act(() => void qc.invalidateQueries({ queryKey: queryKeys.me }));
  await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText("signed-out");
  await act(async () => {
    answer(user);
    // React Query tells the page about the answer in a later task.
    await new Promise((done) => setTimeout(done, 20));
  });
  expect(screen.getByText("signed-out")).toBeTruthy();
});

it("keeps the ids that Retry or Edit removed, and accepts an old server that does not send them", () => {
  const store = createLiveStore();
  const update = { threadId: "main", messageId: "u1" };
  expect(store.dispatch(DUCKBOT_EVENTS.threadUpdated, update)).not.toBeNull();
  expect(store.getState().removedIds).toBeUndefined();
  store.dispatch(DUCKBOT_EVENTS.threadUpdated, { ...update, removed: { messageIds: ["a1"], runIds: ["r1"] } });
  store.dispatch(DUCKBOT_EVENTS.threadUpdated, { ...update, removed: { messageIds: ["a2"], runIds: ["r2"] } });
  expect(store.getState().removedIds).toEqual(["a1", "r1", "a2", "r2"]);
});

describe("useLiveInvalidation", () => {
  it("loads messages after a thread update, and turns and Bots after the end of a turn", async () => {
    const store = createLiveStore();
    const client = makeClient({});
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    function Watcher() {
      useLiveInvalidation("chief-of-staff", store, "main");
      return null;
    }

    render(
      <Wrapper client={client} queryClient={qc}>
        <Watcher />
      </Wrapper>,
    );

    act(() => {
      store.dispatch(DUCKBOT_EVENTS.threadUpdated, { threadId: "main", messageId: "m_1" });
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.messages("chief-of-staff", "main") });
    });

    invalidateSpy.mockClear();

    act(() => {
      store.dispatch(DUCKBOT_EVENTS.turnStatus, {
        runId: "r_1",
        threadId: "main",
        origin: "user",
        status: "done",
        step: null,
        failedSteps: 0,
        startedAt: "2026-12-11T09:00:00.000Z",
        endedAt: "2026-12-11T09:00:02.000Z",
      });
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.turns("chief-of-staff", "main") });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.bots, exact: true });
    });
  });

  it("loads Approvals again after an event during the first load", async () => {
    const store = createLiveStore();
    let answerFirst: (rows: unknown[]) => void = () => {};
    const listApprovals = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValue([{ id: "apr_1" }]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function Count() {
      useLiveInvalidation("chief-of-staff", store, "main");
      return <p>{useApprovals("chief-of-staff").data?.length ?? "loading"}</p>;
    }

    render(
      <Wrapper client={makeClient({ listApprovals })} queryClient={qc}>
        <Count />
      </Wrapper>,
    );
    await waitFor(() => expect(listApprovals).toHaveBeenCalledTimes(1));
    act(() => {
      store.dispatch(DUCKBOT_EVENTS.approvalUpdated, { approvalId: "apr_1", status: "pending" });
    });
    // The server read the list before it saved the Approval.
    await act(async () => answerFirst([]));
    await waitFor(() => expect(screen.getByText("1")).toBeTruthy());
    expect(listApprovals).toHaveBeenCalledTimes(2);
  });
});

it("an answered Approval loads the Activity Log again", async () => {
  const store = createLiveStore();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = queryKeys.activity("chief-of-staff", "2026-12-28");
  qc.setQueryData(key, {});
  function Watcher() {
    useLiveInvalidation("chief-of-staff", store, "main");
    return null;
  }
  render(
    <Wrapper client={makeClient({})} queryClient={qc}>
      <Watcher />
    </Wrapper>,
  );
  expect(qc.getQueryState(key)!.isInvalidated).toBe(false);
  act(() => store.dispatch(DUCKBOT_EVENTS.approvalUpdated, { approvalId: "apr_1", status: "approved" }));
  await waitFor(() => expect(qc.getQueryState(key)!.isInvalidated).toBe(true));
});

describe("conversation events (#246)", () => {
  const row = (id: string, unread: number, readAt: string | null = null) => ({
    kind: "bot" as const,
    id,
    lastMessage: null,
    readAt,
    unread,
    needsApproval: false,
  });
  const READ_AT = "2026-12-11T09:00:00.000Z";
  const readEvent = (unread = 0, readAt = READ_AT) => ({ kind: "bot", id: "b1", read: { readAt, unread } });

  function open(listConversations: () => Promise<unknown>, more: Parameters<typeof makeClient>[0] = {}) {
    const store = createLiveStore();
    const list = vi.fn(listConversations);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function List({ seenAt }: { seenAt?: string }) {
      useLiveInvalidation("chief-of-staff", store, "main");
      useMarkConversationRead("bot", "b1", seenAt);
      return (
        <p>
          {useConversations()
            .data?.map((c) => `${c.id}:${c.unread}`)
            .join() ?? "loading"}
        </p>
      );
    }
    const page = (seenAt?: string) => (
      <Wrapper client={makeClient({ listConversations: list, ...more })} queryClient={qc}>
        <List {...(seenAt ? { seenAt } : {})} />
      </Wrapper>
    );
    const view = render(page());
    const event = (value: object) => act(async () => void store.dispatch(DUCKBOT_EVENTS.conversationUpdated, value));
    return { list, event, see: (at: string) => view.rerender(page(at)) };
  }

  it("shows a new read position without a request, and never an older one", async () => {
    const { list, event } = open(async () => [row("b1", 2), row("b2", 1)]);
    await screen.findByText("b1:2,b2:1");
    await event(readEvent());
    expect(screen.getByText("b1:0,b2:1")).toBeTruthy();
    await event(readEvent(5, "2026-12-11T08:00:00.000Z"));
    expect(screen.getByText("b1:0,b2:1")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("loads the list again when an older request is still loading", async () => {
    const answers: Array<(rows: unknown) => void> = [];
    const { list, event } = open(() => new Promise((resolve) => answers.push(resolve)));
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]!([row("b1", 2)]));
    await screen.findByText("b1:2");
    await event({ kind: "bot", id: "b1" });
    await event(readEvent());
    expect(list).toHaveBeenCalledTimes(3);
    // The answers come in the wrong order.
    await act(async () => answers[2]!([row("b1", 0, READ_AT)]));
    await screen.findByText("b1:0");
    await act(async () => answers[1]!([row("b1", 2)]));
    await act(() => new Promise((done) => setTimeout(done, 30)));
    expect(screen.getByText("b1:0")).toBeTruthy();
  });

  it("a late answer to the read mark does not hide a newer message", async () => {
    let endMark: (row: unknown) => void = () => {};
    let rows = [row("b1", 1)];
    const { event, see } = open(async () => rows, {
      readConversation: () => new Promise((resolve) => (endMark = resolve)),
    });
    await screen.findByText("b1:1");
    see(READ_AT);
    rows = [{ ...row("b1", 3, READ_AT), lastMessage: { text: "New", at: "2026-12-11T09:05:00.000Z" } as never }];
    await event({ kind: "bot", id: "b1" });
    await screen.findByText("b1:3");
    await act(async () => endMark(row("b1", 0, READ_AT)));
    await act(() => new Promise((done) => setTimeout(done, 30)));
    expect(screen.getByText("b1:3")).toBeTruthy();
  });

  it("keeps a change of another conversation that loads when the read mark ends", async () => {
    const answers: Array<(rows: unknown) => void> = [];
    let endMark: (row: unknown) => void = () => {};
    const { list, event, see } = open(() => new Promise((resolve) => answers.push(resolve)), {
      readConversation: () => new Promise((resolve) => (endMark = resolve)),
    });
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]!([row("b1", 1), row("b2", 0)]));
    await screen.findByText("b1:1,b2:0");
    see(READ_AT);
    await event({ kind: "bot", id: "b2" });
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => endMark(row("b1", 0, READ_AT)));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    await act(async () => answers[2]!([row("b1", 0, READ_AT), row("b2", 1)]));
    await screen.findByText("b1:0,b2:1");
  });
});

describe("useLiveState after a reconnect", () => {
  it("drops a Turn that ended while the socket was down, and keeps the others", () => {
    const store = createLiveStore();
    const turn = (runId: string, status: string) => ({
      runId,
      threadId: "main",
      origin: "user",
      status,
      step: null,
      failedSteps: 0,
      startedAt: "2026-12-11T09:00:00.000Z",
      endedAt: null,
    });
    for (const [runId, status] of [
      ["r_ended", "working"],
      ["r_done", "done"],
      ["r_works", "working"],
    ] as const)
      store.dispatch(DUCKBOT_EVENTS.turnStatus, turn(runId, status));
    store.dispatch(DUCKBOT_EVENTS.hello, { activeTurns: [{ ...turn("r_works", "working"), steps: [] }] });
    expect(Object.keys(store.getState().turns).sort()).toEqual(["r_done", "r_works"]);
  });

  it("takes the pictures of an ended Turn from its event, and from the server after a reconnect (#220)", () => {
    const store = createLiveStore();
    const picture = { id: "pic_1", state: "making", width: 3, height: 2, vendor: "openai", edit: false };
    const pictures = [{ ...picture, message: null, attempt: 2 }];
    const turn = {
      runId: "r1",
      threadId: "main",
      origin: "user",
      status: "done",
      startedAt: "2026-12-29T09:00:00.000Z",
    };
    store.dispatch(DUCKBOT_EVENTS.turnStatus, { ...turn, pictures });
    expect(store.getState().turns.r1!.pictures).toEqual(pictures);
    // This picture can be there now.
    store.dispatch(DUCKBOT_EVENTS.hello, { activeTurns: [] });
    expect(store.getState().turns.r1!.pictures).toBeUndefined();
  });
});

it("reuses fresh suggestions and shows a connected App when refresh finishes", async () => {
  let connected = false;
  const suggestions = vi.fn(async () => [{ kind: "app", id: "mail", label: "Mail", available: connected }]);
  const client = makeClient({
    suggestions,
    refreshApps: async () => {
      connected = true;
      return { catalog: [], connections: [{ toolkit: "mail" }] };
    },
  });
  const qc = new QueryClient();
  function Page() {
    const items = useSuggestions("chief", "@");
    const refresh = useRefreshApps();
    return (
      <button onClick={() => refresh.mutate()}>
        {items.data?.[0]?.available ? "Connected" : items.data ? "Connect" : "Loading"}
      </button>
    );
  }
  const open = () =>
    render(
      <Wrapper client={client} queryClient={qc}>
        <Page />
      </Wrapper>,
    );
  const first = open();
  await screen.findByText("Connect");
  first.unmount();
  open();
  expect(suggestions).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Connect"));
  await screen.findByText("Connected");
  expect(suggestions).toHaveBeenCalledTimes(2);
});

describe("useSurfaceLive", () => {
  class FakeSocket {
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    close() {}
  }

  it.each([
    ["group", false],
    ["channel", false],
    ["group", true],
    ["channel", true],
  ] as const)("only reloads %s after a missed change (pending %s)", async (kind, pending) => {
    const socket = new FakeSocket();
    let position = 1;
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const fetch = vi.fn(async () => {
      const row = {
        id: "g1",
        name: "Version " + position,
        members: [],
        archived: false,
        createdAt: "2026-12-11T09:00:00.000Z",
      };
      const data =
        kind === "group"
          ? {
              group: { ...row, leadBotId: null, responderMode: "lead", roundLimit: 6 },
              messages: [],
              round: { count: 0, limit: 6 },
              roundLimitReached: false,
              working: [],
            }
          : { channel: { ...row, slug: "launch", description: "" }, threads: [], working: [] };
      const answer = Response.json(data, { headers: { "x-duckbot-position": String(position) } });
      if (pending) await gate;
      return answer;
    });
    const api = createApiClient({ baseUrl: "https://test", auth: { kind: "cookie" }, fetch });
    const client = makeClient({
      openSurfaceSocket: async () => socket,
      groupState: api.groupState,
      channelState: api.channelState,
    });
    function Page() {
      useSurfaceLive(kind, "g1");
      const group = useGroupState(kind === "group" ? "g1" : "");
      const channel = useChannelState(kind === "channel" ? "g1" : "");
      return <p>{group.data?.group.name ?? channel.data?.channel.name}</p>;
    }
    render(
      <Wrapper client={client} queryClient={new QueryClient()}>
        <Page />
      </Wrapper>,
    );
    await waitFor(() => expect(socket.onmessage).toBeTruthy());
    if (!pending) await screen.findByText("Version 1");
    const hello = () =>
      act(async () => {
        socket.onopen!();
        socket.onmessage!(
          new MessageEvent("message", {
            data: JSON.stringify({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [], position } }),
          }),
        );
      });
    if (!pending) await hello();
    expect(fetch).toHaveBeenCalledTimes(1);
    position++;
    await hello();
    finish();
    await screen.findByText("Version 2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["group", "channel"] as const)(
    "applies ordered %s changes on two devices and reloads only for a gap",
    async (kind) => {
      const createdAt = "2026-12-11T09:00:00.000Z";
      const row = { id: "g1", name: "Launch", members: [], archived: false, createdAt };
      const group = {
        group: { ...row, leadBotId: null, responderMode: "lead", roundLimit: 6 },
        messages: [],
        round: { count: 0, limit: 6 },
        roundLimitReached: false,
        working: [],
      };
      const opening = {
        id: "p1",
        channelId: "g1",
        threadId: "t1",
        author: { kind: "user" },
        markdown: "Start",
        createdAt,
      };
      const thread = {
        id: "t1",
        labels: {},
        opening,
        replies: { replierIds: [], replyCount: 0, lastReplyAt: null },
        createdAt,
      };
      const channel = { channel: { ...row, slug: "launch", description: "" }, threads: [thread], working: [] };
      const detail = { thread, replies: [], working: [], roundLimitReached: false };
      const recent = { kind, id: "g1", lastMessage: null, unread: 0, readAt: null, needsApproval: false };
      const summaryEvent = { ...recent, lastMessage: { text: "b", at: createdAt }, unread: 2 };
      let position = 1;
      function Page() {
        useSurfaceLive(kind, "g1");
        const g = useGroupState(kind === "group" ? "g1" : "").data;
        const c = useChannelState(kind === "channel" ? "g1" : "").data;
        const t = useThread(kind === "channel" ? "g1" : "", kind === "channel" ? "t1" : null).data;
        useMarkConversationRead(kind, "g1", g?.messages.at(-1)?.createdAt ?? t?.replies.at(-1)?.createdAt);
        return (
          <p>
            {g
              ? g.group.members.length + " " + g.messages.map((m) => m.text).join(",")
              : c && t
                ? c.threads[0]?.replies.replyCount + " " + t.replies.map((r) => r.markdown).join(",")
                : null}
          </p>
        );
      }
      const path = (url: RequestInfo | URL | undefined) =>
        typeof url === "string" ? url : url instanceof URL ? url.href : (url?.url ?? "");
      const devices = [1, 2].map(() => {
        const socket = new FakeSocket();
        const fetch = vi.fn(async (url: RequestInfo | URL) =>
          path(url).endsWith("/conversations")
            ? Response.json([recent])
            : path(url).endsWith("/read")
              ? Response.json({ ...summaryEvent, readAt: createdAt, unread: 0 })
              : Response.json(kind === "group" ? group : path(url).includes("threads") ? detail : channel, {
                  headers: { "x-duckbot-position": String(position) },
                }),
        );
        const api = createApiClient({ baseUrl: "https://test", auth: { kind: "cookie" }, fetch });
        const client = makeClient({ ...api, openSurfaceSocket: async () => socket });
        render(
          <Wrapper client={client} queryClient={new QueryClient()}>
            <Page />
          </Wrapper>,
        );
        return { socket, fetch };
      });
      await waitFor(() => expect(screen.getAllByText("0")).toHaveLength(2));
      const initial = kind === "group" ? 2 : 3;
      for (const botId of ["a", "b"]) {
        position++;
        const author = { kind: "bot", botId };
        const member = { id: botId, slug: "chief", name: "Chief", character: "chief-of-staff" };
        const summary = {
          ...thread,
          replies: { replyCount: position - 1, replierIds: [botId], lastReplyAt: createdAt },
        };
        const change = {
          previous: position - 1,
          position,
          ...(kind === "group"
            ? {
                ...group,
                group: { ...group.group, members: [member] },
                messages: [{ id: botId, groupId: "g1", text: botId, author, kind: "normal", createdAt }],
              }
            : {
                ...channel,
                threads: [summary],
                details: [
                  { ...detail, thread: summary, replies: [{ ...opening, id: botId, author, markdown: botId }] },
                ],
              }),
        };
        const data = JSON.stringify({
          type: "CUSTOM",
          name: "duckbot." + kind + "-updated",
          value: { groupId: "g1", channelId: "g1", threadId: "t1", change },
        });
        for (const { socket } of devices)
          act(() => {
            socket.onmessage!(new MessageEvent("message", { data }));
            socket.onmessage!(new MessageEvent("message", { data }));
          });
      }
      await waitFor(() => expect(screen.getAllByText(kind === "group" ? "1 a,b" : "2 a,b")).toHaveLength(2));
      for (const { fetch } of devices) expect(fetch).toHaveBeenCalledTimes(initial);
      for (const { socket, fetch } of devices) {
        const data = JSON.stringify({
          type: "CUSTOM",
          name: "duckbot.conversation-updated",
          value: { kind, id: "g1", summary: summaryEvent },
        });
        act(() => socket.onmessage!(new MessageEvent("message", { data })));
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(initial + 1));
        expect(path(fetch.mock.calls.at(-1)?.[0])).toContain("/read");
      }
      position += 2;
      for (const { socket } of devices)
        act(() =>
          socket.onmessage!(
            new MessageEvent("message", {
              data: JSON.stringify({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [], position } }),
            }),
          ),
        );
      await waitFor(() => expect(screen.getAllByText("0")).toHaveLength(2));
      for (const { fetch } of devices) expect(fetch).toHaveBeenCalledTimes(initial * 2);
    },
  );

  it.each(["group", "channel", "thread"] as const)(
    "requests each %s page once and keeps the newest row",
    async (kind) => {
      const createdAt = "2026-12-11T09:00:00.000Z";
      const base = { id: "g1", name: "Launch", members: [], archived: false, createdAt };
      const group = { ...base, leadBotId: null, responderMode: "lead", roundLimit: 6 };
      const channel = { ...base, slug: "launch", description: "" };
      const requests: string[] = [];
      const api = createApiClient({
        baseUrl: "https://test",
        auth: { kind: "cookie" },
        fetch: async (input) => {
          const url = new URL(input instanceof Request ? input.url : input);
          const page = url.searchParams.get("page");
          requests.push(page ?? "settings");
          if (!page) return Response.json(kind === "group" ? group : channel);
          const seq = page === "latest" ? 51 : 50;
          const row = { id: "m" + seq, seq, hasOlder: seq === 51, createdAt, author: { kind: "user" } };
          const post = { ...row, channelId: "g1", threadId: "t1", markdown: "Post" };
          const thread = {
            ...row,
            opening: post,
            labels: {},
            replies: { replyCount: 80, lastReplyAt: createdAt, replierIds: ["user"] },
          };
          return Response.json(
            kind === "group"
              ? {
                  messages: [{ ...row, groupId: "g1", kind: "normal", text: "Note" }],
                  round: { count: 0, limit: 6 },
                  roundLimitReached: false,
                  working: [],
                }
              : kind === "channel"
                ? { threads: [thread], working: [] }
                : { thread, replies: [post], working: [], roundLimitReached: false },
            { headers: { "x-duckbot-position": "1" } },
          );
        },
      });
      const socket = new FakeSocket();
      function Page() {
        useSurfaceLive(kind === "group" ? "group" : "channel", kind === "group" ? "g1" : "launch");
        const g = useGroupState(kind === "group" ? "g1" : "");
        const c = useChannelState(kind === "channel" ? "launch" : "");
        const t = useThread(kind === "thread" ? "launch" : "", kind === "thread" ? "t1" : null);
        const { history } = kind === "group" ? g : kind === "channel" ? c : t;
        return (
          <button
            onClick={() => {
              history.older();
              history.older();
            }}
          >
            {history.messages.map((m) => m.id).join()}
          </button>
        );
      }
      render(
        <Wrapper
          client={makeClient({ ...api, openSurfaceSocket: async () => socket })}
          queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <Page />
        </Wrapper>,
      );
      fireEvent.click(await screen.findByText("m51"));
      const anchor = await screen.findByText("m50,m51");
      anchor.scrollTop = 73;
      act(() => {
        for (const data of ["duckbot.pong", "hello", '{"type":"CUSTOM","name":"other.event"}'])
          socket.onmessage!(new MessageEvent("message", { data }));
      });
      expect(screen.getByText("m50,m51")).toBe(anchor);
      expect(anchor.scrollTop).toBe(73);
      expect(requests.filter((r) => r !== "settings")).toEqual(["latest", "before:51"]);
      expect(requests.filter((r) => r === "settings")).toHaveLength(kind === "thread" ? 0 : 1);
      act(() =>
        socket.onmessage!(
          new MessageEvent("message", { data: '{"type":"CUSTOM","name":"duckbot.future","value":{}}' }),
        ),
      );
      await waitFor(() => expect(requests.filter((r) => r === "latest")).toHaveLength(2));
    },
  );
  it.each(["group", "channel"] as const)("keeps former %s authors and loads only a reported Handoff", async (kind) => {
    const socket = new FakeSocket();
    const createdAt = "2026-12-11T09:00:00.000Z";
    const member = { id: "b", slug: "chief", name: "Chief", character: "chief-of-staff", subscriptions: [] };
    const base = {
      id: "g",
      slug: "group",
      name: "Group",
      members: [member],
      description: "",
      archived: false,
      createdAt,
    };
    const group = {
      group: { ...base, leadBotId: null, responderMode: "lead", roundLimit: 6 },
      messages: [],
      round: { count: 0, limit: 6 },
      roundLimitReached: false,
      working: [],
    };
    const channel = { channel: base, threads: [], working: [], details: [] };
    const state = kind === "group" ? group : channel;
    const delegations = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ id: "d", status: "working", task: "Check prices" }]);
    const client = makeClient({
      ...createApiClient({
        baseUrl: "https://test",
        auth: { kind: "cookie" },
        fetch: async () => Response.json(state, { headers: { "x-duckbot-position": "1" } }),
      }),
      openSurfaceSocket: async () => socket,
      listDelegations: delegations,
    });
    function Page() {
      useSurfaceLive(kind, "g");
      const g = useGroupState(kind === "group" ? "g" : "").data;
      const c = useChannelState(kind === "channel" ? "g" : "").data;
      const view = g?.group ?? c?.channel;
      const open = useOpenHandoffs(["chief"], (g ?? c)?.working.map((w) => w.runId).join() ?? "");
      return (
        <p>
          {view?.members.length} {view?.members[0]?.name ?? view?.formerMembers?.[0]?.name} {open[0]?.task}
        </p>
      );
    }
    render(
      <Wrapper client={client} queryClient={new QueryClient()}>
        <Page />
      </Wrapper>,
    );
    await screen.findByText("1 Chief");
    const change = (previous: number, fields: object) =>
      act(() =>
        socket.onmessage!(
          new MessageEvent("message", {
            data: JSON.stringify({
              type: "CUSTOM",
              name: "duckbot." + kind + "-updated",
              value: {
                groupId: "g",
                channelId: "g",
                threadId: null,
                change: { ...state, previous, position: previous + 1, ...fields },
              },
            }),
          }),
        ),
      );
    change(1, {
      working: [{ botId: "b", threadId: "t", runId: "r", status: "working", step: null, startedAt: createdAt }],
    });
    change(2, {});
    expect(delegations).toHaveBeenCalledTimes(1);
    change(3, {
      working: [{ botId: "b", threadId: "t", runId: "r2", status: "working", step: null, startedAt: createdAt }],
    });
    change(4, { handoffBot: "chief" });
    await screen.findByText("1 Chief Check prices");
    expect(delegations).toHaveBeenCalledTimes(2);
    change(5, { [kind]: { ...group.group, members: [] } });
    await screen.findByText("0 Chief Check prices");
  });

  it("clears Thread work on a Channel archive without a Thread change", async () => {
    const socket = new FakeSocket();
    const createdAt = "2026-12-11T09:00:00.000Z";
    const channel = { id: "g", slug: "group", name: "Group", members: [], description: "", archived: true, createdAt };
    const thread = {
      id: "t",
      createdAt,
      labels: {},
      opening: { id: "p", channelId: "g", threadId: "t", createdAt, author: { kind: "user" }, markdown: "Hello" },
      replies: { replyCount: 0, lastReplyAt: null, replierIds: [] },
    };
    const detail = {
      thread,
      replies: [],
      working: [{ botId: "b", runId: "r", status: "working", step: null, startedAt: createdAt }],
      roundLimitReached: true,
    };
    const api = createApiClient({
      baseUrl: "https://test",
      auth: { kind: "cookie" },
      fetch: async () => Response.json(detail, { headers: { "x-duckbot-position": "1" } }),
    });
    function Page() {
      useSurfaceLive("channel", "g");
      const d = useThread("g", "t").data;
      return (
        <p>
          {d?.working.length} {String(d?.roundLimitReached)}
        </p>
      );
    }
    render(
      <Wrapper client={makeClient({ ...api, openSurfaceSocket: async () => socket })} queryClient={new QueryClient()}>
        <Page />
      </Wrapper>,
    );
    await screen.findByText("1 true");
    act(() =>
      socket.onmessage!(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "CUSTOM",
            name: "duckbot.channel-updated",
            value: {
              channelId: "g",
              threadId: null,
              change: { previous: 1, position: 2, channel, threads: [], details: [], working: [] },
            },
          }),
        }),
      ),
    );
    await screen.findByText("0 true");
  });
  it("stops the Channel ping when the Surface leaves", async () => {
    const socket = new FakeSocket();
    const send = vi.fn();
    Object.assign(socket, { send, readyState: 1 });
    function Page() {
      useSurfaceLive("channel", "channel-1");
      return null;
    }
    const view = render(
      <Wrapper client={makeClient({ openSurfaceSocket: async () => socket })} queryClient={new QueryClient()}>
        <Page />
      </Wrapper>,
    );
    await waitFor(() => expect(socket.onmessage).toBeTruthy());
    vi.useFakeTimers();
    try {
      const hello = { type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [], presence: true } };
      socket.onmessage!(new MessageEvent("message", { data: JSON.stringify(hello) }));
      vi.advanceTimersByTime(30_000);
      expect(send).toHaveBeenCalledExactlyOnceWith("duckbot.ping");
      view.unmount();
      vi.advanceTimersByTime(60_000);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["group", queryKeys.groupState("g1")],
    ["channel", queryKeys.channelState("g1")],
    ["channel", queryKeys.thread("g1", "t1")],
  ] as const)("loads the messages of a %s again after a reconnect", async (kind, queryKey) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const sockets: FakeSocket[] = [];
      const openSurfaceSocket = async () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      };
      const messages = ["before"];
      const load = vi.fn(async () => [...messages]);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      function Page() {
        useSurfaceLive(kind, "g1");
        return <p>{useQuery({ queryKey, queryFn: load }).data?.join()}</p>;
      }
      render(
        <Wrapper client={makeClient({ openSurfaceSocket })} queryClient={qc}>
          <Page />
        </Wrapper>,
      );
      await waitFor(() => expect(sockets).toHaveLength(1));
      act(() => {
        const socket = sockets[0]!;
        socket.onopen!();
        socket.onmessage!(
          new MessageEvent("message", {
            data: JSON.stringify({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [] } }),
          }),
        );
      });
      await waitFor(() => expect(screen.getByText("before")).toBeTruthy());
      act(() => sockets[0]!.onclose!());
      // The event of this message went to a closed socket.
      messages.push("missed");
      await act(() => vi.advanceTimersByTimeAsync(2_100));
      await waitFor(() => expect(sockets).toHaveLength(2));
      act(() => {
        const socket = sockets[1]!;
        socket.onopen!();
        socket.onmessage!(
          new MessageEvent("message", {
            data: JSON.stringify({ type: "CUSTOM", name: "duckbot.hello", value: { activeTurns: [] } }),
          }),
        );
      });
      await waitFor(() => expect(screen.getByText("before,missed")).toBeTruthy());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a session that ended on another device", () => {
  const ended = new ApiError(401, "unauthorized", "Sign in to continue");
  function setup(me: () => Promise<unknown>) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const listener = vi.fn();
    const Page = () => {
      useSessionEnded(listener);
      return <p>{useMe().data ? "in" : "out"}</p>;
    };
    render(
      <Wrapper client={makeClient({ me })} queryClient={qc}>
        <Page />
      </Wrapper>,
    );
    return { qc, listener };
  }

  it("is seen after a 401 of any request, or after the server closed the socket", async () => {
    for (const cause of ["request", "socket"]) {
      const me = vi.fn().mockResolvedValueOnce({ user: { id: "u1" } });
      me.mockRejectedValue(ended);
      const { qc, listener } = setup(me);
      await screen.findByText("in");
      if (cause === "socket") readSessionAgain(qc, { code: 4401 });
      else
        await qc.fetchQuery({ queryKey: queryKeys.bots, queryFn: () => Promise.reject(ended) }).catch(() => undefined);
      await waitFor(() => expect(listener).toHaveBeenCalledOnce());
      cleanup();
    }
  });

  it("is not a refused request, a lost connection, or a guest", async () => {
    const me = vi.fn(async () => ({ user: { id: "u1" } }));
    const { qc, listener } = setup(me);
    await screen.findByText("in");
    readSessionAgain(qc, { code: 1006 });
    readSessionAgain(qc, undefined);
    expect(me).toHaveBeenCalledOnce();
    // The server still knows this session.
    await qc.fetchQuery({ queryKey: queryKeys.bots, queryFn: () => Promise.reject(ended) }).catch(() => undefined);
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    expect(listener).not.toHaveBeenCalled();
    cleanup();
    const guest = setup(() => Promise.reject(ended));
    await waitFor(() => expect(guest.qc.getQueryState(queryKeys.me)?.status).toBe("error"));
    expect(guest.listener).not.toHaveBeenCalled();
  });
});

describe("Bot settings saves", () => {
  type Answer = { resolve: (value: unknown) => void; reject: (error: Error) => void };

  function setup() {
    const answers: Answer[] = [];
    const save = () => new Promise((resolve, reject) => answers.push({ resolve, reject }));
    const getBotSettings = vi.fn(async () => ({ execution: "desktop" }));
    const client = makeClient({ getBotSettings, updateBotSettings: vi.fn(save), updatePolicy: vi.fn(save) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(queryKeys.me, { user: { id: "u1" } });
    const seen: unknown[] = [];

    function Panel() {
      const settings = useBotSettings("a");
      const update = useUpdateBotSettings("a");
      const policy = useUpdatePolicy("a");
      seen.push((settings.data as { execution?: string } | undefined)?.execution);
      const optimistic = (execution: "cloud" | "desktop") => () => {
        showBotSettings(qc, "a", { execution });
        update.mutate({ execution });
      };
      return (
        <>
          <span>execution:{(settings.data as { execution?: string } | undefined)?.execution}</span>
          <button onClick={optimistic("desktop")}>Desktop</button>
          <button onClick={optimistic("cloud")}>Cloud</button>
          <button onClick={() => policy.mutate({ preset: "act-freely" })}>Preset</button>
        </>
      );
    }
    render(
      <Wrapper client={client} queryClient={qc}>
        <Panel />
      </Wrapper>,
    );
    return { answers, seen, getBotSettings };
  }

  it("keeps the newest choice when the answer to an older save arrives late", async () => {
    const { answers, seen } = setup();
    await screen.findByText("execution:desktop");
    fireEvent.click(screen.getByText("Desktop"));
    fireEvent.click(screen.getByText("Cloud"));
    await screen.findByText("execution:cloud");
    seen.length = 0;

    // The second save waits for the first, so the server keeps the last choice too.
    expect(answers).toHaveLength(1);
    await act(async () => answers[0]!.resolve({ execution: "desktop" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]!.resolve({ execution: "cloud" }));
    expect(screen.getByText("execution:cloud")).toBeTruthy();
    expect(seen).not.toContain("desktop");
  });

  it("orders an execution save and a Policy save, and reads the settings again when the last one fails", async () => {
    const { answers, getBotSettings } = setup();
    await screen.findByText("execution:desktop");
    fireEvent.click(screen.getByText("Cloud"));
    fireEvent.click(screen.getByText("Preset"));
    await waitFor(() => expect(answers).toHaveLength(1));
    getBotSettings.mockResolvedValue({ execution: "from server" });
    await act(async () => answers[0]!.resolve({ execution: "ignored" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(screen.getByText("execution:cloud")).toBeTruthy();
    await act(async () => answers[1]!.reject(new Error("refused")));
    await screen.findByText("execution:from server");
  });

  it("without a connection, two quick choices fail at once and the saved settings come back", async () => {
    const { answers, getBotSettings } = setup();
    await screen.findByText("execution:desktop");
    act(() => onlineManager.setOnline(false));
    getBotSettings.mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(screen.getByText("Cloud"));
    fireEvent.click(screen.getByText("Cloud"));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(screen.getByText("execution:cloud")).toBeTruthy();
    await act(async () => answers[0]!.reject(new TypeError("Failed to fetch")));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]!.reject(new TypeError("Failed to fetch")));
    await screen.findByText("execution:desktop");
  });

  it("a failed save returns to the choice that the server saved before it", async () => {
    const { answers, getBotSettings } = setup();
    await screen.findByText("execution:desktop");
    getBotSettings.mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(screen.getByText("Cloud"));
    fireEvent.click(screen.getByText("Desktop"));
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]!.resolve({ execution: "cloud" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(screen.getByText("execution:desktop")).toBeTruthy();
    await act(async () => answers[1]!.reject(new TypeError("Failed to fetch")));
    await screen.findByText("execution:cloud");
  });
});

describe("Task moves", () => {
  type Answer = { resolve: (value: unknown) => void; reject: (error: Error) => void };

  async function setup() {
    const answers: Answer[] = [];
    const server: Record<string, string> = { a: "todo", b: "todo" };
    const view = (id: string) => ({ id, status: server[id] });
    const moveTask = vi.fn(
      (id: string, { status }: { status: string }) =>
        new Promise((resolve, reject) =>
          answers.push({
            reject,
            resolve: () => {
              server[id] = status;
              resolve(view(id));
            },
          }),
        ),
    );
    const listTasks = vi.fn(async () => Object.keys(server).map(view));
    const client = makeClient({ listTasks, getTask: vi.fn(async () => view("a")), moveTask });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(queryKeys.me, { user: { id: "u1" } });
    const refused = vi.fn();
    const seen: string[] = [];

    function Board() {
      const tasks = useTasks();
      const one = useTask("a");
      const move = useMoveTask(refused);
      const line = tasks.data?.map((t) => `${t.id}:${t.status}`).join(" ") ?? "";
      if (line) seen.push(line);
      return (
        <>
          <span data-testid="list">{line}</span>
          <span data-testid="one">{one.data?.status}</span>
          <button onClick={() => move.mutate({ task: "a", status: "done" })}>A done</button>
          <button onClick={() => move.mutate({ task: "a", status: "blocked" })}>A blocked</button>
          <button onClick={() => move.mutate({ task: "b", status: "done" })}>B done</button>
        </>
      );
    }
    render(
      <Wrapper client={client} queryClient={qc}>
        <Board />
      </Wrapper>,
    );
    const shows = (list: string, one: string) =>
      waitFor(() => {
        expect(screen.getByTestId("list").textContent).toBe(list);
        expect(screen.getByTestId("one").textContent).toBe(one);
      });
    await shows("a:todo b:todo", "todo");
    return { answers, refused, seen, shows, qc };
  }

  it("shows a move at once, also during a refresh, and puts a refused Task back", async () => {
    const { answers, refused, shows, qc } = await setup();
    fireEvent.click(screen.getByText("A done"));
    await shows("a:done b:todo", "done");
    await act(() => qc.refetchQueries({ queryKey: queryKeys.allTasks }));
    await shows("a:done b:todo", "done");
    await act(async () => answers[0]!.reject(new ApiError(409, "conflict", "No")));
    await shows("a:todo b:todo", "todo");
    expect(refused).toHaveBeenCalledOnce();
  });

  it("keeps the newest choice when an older move is refused or accepted late", async () => {
    const { answers, refused, seen, shows } = await setup();
    fireEvent.click(screen.getByText("A done"));
    fireEvent.click(screen.getByText("A blocked"));
    await shows("a:blocked b:todo", "blocked");
    // The second move waits for the first, so the server also keeps the last choice.
    expect(answers).toHaveLength(1);
    seen.length = 0;
    await act(async () => answers[0]!.reject(new ApiError(409, "conflict", "No")));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(refused).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("A done"));
    await act(async () => answers[1]!.resolve(null));
    await waitFor(() => expect(answers).toHaveLength(3));
    await shows("a:done b:todo", "done");
    expect(seen).not.toContain("a:todo b:todo");
    // The last move is refused: the Task stays in the column that the server saved.
    await act(async () => answers[2]!.reject(new ApiError(409, "conflict", "No")));
    await shows("a:blocked b:todo", "blocked");
    expect(refused).toHaveBeenCalledOnce();
  });

  it("tells the User about a refused move after a move of another Task", async () => {
    const { answers, refused, shows } = await setup();
    fireEvent.click(screen.getByText("A done"));
    fireEvent.click(screen.getByText("B done"));
    await shows("a:done b:done", "done");
    await act(async () => answers[0]!.reject(new ApiError(409, "conflict", "No")));
    await shows("a:todo b:done", "todo");
    expect(refused).toHaveBeenCalledOnce();
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]!.resolve(null));
    await shows("a:todo b:done", "todo");
  });
});

it("counts a window that gets the focus as a return to the app", () => {
  const onFocus = vi.fn();
  const stop = focusManager.subscribe(onFocus);
  const Page = () => (useWindowFocus(), null);
  const { unmount } = render(<Page />);
  window.dispatchEvent(new Event("focus"));
  expect(onFocus).toHaveBeenCalledTimes(1);
  unmount();
  window.dispatchEvent(new Event("focus"));
  expect(onFocus).toHaveBeenCalledTimes(1);
  stop();
});

describe("useUpdateMe", () => {
  const start = async () => {
    const user = { id: "u", name: "Alex", theme: "system", timezone: "Asia/Jakarta" };
    const answers: { ok: () => void; fail: () => void }[] = [];
    const updateMe = vi.fn(
      () =>
        new Promise((resolve, reject) =>
          answers.push({ ok: () => resolve(user), fail: () => reject(new Error("offline")) }),
        ),
    );
    // Only the first read works, as without a network.
    const me = vi.fn<() => Promise<unknown>>(() => Promise.reject(new Error("offline")));
    me.mockResolvedValueOnce({ user, bots: [], hasModelKey: true });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let save!: ReturnType<typeof useUpdateMe>["mutate"];
    function Page() {
      save = useUpdateMe().mutate;
      const u = useMe().data?.user;
      return <p>{u ? `${u.theme} ${u.timezone}` : "loading"}</p>;
    }
    render(
      <Wrapper client={makeClient({ me, updateMe })} queryClient={queryClient}>
        <Page />
      </Wrapper>,
    );
    await screen.findByText("system Asia/Jakarta");
    return { answers, updateMe, queryClient, save: (body: Parameters<typeof save>[0]) => act(async () => save(body)) };
  };

  it("shows the new value at once, and the old value after a failure", async () => {
    const t = await start();
    await t.save({ theme: "dark" });
    expect(await screen.findByText("dark Asia/Jakarta")).toBeTruthy();
    expect(t.updateMe).toHaveBeenCalledTimes(1);
    await act(async () => t.answers[0]!.fail());
    expect(await screen.findByText("system Asia/Jakarta")).toBeTruthy();
  });

  it("a new Time zone loads the days of Memory again", async () => {
    const t = await start();
    const summary = ["bots", "chief-of-staff", "memory", "summary"];
    t.queryClient.setQueryData(summary, {});
    await t.save({ theme: "dark" });
    await act(async () => t.answers[0]!.ok());
    expect(t.queryClient.getQueryState(summary)!.isInvalidated).toBe(false);
    await t.save({ timezone: "Europe/London" });
    await act(async () => t.answers[1]!.ok());
    await waitFor(() => expect(t.queryClient.getQueryState(summary)!.isInvalidated).toBe(true));
  });

  it("sends one save at a time and keeps the newer choice", async () => {
    const t = await start();
    await t.save({ theme: "dark" });
    await t.save({ theme: "light" });
    expect(t.updateMe).toHaveBeenCalledTimes(1);
    await act(async () => t.answers[0]!.fail());
    expect(await screen.findByText("light Asia/Jakarta")).toBeTruthy();
    await waitFor(() => expect(t.updateMe).toHaveBeenCalledTimes(2));
    // Both saves failed: the value before the first one comes back.
    await act(async () => t.answers[1]!.fail());
    expect(await screen.findByText("system Asia/Jakarta")).toBeTruthy();
  });
});

it("useSetModelFavorite: a failed star goes back, and a newer star that waits stays", async () => {
  const ref = (model: string) => ({ vendor: "openai" as const, model });
  const answers: { ok: () => void; fail: () => void }[] = [];
  let saved = [ref("old")];
  const setModelFavorite = vi.fn(
    ({ model }: { model: ReturnType<typeof ref> }) =>
      new Promise((resolve, reject) =>
        answers.push({
          ok: () => resolve((saved = [...saved, model])),
          fail: () => reject(new Error("offline")),
        }),
      ),
  );
  const onError = vi.fn();
  let offline = false;
  const getModelFavorites = () => (offline ? Promise.reject(new Error("offline")) : Promise.resolve(saved));
  let star!: ReturnType<typeof useSetModelFavorite>["mutate"];
  function Page() {
    star = useSetModelFavorite(onError).mutate;
    return (
      <p>
        {useModelFavorites()
          .data?.map((m) => m.model)
          .join(" ") ?? "loading"}
      </p>
    );
  }
  const client = makeClient({ setModelFavorite, getModelFavorites });
  render(
    <Wrapper client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Page />
    </Wrapper>,
  );
  await screen.findByText("old");
  await act(async () => star({ model: ref("a"), favorite: true }));
  await act(async () => star({ model: ref("b"), favorite: true }));
  expect(await screen.findByText("old a b")).toBeTruthy();
  expect(setModelFavorite).toHaveBeenCalledTimes(1);
  await act(async () => answers[0]!.fail());
  expect(await screen.findByText("old b")).toBeTruthy();
  await waitFor(() => expect(answers).toHaveLength(2));
  await act(async () => answers[1]!.ok());
  expect(await screen.findByText("old b")).toBeTruthy();
  expect(onError).toHaveBeenCalledTimes(1);

  // On and off, and both fail: the Model was never a favorite. The server gives no list without a network.
  offline = true;
  await act(async () => star({ model: ref("c"), favorite: true }));
  await act(async () => star({ model: ref("c"), favorite: false }));
  await act(async () => answers[2]!.fail());
  await waitFor(() => expect(answers).toHaveLength(4));
  await act(async () => answers[3]!.fail());
  await waitFor(() => expect(onError).toHaveBeenCalledTimes(3));
  expect(screen.getByText("old b")).toBeTruthy();
});

describe("account picture", () => {
  const [OLD, NEW] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
  const start = async (setAccountPicture: () => Promise<unknown>) => {
    const user = { id: "u", name: "Alex", picture: OLD as string | null };
    const me = vi.fn(async () => ({ user: { ...user }, bots: [], hasModelKey: true }));
    const accountPicture = vi.fn(async (id: string) => ({ id }) as unknown as Blob);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let save!: ReturnType<typeof useSetAccountPicture>["mutateAsync"];
    function Page() {
      save = useSetAccountPicture().mutateAsync;
      const picture = useAccountPicture().data as unknown as { id: string } | undefined;
      return <p>{picture?.id ?? "initials"}</p>;
    }
    const client = makeClient({ me, accountPicture, setAccountPicture });
    render(
      <Wrapper client={client} queryClient={queryClient}>
        <Page />
      </Wrapper>,
    );
    await screen.findByText(OLD);
    return { user, accountPicture, queryClient, save: () => act(() => save(new Blob())) };
  };

  it("shows the new picture without a new sign-in, and loads each one time", async () => {
    const t = await start(async () => {
      t.user.picture = NEW;
      return { picture: NEW };
    });
    await t.save();
    expect(await screen.findByText(NEW)).toBeTruthy();
    expect(t.accountPicture.mock.calls).toEqual([[OLD], [NEW]]);
  });

  it("the save ends when the network stops directly after the upload", async () => {
    const t = await start(async () => {
      onlineManager.setOnline(false);
      return { picture: NEW };
    });
    t.accountPicture.mockRejectedValue(new TypeError("Failed to fetch"));
    try {
      await expect(t.save()).resolves.toEqual({ picture: NEW });
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("a change on another Surface shows after the next read of the account", async () => {
    const t = await start(async () => ({ picture: NEW }));
    t.user.picture = null;
    await act(() => t.queryClient.invalidateQueries({ queryKey: queryKeys.me }));
    expect(await screen.findByText("initials")).toBeTruthy();
  });

  it("a failed save keeps the old picture, and a sign-out removes it from the memory", async () => {
    const t = await start(async () => Promise.reject(new Error("offline")));
    await expect(t.save()).rejects.toThrow("offline");
    expect(screen.getByText(OLD)).toBeTruthy();
    act(() => {
      clearSessionCache(t.queryClient);
    });
    expect(await screen.findByText("initials")).toBeTruthy();
    expect(t.queryClient.getQueriesData({ queryKey: queryKeys.allPictures }).filter(([, data]) => data)).toEqual([]);
  });
});

it("shares fresh Bots across screens and clears the saved answers on sign-out", async () => {
  const qc = createQueryClient();
  const listBots = vi.fn(async () => [{ name: "Research Bot" }]);
  const client = makeClient({ listBots });
  await qc.fetchQuery(botsOptions(client));
  function Bots() {
    return <span>{useBots().data?.[0]?.name}</span>;
  }
  render(
    <Wrapper client={client} queryClient={qc}>
      <Bots />
      <Bots />
    </Wrapper>,
  );
  expect(screen.getAllByText("Research Bot")).toHaveLength(2);
  expect(listBots).toHaveBeenCalledTimes(1);
  expect(qc.getDefaultOptions().queries?.staleTime).toBe(5_000);
  expect(qc.getDefaultOptions().queries?.retry).toBe(shouldRetryQuery);
  act(() => clearSessionCache(qc));
  expect(qc.getQueriesData({}).every(([, data]) => data === undefined)).toBe(true);
});

it("forgets fresh lists when the next session answer identifies another User", async () => {
  const qc = createQueryClient();
  let id = "first";
  const listBots = vi.fn(async () => [{ name: id }]);
  const client = makeClient({ listBots, me: async () => ({ user: { id }, bots: [] }) });
  await qc.fetchQuery(meOptions(client));
  await qc.fetchQuery(botsOptions(client));
  id = "second";
  await qc.fetchQuery({ ...meOptions(client), staleTime: 0 });
  expect(await qc.fetchQuery(botsOptions(client))).toEqual([{ name: "second" }]);
  expect(listBots).toHaveBeenCalledTimes(2);
});

it("keeps saved Bots offline and refreshes only the visible old screen once on mobile", async () => {
  const qc = createQueryClient("mobile");
  const listBots = vi.fn(async () => [{ name: "Research Bot" }]);
  const me = vi.fn(async () => ({ user: { id: "first" }, bots: [] }));
  const listDesk = vi.fn(async () => ({ needsYou: [], doneWhileAway: [] }));
  const client = makeClient({ listBots, me, listDesk });
  function Bots() {
    useMe();
    useDesk();
    return <span>{useBots().data?.[0]?.name}</span>;
  }
  const page = (visible: boolean) => (
    <Wrapper client={client} queryClient={qc}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "mobile" }}>
        <QueryScreen value={visible}>
          <Bots />
        </QueryScreen>
      </PlatformProvider>
    </Wrapper>
  );
  const view = render(page(true));
  await screen.findByText("Research Bot");
  const clock = vi.spyOn(Date, "now");
  try {
    await act(async () => focusManager.setFocused(false));
    await act(async () => focusManager.setFocused(true));
    expect(me).toHaveBeenCalledOnce();
    expect(listDesk).toHaveBeenCalledOnce();
    expect(listBots).toHaveBeenCalledOnce();
    act(() => onlineManager.setOnline(false));
    clock.mockReturnValue(Date.now() + 65_000);
    view.rerender(page(false));
    view.rerender(page(true));
    expect(screen.getByText("Research Bot")).toBeTruthy();
    expect(listBots).toHaveBeenCalledOnce();
    await act(async () => onlineManager.setOnline(true));
    expect(listBots).toHaveBeenCalledTimes(2);
    expect(me).toHaveBeenCalledOnce();
    view.rerender(page(false));
    clock.mockReturnValue(Date.now() + 65_000);
    await act(async () => onlineManager.setOnline(false));
    await act(async () => onlineManager.setOnline(true));
    expect(listBots).toHaveBeenCalledTimes(2);
    view.rerender(page(true));
    await waitFor(() => expect(listBots).toHaveBeenCalledTimes(3));
  } finally {
    clock.mockRestore();
    focusManager.setFocused(undefined);
  }
});

it("reuses fresh conversation and work data on return and checks the Desk item again", async () => {
  const qc = createQueryClient();
  const read = () => vi.fn(async () => ({}));
  const getDeskItem = read();
  const fresh = {
    groupState: read(),
    channelState: read(),
    getThread: read(),
    getTask: read(),
    listTasks: vi.fn(async () => []),
    getRoutine: vi.fn(async () => ({ runs: [] })),
    listRuns: read(),
    listRoutines: read(),
  };
  const client = makeClient({ ...fresh, getDeskItem });
  function Page() {
    const results = [
      useGroupState("g"),
      useChannelState("c"),
      useThread("c", "t"),
      useTask("t"),
      useTasks(),
      useRoutine("b", "r"),
      useRuns("b"),
      useRoutines(),
      useDeskItem("d"),
    ];
    return <span>{results.every((r) => r.isSuccess) ? "Ready" : "Loading"}</span>;
  }
  const show = () =>
    render(
      <Wrapper queryClient={qc} client={client}>
        <Page />
      </Wrapper>,
    );
  const page = show();
  await screen.findByText("Ready");
  page.unmount();
  show();
  expect(screen.getByText("Ready")).toBeTruthy();
  expect(getDeskItem).toHaveBeenCalledTimes(2);
  for (const request of Object.values(fresh)) expect(request).toHaveBeenCalledTimes(1);
});

describe("Settings requests on a second open", () => {
  it.each([
    ["Account", useDevices, "listDevices"],
    ["Apps", useApps, "listApps"],
    ["Apps servers", useMcpServers, "listMcpServers"],
    ["Models", useModelSlots, "getModelSlots"],
    ["Models providers", useVendors, "listVendors"],
    ["Skills", useSkills, "listSkills"],
    ["Skill Catalog", useSkillCatalog, "call"],
    ["Computers", useComputers, "getComputers"],
    ["Notifications", useNotificationSettings, "getNotificationSettings"],
    ["Vault", useSecrets, "listSecrets"],
    ["Agents", useAgents, "listAgents"],
  ] as const)("%s uses the saved answer", async (_, useResource, method) => {
    const read = vi.fn(async () => []);
    const client = makeClient({ [method]: read });
    const qc = createQueryClient();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    function Tab() {
      return useResource().isSuccess ? "ready" : null;
    }
    const open = () =>
      render(
        <Wrapper client={client} queryClient={qc}>
          <Tab />
        </Wrapper>,
      );
    try {
      const first = open();
      await screen.findByText("ready");
      first.unmount();
      clock.mockReturnValue(
        now +
          (useResource === useSkillCatalog || useResource === useApps || useResource === useSkills ? 540_000 : 240_000),
      );
      open();
      await screen.findByText("ready");
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
      qc.clear();
    }
  });
});

it("updates the provider after a confirmed key change and keeps only metadata in query data", async () => {
  let saved = false;
  const onboarding = vi.fn(async () => ({ step: saved ? "done" : "choose-model" }));
  const client = makeClient({
    getOnboarding: onboarding,
    listVendors: async () => [{ vendor: "openai", hasKey: saved }],
    saveSecret: async () => {
      saved = true;
      return { id: "one" };
    },
    deleteSecret: async () => {
      saved = false;
    },
  });
  const qc = createQueryClient();
  function Tab() {
    useOnboarding();
    const vendors = useVendors();
    const save = useSaveSecret();
    const remove = useDeleteSecret();
    if (!vendors.data) return null;
    return vendors.data[0]?.hasKey ? (
      <button onClick={() => remove.mutate({ id: "one" })}>Remove</button>
    ) : (
      <button
        onClick={() =>
          save.mutate({
            name: "OPENAI_API_KEY",
            kind: "model-key",
            vendor: "openai",
            binding: { host: "api.openai.com", header: "authorization", scheme: "Bearer " },
            value: "synthetic-value-446",
          })
        }
      >
        Save
      </button>
    );
  }
  render(
    <Wrapper client={client} queryClient={qc}>
      <Tab />
    </Wrapper>,
  );
  fireEvent.click(await screen.findByText("Save"));
  const remove = await screen.findByText("Remove");
  await waitFor(() => expect(qc.getQueryData(queryKeys.onboarding)).toEqual({ step: "done" }));
  fireEvent.click(remove);
  await screen.findByText("Save");
  await waitFor(() => expect(qc.getQueryData(queryKeys.onboarding)).toEqual({ step: "choose-model" }));
  expect(JSON.stringify(qc.getQueriesData({}))).not.toContain("synthetic-value-446");
});

it("shows a confirmed installation and removal while the Skill list is fresh", async () => {
  let installed = false;
  const client = makeClient({
    listSkills: async () => (installed ? [{ slug: "summary" }] : []),
    installSkill: async () => {
      installed = true;
    },
    removeSkill: async () => {
      installed = false;
    },
  });
  function Tab() {
    const list = useSkills();
    const install = useInstallSkill();
    const remove = useRemoveSkill();
    if (!list.data) return null;
    return list.data[0] ? (
      <button onClick={() => remove.mutate("summary")}>Remove summary</button>
    ) : (
      <button onClick={() => install.mutate({ reviewId: "review_1" })}>Install summary</button>
    );
  }
  render(
    <Wrapper client={client} queryClient={createQueryClient()}>
      <Tab />
    </Wrapper>,
  );
  fireEvent.click(await screen.findByText("Install summary"));
  fireEvent.click(await screen.findByText("Remove summary"));
  await screen.findByText("Install summary");
});

it("refreshes sign-in methods on return and skips a covered screen", async () => {
  const listAccounts = vi.fn(async () => [{ providerId: "credential" }]);
  const client = makeClient({ listAccounts });
  const qc = createQueryClient("mobile");
  function Account() {
    return useSignInAccounts("one")
      .data?.map((a) => a.providerId)
      .join(",");
  }
  const show = (visible: boolean) => (
    <Wrapper client={client} queryClient={qc}>
      <QueryScreen.Provider value={visible}>
        <Account />
      </QueryScreen.Provider>
    </Wrapper>
  );
  const view = render(show(true));
  await screen.findByText("credential");
  view.rerender(show(false));
  await act(async () => {
    focusManager.onFocus();
    await Promise.resolve();
  });
  expect(listAccounts).toHaveBeenCalledOnce();
  view.rerender(show(true));
  listAccounts.mockResolvedValue([{ providerId: "github" }]);
  await act(async () => {
    focusManager.onFocus();
    await Promise.resolve();
  });
  await screen.findByText("github");
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

it.each([useAdminBots, useAdminSkills])(
  "checks Admin changes from another client on each visit (%s)",
  async (useList) => {
    const call = vi.fn(async () => []);
    const client = makeClient({ call });
    const qc = createQueryClient();
    function List() {
      return useList().isSuccess ? "ready" : null;
    }
    const open = () =>
      render(
        <Wrapper client={client} queryClient={qc}>
          <List />
        </Wrapper>,
      );
    const first = open();
    await screen.findByText("ready");
    first.unmount();
    open();
    await screen.findByText("ready");
    expect(call).toHaveBeenCalledTimes(2);
  },
);

it("checks provider changes on mobile focus while the saved answer is fresh", async () => {
  const listVendors = vi.fn(async () => [{ vendor: "openai", hasKey: false }]);
  const client = makeClient({ listVendors });
  const qc = createQueryClient("mobile");
  function Providers() {
    const vendors = useVendors();
    return vendors.data && (vendors.data[0]?.hasKey ? "saved" : "missing");
  }
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
  try {
    render(
      <Wrapper client={client} queryClient={qc}>
        <Providers />
      </Wrapper>,
    );
    await screen.findByText("missing");
    listVendors.mockResolvedValue([{ vendor: "openai", hasKey: true }]);
    clock.mockReturnValue(Date.now() + 6_000);
    await act(async () => {
      focusManager.onFocus();
      await Promise.resolve();
    });
    await screen.findByText("saved");
    expect(listVendors).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

it("shows a pending Task and edit across a refresh and keeps other changes on refusal", async () => {
  let refuse!: (error: Error) => void;
  const pending = new Promise<never>((_, reject) => (refuse = reject));
  const rows = [{ id: "one", title: "First" }];
  const listTasks = vi.fn(async () => [...rows]);
  const client = makeClient({
    listTasks,
    getTask: async () => rows[0],
    updateTask: () => pending,
    createTask: () => pending,
  });
  const qc = createQueryClient();
  qc.setQueryData(queryKeys.me, { user: { id: "u" }, bots: [{ slug: "bot", id: "b" }] });
  function Board() {
    const tasks = useTasks();
    const detail = useTask("one");
    const create = useCreateTask();
    const edit = useUpdateTask();
    return (
      <>
        <p>{tasks.data?.map((t) => t.title).join(",")}</p>
        <span>{detail.data?.title}</span>
        <button onClick={() => create.mutate({ bot: "bot", title: "New" })}>Create</button>
        <button onClick={() => edit.mutate({ task: "one", body: { title: "Edited" } })}>Edit</button>
      </>
    );
  }
  render(
    <Wrapper client={client} queryClient={qc}>
      <Board />
    </Wrapper>,
  );
  await screen.findAllByText("First");
  fireEvent.click(screen.getByText("Create"));
  fireEvent.click(screen.getByText("Edit"));
  await screen.findByText("Edited,New");
  expect(screen.getByText("Edited")).toBeTruthy();
  expect(listTasks).toHaveBeenCalledOnce();
  rows.push({ id: "two", title: "Other" });
  await act(() => qc.refetchQueries({ type: "active" }));
  await screen.findByText("Edited,Other,New");
  await act(async () => refuse(new Error("no")));
  await screen.findByText("First,Other");
  expect(screen.getByText("First")).toBeTruthy();
});

it.each(["bot", "group", "channel"] as const)("keeps the second %s name in the list and header", async (kind) => {
  const row = { id: "g", slug: "g", name: "Old", members: [] };
  const reads = vi.fn(async () => [{ ...row }]);
  let answer!: () => void;
  const update = vi.fn(
    (_id: string, body: { name: string }) =>
      new Promise((resolve) => {
        answer = () => {
          row.name = body.name;
          resolve({ ...row });
        };
      }),
  );
  const me = async () => ({ user: { id: "u" }, bots: [{ ...row }] });
  const client = makeClient({
    me,
    listBots: reads,
    listGroups: reads,
    listChannels: reads,
    groupState: async () => ({ group: { ...row }, messages: [] }),
    channelState: async () => ({ channel: { ...row }, threads: [] }),
    updateBot: update,
    updateGroup: update,
    updateChannel: update,
  });
  const qc = createQueryClient();
  qc.setQueryData(queryKeys.me, await me());
  function Page() {
    const session = useMe();
    const bots = useBots();
    const groups = useGroups();
    const channels = useChannels();
    const group = useGroupState(kind === "group" ? "g" : "");
    const channel = useChannelState(kind === "channel" ? "g" : "");
    const botSave = useUpdateBot("g");
    const groupSave = useUpdateGroup("g");
    const channelSave = useUpdateChannel("g");
    const save = { bot: botSave, group: groupSave, channel: channelSave }[kind];
    const header = { bot: session.data?.bots[0], group: group.data?.group, channel: channel.data?.channel }[kind];
    return (
      <>
        <p>
          {{ bot: bots, group: groups, channel: channels }[kind].data?.[0]?.name} / {header?.name}
        </p>
        {["First", "Second"].map((name) => (
          <button key={name} onClick={() => save.mutate({ name })}>
            {name}
          </button>
        ))}
      </>
    );
  }
  render(
    <Wrapper client={client} queryClient={qc}>
      <Page />
    </Wrapper>,
  );
  await screen.findByText("Old / Old");
  fireEvent.click(screen.getByText("First"));
  await screen.findByText("First / First");
  fireEvent.click(screen.getByText("Second"));
  await screen.findByText("Second / Second");
  expect(reads).toHaveBeenCalledTimes(3);
  expect(update).toHaveBeenCalledOnce();
  await act(() => qc.refetchQueries());
  await screen.findByText("Second / Second");
  await act(async () => answer());
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(screen.getByText("Second / Second")).toBeTruthy();
  await act(async () => answer());
  await waitFor(() => expect(qc.isMutating()).toBe(0));
  expect(screen.getByText("Second / Second")).toBeTruthy();

  let refuse!: (error: Error) => void;
  update.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
  fireEvent.click(screen.getByText("First"));
  await screen.findByText("First / First");
  row.name = "From another device";
  await act(() => qc.refetchQueries({ type: "active" }));
  expect(screen.getByText("First / First")).toBeTruthy();
  await act(async () => refuse(new Error("No")));
  await screen.findByText("From another device / From another device");
});

it("reuses Usage until a ring change marks every period old without reading the server", async () => {
  const qc = createQueryClient();
  const day = "2027-01-02";
  const row = { day, botId: "id", runs: 1, runsPerDay: 5 };
  const view = { bots: { days: [day], runs: [row] } };
  qc.setQueryData(queryKeys.usageRing, view);
  qc.setQueryData(queryKeys.usage(30), view);
  const getUsage = vi.fn(async () => view);
  const client = makeClient({ getUsage });
  function Page() {
    return useUsage().data?.bots.runs[0]?.runs;
  }
  const open = () =>
    render(
      <Wrapper client={client} queryClient={qc}>
        <Page />
      </Wrapper>,
    );
  const first = open();
  await screen.findByText("1");
  first.unmount();
  const second = open();
  expect(getUsage).toHaveBeenCalledOnce();
  const next = { ...row, runs: 2 };
  getUsage.mockResolvedValue({ bots: { days: [day], runs: [next] } });
  await act(async () => showRingCount(qc, next));
  expect(getUsage).toHaveBeenCalledOnce();
  expect(qc.getQueryState(queryKeys.usageRing)?.isInvalidated).toBe(false);
  expect(qc.getQueryState(queryKeys.usage(30))?.isInvalidated).toBe(true);
  second.unmount();
  open();
  await screen.findByText("2");
  expect(getUsage).toHaveBeenCalledTimes(2);
});

it.each([
  [
    "expired App",
    DUCKBOT_EVENTS.turnStatus,
    { problem: { code: "app_sign_in", app: "gmail", name: "Gmail" } },
    [queryKeys.apps, queryKeys.app("gmail")],
  ],
  [
    "MCP limit",
    DUCKBOT_EVENTS.turnStatus,
    { problem: { code: "mcp", server: "one", name: "Notion", reason: "limit", resetsAt: null } },
    [queryKeys.mcp, queryKeys.apps],
  ],
  [
    "missing Model key",
    DUCKBOT_EVENTS.turnStatus,
    { problem: { code: "model_key", vendor: "openai" } },
    [queryKeys.vendors, queryKeys.secrets],
  ],
  [
    "stopped Model",
    DUCKBOT_EVENTS.turnStatus,
    { problem: { code: "model_stopped", vendor: "openai", model: "test", slot: "main", day: null } },
    [queryKeys.modelCatalog, queryKeys.modelSlots],
  ],
  [
    "removed Computer",
    DUCKBOT_EVENTS.turnStatus,
    { problem: { code: "agent_computer", agent: null, reason: "removed" } },
    [queryKeys.computers, queryKeys.botSettings("chief")],
  ],
  [
    "Email send error",
    DUCKBOT_EVENTS.workStep,
    {
      step: {
        id: "s",
        runId: "r",
        kind: "tool",
        label: "Send",
        status: "error",
        toolName: "send_email",
        startedAt: new Date().toISOString(),
      },
    },
    [queryKeys.emailSettings],
  ],
  [
    "Secret answer",
    DUCKBOT_EVENTS.secretUpdated,
    { requestId: "one" },
    [queryKeys.secrets, queryKeys.vendors, queryKeys.onboarding],
  ],
  [
    "changed Run limit",
    DUCKBOT_EVENTS.ringUpdated,
    { botId: "id", day: "2027-01-02", runs: 2, runsPerDay: 7 },
    [queryKeys.botSettings("chief")],
  ],
] as const)("marks affected saved answers old on %s", (_, name, value, keys) => {
  const qc = createQueryClient();
  for (const key of keys) qc.setQueryData(key, { runLimit: { runsPerDay: 5 } });
  qc.setQueryData(queryKeys.notificationSettings, {});
  const event = createLiveStore().dispatch(name, {
    threadId: "main",
    runId: "r",
    origin: "user",
    status: "failed",
    startedAt: new Date().toISOString(),
    ...value,
  });
  if (!event) throw new Error("Expected a valid event");
  applyChatChange(qc, "chief", event);
  for (const key of keys) expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
  expect(qc.getQueryState(queryKeys.notificationSettings)?.isInvalidated).toBe(false);
});

it("checks the chat onboarding step again after five seconds", async () => {
  const qc = createQueryClient();
  const read = vi.fn(async () => ({}));
  const client = makeClient({ getOnboarding: read });
  qc.setQueryData(queryKeys.onboarding, {}, { updatedAt: Date.now() - 6000 });
  function Chat() {
    return useOnboarding().isFetchedAfterMount ? "checked" : null;
  }
  render(
    <Wrapper client={client} queryClient={qc}>
      <Chat />
    </Wrapper>,
  );
  await screen.findByText("checked");
});
