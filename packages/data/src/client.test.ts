import { NEW_BOT_POLICY } from "@duckbot/domain";
import { describe, expect, it, vi } from "vite-plus/test";
import { ApiError, createApiClient } from "./client";
import { API, buildPath } from "./contract";
import { classifyClientFrame } from "./ws";

const bot = {
  id: "b1",
  slug: "chief-of-staff",
  name: "Chief of Staff",
  role: "chief-of-staff",
  description: "",
  status: "active",
  createdAt: "2026-12-11T00:00:00.000Z",
};

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(input instanceof Request ? input.url : input.toString(), init ?? {}),
  );
}

describe("createApiClient", () => {
  it("sends the exact copied prompt for review without asking for a Run", async () => {
    const prompt = "First line.\nLast line.";
    const fetch = mockFetch((url, init) => {
      expect(url).toBe("https://api.test/api/bots/copy/routines/rtn_1");
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body as string)).toEqual({ prompt });
      return Response.json({
        routine: {
          id: "rtn_1",
          botId: "bot_1",
          title: "Check",
          prompt,
          schedule: "0 9 * * *",
          timezone: "UTC",
          cadence: "Daily",
          status: "paused",
          reviewRequired: false,
          nextRunAt: null,
          createdAt: bot.createdAt,
        },
        runs: [],
        missed: [],
      });
    });
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
    const detail = await api.reviewRoutine("copy", "rtn_1", { prompt });
    expect(detail.routine).toMatchObject({ reviewRequired: false, status: "paused" });
  });

  it("sends permission for one App Account and reads the saved choices of the copy", async () => {
    const fetch = mockFetch((url, init) => {
      expect(url).toBe("https://api.test/api/bots/copy/settings");
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body as string)).toEqual({ app: "gmail", accountId: "acc_2" });
      return Response.json({
        policy: NEW_BOT_POLICY,
        heartbeat: {},
        runLimit: {},
        appAccountChoices: { "*": false, acc_2: true },
      });
    });
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
    const settings = await api.allowAppAccount("copy", { app: "gmail", accountId: "acc_2" });
    expect(settings.appAccountChoices).toEqual({ "*": false, acc_2: true });
    const body = API.allowAppAccount.body;
    expect(body.safeParse({ app: "gmail" }).success).toBe(false);
    expect(body.safeParse({ app: "gmail", accountId: "*" }).success).toBe(false);
    expect(body.safeParse({ app: "gmail", accountId: "acc_2", policy: NEW_BOT_POLICY }).success).toBe(false);
  });

  it.each([{ kind: "cookie" as const }, { kind: "bearer" as const, getToken: () => "tok" }])(
    "keeps Memory searches out of request URLs with $kind authentication",
    async (auth) => {
      const q = "privateMemoryProbe";
      const day = "2026-12-11";
      const fetch = mockFetch((url) => Response.json(url.includes("/activity") ? { day, entries: [], days: [] } : []));
      const api = createApiClient({ baseUrl: "https://api.test", auth, fetch });
      await api.listLongTerm(bot.slug, q);
      await api.activityLog(bot.slug, { day, q });
      expect(
        fetch.mock.calls.map(([url, init]) => [
          url,
          init?.method,
          typeof init?.body === "string" ? JSON.parse(init.body) : null,
        ]),
      ).toEqual([
        ["https://api.test/api/bots/chief-of-staff/memory/search", "POST", { q }],
        ["https://api.test/api/bots/chief-of-staff/memory/activity", "POST", { day, q }],
      ]);
    },
  );

  it("shows only the matching linked profile and prefers a GitHub login", async () => {
    const fetch = mockFetch((url) => {
      if (url.endsWith("=expired")) return new Response(null, { status: 401 });
      const google = url.endsWith("=google%2Frow");
      return Response.json({
        account: { id: google ? "google/row" : "github-row", providerId: google ? "google" : "github" },
        user: { email: "linked@example.com" },
        data: { login: "octo" },
      });
    });
    const api = createApiClient({ baseUrl: "", auth: { kind: "cookie" }, fetch });
    expect(await api.accountLabel("google/row", "google")).toBe("linked@example.com");
    expect(await api.accountLabel("github-row", "github")).toBe("@octo");
    expect(await api.accountLabel("other", "github")).toBeNull();
    expect(await api.accountLabel("expired", "google")).toBeNull();
  });
  it("sends the timezone of the device when it creates a User (EG-10)", async () => {
    const bodies: Record<string, unknown> = {};
    const fetch = mockFetch((url, init) => {
      bodies[new URL(url).pathname] = JSON.parse(init.body as string);
      return Response.json({});
    });
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...new Intl.DateTimeFormat().resolvedOptions(),
      timeZone: "Asia/Jakarta",
    });
    try {
      const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
      const user = { name: "Ann", email: "ann@example.com", password: "long-password" };
      await api.signUpEmail(user);
      expect(bodies["/api/auth/sign-up/email"]).toEqual({ ...user, timezone: "Asia/Jakarta" });
      await api.signInSocial("google", "/chat");
      expect(bodies["/api/auth/sign-in/social"]).toMatchObject({ additionalData: { timezone: "Asia/Jakarta" } });
      expect(new URL(api.desktopSignInUrl("github", "s1")).searchParams.get("timezone")).toBe("Asia/Jakarta");
    } finally {
      vi.restoreAllMocks();
    }
  });
  it("sends bearer tokens and validates responses", async () => {
    const fetch = mockFetch((url, init) => {
      expect(url).toBe("https://api.test/api/bots");
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok");
      expect(init.credentials).toBe("omit");
      return Response.json([bot]);
    });
    const api = createApiClient({
      baseUrl: "https://api.test/",
      auth: { kind: "bearer", getToken: () => "tok" },
      fetch,
    });
    // M5: payloads without `character` still parse (default Chief of Staff duck).
    expect(await api.listBots()).toEqual([{ ...bot, character: "chief-of-staff" }]);
  });

  it("uses cookies on web and encodes params and query", async () => {
    const fetch = mockFetch((url, init) => {
      expect(url).toBe("/api/bots/chief-of-staff/messages?thread=main");
      expect(init.credentials).toBe("include");
      return Response.json([]);
    });
    const api = createApiClient({ baseUrl: "", auth: { kind: "cookie" }, fetch });
    expect(await api.listMessages("chief-of-staff", "main")).toEqual([]);
  });

  it("maps the error envelope to ApiError", async () => {
    const fetch = mockFetch(() => Response.json({ error: { code: "not_found", message: "No Bot" } }, { status: 404 }));
    const api = createApiClient({ baseUrl: "", auth: { kind: "cookie" }, fetch });
    await expect(api.getBot("x")).rejects.toMatchObject(new ApiError(404, "not_found", "No Bot"));
  });

  it("discovers Desktop sign-in providers without a session and rejects unknown names", async () => {
    const getToken = vi.fn(() => "unused");
    let providers = ["google", "github"];
    const fetch = mockFetch((url, init) => {
      expect(url).toBe("https://api.test/api/auth/desktop/providers");
      expect(init.credentials).toBe("omit");
      expect(new Headers(init.headers).has("authorization")).toBe(false);
      return Response.json(providers);
    });
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "bearer", getToken }, fetch });
    expect(await api.desktopAuthProviders()).toEqual(providers);
    providers = [];
    expect(await api.desktopAuthProviders()).toEqual([]);
    providers = ["fake"];
    await expect(api.desktopAuthProviders()).rejects.toThrow();
    expect(getToken).not.toHaveBeenCalled();
  });

  it("stores the bearer token returned by sign-in", async () => {
    const onToken = vi.fn();
    const fetch = mockFetch(
      () => new Response(JSON.stringify({ user: {} }), { headers: { "set-auth-token": "new-token" } }),
    );
    const api = createApiClient({
      baseUrl: "https://api.test",
      auth: { kind: "bearer", getToken: () => null, onToken },
      fetch,
    });
    await api.signInEmail({ email: "a@b.c", password: "password123" });
    expect(onToken).toHaveBeenCalledWith("new-token");
  });

  it("rejects sign-in and Desktop exchange when the session header is missing", async () => {
    const api = createApiClient({
      baseUrl: "https://api.test",
      auth: { kind: "bearer", getToken: () => null },
      fetch: mockFetch(() => Response.json({ ok: true })),
    });
    await expect(api.signInEmail({ email: "a@b.c", password: "test" })).rejects.toThrow("Missing session token");
    await expect(api.desktopExchange("test")).rejects.toThrow("Missing session token");
  });

  it("builds wss chat socket URLs with tickets", () => {
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" } });
    expect(api.chatSocketUrl("chief-of-staff", "t1")).toBe("wss://api.test/api/bots/chief-of-staff/ws?ticket=t1");
  });
});

describe("contract", () => {
  it("has unique method+path pairs", () => {
    const keys = Object.values(API).map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("encodes path params", () => {
    expect(buildPath("/api/bots/:bot", { bot: "a b" })).toBe("/api/bots/a%20b");
    expect(() => buildPath("/api/bots/:bot")).toThrow();
  });
  it("classifies client frames", () => {
    expect(classifyClientFrame('{"type":"abort","runId":"r1"}')).toEqual({ kind: "abort", runId: "r1" });
    expect(classifyClientFrame("not json")).toBeNull();
    expect(classifyClientFrame('{"threadId":"main","runId":"r","messages":[],"tools":[],"context":[]}')?.kind).toBe(
      "run",
    );
  });
});

describe("live state", () => {
  it("refetches messages after a reaction, keeps the one of a streaming reply, and survives unknown reactions", async () => {
    const { createLiveStore } = await import("./live");
    const { ChatMessage } = await import("@duckbot/domain");
    const store = createLiveStore();
    const reactions = [{ author: "user", emoji: "👍" }];
    const event = { threadId: "main", messageId: "m1", reactions };
    expect(store.dispatch("duckbot.reaction-updated", event)).not.toBeNull();
    expect(store.getState()).toMatchObject({ reactions: { m1: reactions } });
    expect(store.dispatch("duckbot.from-a-newer-server", event)).toBeNull();
    const message = {
      id: "m1",
      threadId: "main",
      role: "user",
      parts: [],
      kind: "normal",
      runId: null,
      delivery: "sent",
      createdAt: "2026-12-11T00:00:00.000Z",
    };
    expect(ChatMessage.parse({ ...message, reactions }).reactions).toEqual(reactions);
    expect(ChatMessage.parse({ ...message, reactions: [{ author: "team", count: 2 }] }).reactions).toBeUndefined();
  });

  it("tracks turns, steps, steer, and confirmed Approvals from CUSTOM events", async () => {
    const { createLiveStore, activeTurn } = await import("./live");
    const store = createLiveStore();
    const turn = {
      runId: "r1",
      threadId: "main",
      status: "working",
      step: null,
      failedSteps: 0,
      origin: "user",
      parentRunId: null,
      startedAt: "2026-12-11T00:00:00.000Z",
      endedAt: null,
    };
    expect(store.dispatch("duckbot.turn-status", turn)).not.toBeNull();
    store.dispatch("duckbot.work-step", {
      threadId: "main",
      step: {
        id: "s1",
        runId: "r1",
        kind: "tool",
        label: "Checking",
        status: "error",
        toolCallId: "c1",
        toolName: "echo_fail",
        actionClass: "read",
        input: null,
        output: null,
        errorCode: "tool_error",
        approvalId: null,
        startedAt: "2026-12-11T00:00:00.000Z",
        endedAt: null,
      },
    });
    store.dispatch("duckbot.steer", { threadId: "main", runId: "r1", messageId: "m2", delivery: "waiting" });
    expect(store.getState().waitingMessageIds).toEqual(["m2"]);
    store.dispatch("duckbot.steer-read", { threadId: "main", runId: "r1", messageIds: ["m2"] });
    expect(store.getState().waitingMessageIds).toEqual([]);
    store.dispatch("duckbot.approval-updated", { approvalId: "a1", status: "approved", runId: "r1" });
    expect(store.getState().approvals).toEqual({ a1: "approved" });
    expect(activeTurn(store.getState())?.steps).toHaveLength(1);
    expect(store.dispatch("duckbot.unknown", {})).toBeNull();
    store.dispatch("duckbot.turn-status", { ...turn, status: "done", failedSteps: 1 });
    expect(activeTurn(store.getState())).toBeNull();
  });
});

describe("platform seam", () => {
  it("bearer auth saves and clears tokens through the TokenStore", async () => {
    const { createBearerAuth } = await import("./platform");
    let saved: string | null = "old";
    const auth = createBearerAuth({
      getToken: async () => saved,
      setToken: async (t) => {
        saved = t;
      },
      clearToken: async () => {
        saved = null;
      },
    });
    await auth.onToken?.("new");
    expect(await auth.getToken()).toBe("new");
    await auth.onToken?.(null);
    expect(saved).toBeNull();
  });
});

describe("chat files", () => {
  const FILE = { id: "00000000-0000-4000-8000-000000000001", name: "a.txt", mime: "text/plain" as const, size: 2 };
  class FakeXhr {
    static last: FakeXhr;
    upload: { onprogress?: (event: object) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    withCredentials = false;
    status = 200;
    responseText = JSON.stringify(FILE);
    readonly headers: Record<string, string> = {};
    readonly open = vi.fn();
    readonly send = vi.fn();
    readonly abort = vi.fn(() => this.onabort?.());
    constructor() {
      FakeXhr.last = this;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
  }
  const client = () =>
    createApiClient({
      baseUrl: "https://api.test",
      auth: { kind: "cookie" },
      XMLHttpRequestImpl: FakeXhr as unknown as typeof XMLHttpRequest,
    });

  it("tells the bytes sent, and gives the stored file or the error of the server", async () => {
    const api = client();
    const onProgress = vi.fn();
    const upload = api.uploadChatFile("cos", { ...FILE, data: "b2s=" }, { onProgress });
    await vi.waitFor(() => expect(FakeXhr.last?.send).toHaveBeenCalledOnce());
    const xhr = FakeXhr.last;
    expect(xhr.open).toHaveBeenCalledWith("POST", "https://api.test/api/bots/cos/attachments");
    expect(xhr.withCredentials).toBe(true);
    xhr.upload.onprogress!({ lengthComputable: true, loaded: 31, total: 50 });
    xhr.upload.onprogress!({ lengthComputable: false, loaded: 40, total: 0 });
    expect(onProgress.mock.calls).toEqual([[31, 50]]);
    xhr.onload!();
    expect(await upload).toEqual(FILE);

    const refused = api.uploadChatFile("cos", { ...FILE, data: "b2s=" });
    await vi.waitFor(() => expect(FakeXhr.last).not.toBe(xhr));
    await vi.waitFor(() => expect(FakeXhr.last.send).toHaveBeenCalledOnce());
    Object.assign(FakeXhr.last, {
      status: 409,
      responseText: JSON.stringify({ error: { code: "conflict", message: "Used" } }),
    });
    FakeXhr.last.onload!();
    await expect(refused).rejects.toMatchObject({ status: 409 });
  });

  it("stops an upload, and gives no ApiError when the connection is lost", async () => {
    const api = client();
    const controller = new AbortController();
    const stopped = api.uploadChatFile("cos", { ...FILE, data: "b2s=" }, { signal: controller.signal });
    const first = FakeXhr.last;
    await vi.waitFor(() => expect(FakeXhr.last).not.toBe(first));
    await vi.waitFor(() => expect(FakeXhr.last.send).toHaveBeenCalledOnce());
    controller.abort();
    await expect(stopped).rejects.toBeInstanceOf(TypeError);
    expect(FakeXhr.last.abort).toHaveBeenCalledOnce();
  });

  it("uses the files of a Group and of a Channel (#51)", async () => {
    const fetch = mockFetch(() => new Response("hello"));
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
    await api.chatFile("group:grp_1", FILE.id);
    await api.chatFile("channel:news", FILE.id);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `https://api.test/api/groups/grp_1/attachments?id=${FILE.id}`,
      `https://api.test/api/channels/news/attachments?id=${FILE.id}`,
    ]);
    const before = FakeXhr.last;
    void client().uploadChatFile("channel:news", { ...FILE, data: "b2s=" });
    await vi.waitFor(() => expect(FakeXhr.last).not.toBe(before));
    await vi.waitFor(() => expect(FakeXhr.last.open).toHaveBeenCalled());
    expect(FakeXhr.last.open).toHaveBeenCalledWith("POST", "https://api.test/api/channels/news/attachments");
  });

  it("reads the bytes of a file with the session", async () => {
    const fetch = mockFetch(() => new Response("hello", { headers: { "content-type": "text/plain" } }));
    const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
    expect(await (await api.chatFile("cos", FILE.id)).text()).toBe("hello");
    expect(fetch.mock.calls[0]![0]).toBe(`https://api.test/api/bots/cos/attachments?id=${FILE.id}`);
  });
});

it("sends a recording as audio, not as JSON (#213)", async () => {
  const fetch = mockFetch(() => Response.json({ text: "Hello" }));
  const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
  const audio = new Blob(["voice"], { type: "audio/webm" });
  expect(await api.transcribe("cos", audio)).toEqual({ text: "Hello" });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("https://api.test/api/bots/cos/transcriptions");
  expect(init?.body).toBe(audio);
  expect(new Headers(init?.headers).get("content-type")).toBe("audio/webm");
});

it("reads a saved reply aloud by its ID, in each type of conversation (#216)", async () => {
  const fetch = mockFetch(() => new Response("mp3", { headers: { "x-duckbot-speech-cut": "1" } }));
  const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
  const { audio, cut } = await api.readAloud("cos", "m1");
  expect([await audio.text(), cut]).toEqual(["mp3", true]);
  await api.readAloud("group:g1", "m2");
  await api.readAloud("channel:news", "m3");
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    ["https://api.test/api/bots/cos/messages/m1/speech", "POST", undefined],
    ["https://api.test/api/groups/g1/messages/m2/speech", "POST", undefined],
    ["https://api.test/api/channels/news/messages/m3/speech", "POST", undefined],
  ]);
});

it("tells the server that it knows each vendor, and custom providers in the provider list", async () => {
  const fetch = mockFetch(() => Response.json([]));
  const api = createApiClient({ baseUrl: "https://api.test", auth: { kind: "cookie" }, fetch });
  await api.listVendors();
  await api.listSecrets();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://api.test/api/settings/vendors?vendors=2&custom=1",
    "https://api.test/api/vault/secrets?vendors=2",
  ]);
});
