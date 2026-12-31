// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { App } from "./app";
import { PRODUCTION_API_URL } from "./config";
import { createMemoryPlatform } from "./platform";
import { Recovery, type RecoveryState } from "./recovery";

const mcpState = `app.11111111-1111-4111-8111-111111111111.${"s".repeat(43)}`;

vi.mock("@duckbot/features", async (original) => {
  const { usePlatform } = await import("@duckbot/data");
  return {
    ...(await original<typeof import("@duckbot/features")>()),
    DesktopAlerts() {
      const platform = usePlatform();
      const open = (origin: string) => {
        const params = new URLSearchParams({ state: mcpState, redirect_uri: origin + "/api/mcp/callback" });
        return platform.openExternal("https://vendor.example/authorize?" + params, "mcp").catch(() => {});
      };
      return (
        <>
          <button onClick={() => open(PRODUCTION_API_URL)}>Open MCP</button>
          <button onClick={() => open("https://previous.example")}>Other MCP</button>
        </>
      );
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function start(
  token: string | null,
  options: {
    denied?: boolean;
    fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  } = {},
) {
  const { denied = false } = options;
  const getToken = vi.fn(async () => token);
  const clearToken = vi.fn(async () => {});
  if (denied) getToken.mockRejectedValueOnce(new Error("denied"));
  let callback: ((link: string) => void) | undefined;
  const openExternal = vi.fn(async (_url: string) => {});
  const platform = createMemoryPlatform({
    tokens: { getToken, setToken: vi.fn(), clearToken },
    openExternal,
    onDeepLink: async (handler) => {
      callback = handler;
      return () => {};
    },
  });
  const fetchSpy = vi.fn(
    options.fetch ??
      (async (url: string) =>
        url.endsWith("/providers") ? Response.json(["github"]) : new Response(null, { status: 401 })),
  );
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", fetchSpy);
  const rendered = render(<App apiBaseUrl={PRODUCTION_API_URL} socialProviders={[]} platform={platform} />);
  return {
    ...rendered,
    getToken,
    clearToken,
    openExternal,
    fetchSpy,
    send: (link: string) => callback?.(link),
  };
}

describe("Desktop sign-in", () => {
  it("keeps an invalid server address and never sends it a password", async () => {
    const { fetchSpy } = start(null);
    fireEvent.click(await screen.findByText("Use your own server"));
    fireEvent.click(await screen.findByText("Add a server"));
    const field = await screen.findByLabelText("Server address");
    fireEvent.change(field, { target: { value: "http://unsafe.example" } });
    fireEvent.click(screen.getByText("Check"));
    await screen.findByText("This address is not a Duck Bot server");
    expect((field as HTMLInputElement).value).toBe("http://unsafe.example");
    expect(
      fetchSpy.mock.calls.every(
        ([url, init]) => new URL(String(url)).origin === PRODUCTION_API_URL && init?.redirect === "error",
      ),
    ).toBe(true);
  });

  it("retries Keychain access and uses only providers enabled by web", async () => {
    const { getToken, openExternal, send } = start(null, { denied: true });
    fireEvent.click(await screen.findByText("Try again"));
    fireEvent.click(await screen.findByText("GitHub"));
    expect(screen.queryByText("Google")).toBeNull();
    expect(getToken).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(openExternal).toHaveBeenCalledOnce());
    const url = new URL(openExternal.mock.calls[0]![0]);
    expect(url.origin).toBe(PRODUCTION_API_URL);
    expect(url.searchParams.get("surface")).toBe("desktop");
    const state = url.searchParams.get("state");
    expect(state).toMatch(/^[a-f0-9]{48}$/);
    send("duckbot://auth/callback?error=cancelled&state=" + state);
    fireEvent.click(await screen.findByText("Sign in again"));
    await screen.findByText("GitHub");
  });

  it("sends the answer of an MCP sign-in with the session of the app, and ignores a changed link", async () => {
    const { fetchSpy, send } = start("sample-desktop-session");
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const finishes = () => fetchSpy.mock.calls.filter(([url]) => String(url).endsWith("/api/mcp/sign-ins"));
    const link = `duckbot://mcp/callback?state=${mcpState}&code=c1&iss=https%3A%2F%2Fauth.example.com&next=https://other.test`;
    fireEvent.click(await screen.findByText("Other MCP"));
    await act(async () => send(link));
    expect(finishes()).toHaveLength(0);
    fireEvent.click(screen.getByText("Open MCP"));
    await act(async () => {
      send(link);
      send(link);
    });
    expect(finishes()).toHaveLength(1);
    const [, init] = finishes()[0]!;
    expect(JSON.parse(String(init!.body))).toEqual({ state: mcpState, code: "c1", iss: "https://auth.example.com" });
    expect(new Headers(init!.headers).get("authorization")).toBe("Bearer sample-desktop-session");
    const before = finishes().length;
    send("duckbot://mcp/callback?state=wrong&code=c1");
    expect(finishes()).toHaveLength(before);
  });

  it("does not retry 401 responses when signed out", async () => {
    window.history.replaceState(null, "", "#/sign-in");
    const { fetchSpy } = start(null);
    await screen.findByText("GitHub");
    await new Promise((r) => setTimeout(r, 100));
    const meCalls = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith("/api/me"));
    expect(meCalls).toHaveLength(1);
  });

  it("does not flash hardcoded OAuth providers while discovery is pending", async () => {
    window.history.replaceState(null, "", "#/");
    let resolveProviders!: (response: Response) => void;
    const providersPending = new Promise<Response>((resolve) => {
      resolveProviders = resolve;
    });
    start(null, {
      fetch: async (url: string) =>
        url.endsWith("/providers") ? providersPending : new Response(null, { status: 401 }),
    });
    await screen.findByText("Sign in to Duck Bot");
    expect(screen.queryByText("Google")).toBeNull();
    expect(screen.queryByText("GitHub")).toBeNull();
    resolveProviders(Response.json(["github"]));
    await screen.findByText("GitHub");
    expect(screen.queryByText("Google")).toBeNull();
  });

  it("clears the stored token when recovering from an expired session", async () => {
    window.history.replaceState(null, "", "#/");
    const { clearToken, fetchSpy } = start("expired");
    await screen.findByText("Sign in to continue");
    fireEvent.click(screen.getByText("Sign in"));
    await screen.findByText("GitHub");
    expect(clearToken).toHaveBeenCalledOnce();
    const meCalls = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith("/api/me"));
    expect(meCalls.length).toBeGreaterThanOrEqual(2);
    const lastHeaders = new Headers(meCalls[meCalls.length - 1]?.[1]?.headers);
    expect(lastHeaders.get("authorization")).toBeNull();
  });

  it("rejects a callback with a wrong state", async () => {
    window.history.replaceState(null, "", "#/sign-in");
    const { fetchSpy, openExternal, send } = start(null);
    fireEvent.click(await screen.findByText("GitHub"));
    await waitFor(() => expect(openExternal).toHaveBeenCalledOnce());
    send(`duckbot://auth/callback?code=${"a".repeat(43)}&state=wrong-state`);
    await screen.findByText("Sign-in link expired");
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/exchange"))).toBe(false);
  });

  it.each([
    [401, "Sign-in link expired"],
    [503, "Service error"],
  ])("shows the cause when the server answers %s to the callback", async (status, title) => {
    window.history.replaceState(null, "", "#/sign-in");
    const { openExternal, send } = start(null, {
      fetch: async (url) => {
        if (url.endsWith("/providers")) return Response.json(["github"]);
        return new Response(null, { status: url.includes("/exchange") ? status : 401 });
      },
    });
    fireEvent.click(await screen.findByText("GitHub"));
    await waitFor(() => expect(openExternal).toHaveBeenCalledOnce());
    const state = new URL(openExternal.mock.calls[0]![0]).searchParams.get("state");
    send(`duckbot://auth/callback?code=${"a".repeat(43)}&state=${state}`);
    await screen.findByText(title);
  });

  it("keeps the form and the email after a wrong password", async () => {
    window.history.replaceState(null, "", "#/sign-in");
    const { container } = start(null);
    await fillAndSignIn(container);
    await screen.findByText("Incorrect email or password. Try again.");
    expect(container.querySelector<HTMLInputElement>("input[type=email]")!.value).toBe("alex@example.com");
  });

  it("prevents default file navigation on window dragover and drop", async () => {
    window.history.replaceState(null, "", "#/");
    const { unmount } = start(null);
    await screen.findByText("GitHub");

    const dragover = new Event("dragover", { cancelable: true });
    window.dispatchEvent(dragover);
    expect(dragover.defaultPrevented).toBe(true);

    const drop = new Event("drop", { cancelable: true });
    window.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);

    unmount();

    const afterUnmount = new Event("drop", { cancelable: true });
    window.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
  });
});

async function fillAndSignIn(container: HTMLElement) {
  const button = await screen.findByRole("button", { name: "Sign in" });
  const fill = (type: string, value: string) =>
    fireEvent.change(container.querySelector(`input[type=${type}]`)!, { target: { value } });
  fill("email", "alex@example.com");
  fill("password", "password-1");
  fireEvent.click(button);
}

describe("Desktop recovery", () => {
  it("gives each state its own text and one action", () => {
    const states: RecoveryState[] = ["startup", "keychain", "offline", "server", "expired", "cancelled", "session"];
    const texts = states.map((state) => {
      const { container, unmount } = render(<Recovery state={state} retry={() => {}} />);
      expect(screen.getAllByRole("button")).toHaveLength(1);
      const text = container.querySelector('[data-slot="empty-header"]')!.textContent;
      unmount();
      return text;
    });
    expect(new Set(texts).size).toBe(states.length);
  });

  it("shows a service error, and opens sign-in when the service answers again", async () => {
    window.history.replaceState(null, "", "#/sign-in");
    let status = 503;
    start(null, {
      fetch: async (url) => (url.endsWith("/providers") ? Response.json([]) : new Response(null, { status })),
    });
    const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 15_000 });
    expect(screen.getByText("Service error")).toBeTruthy();
    status = 401;
    fireEvent.click(retry);
    await screen.findByText("Sign in to Duck Bot");
  }, 20_000);
});

describe("Desktop error routes", () => {
  it.each([
    ["/unknown/path", "404", "Page not found"],
    ["/500", "500", "Something went wrong"],
  ])("shows recovery at %s and returns to sign-in for guests", async (path, code, title) => {
    window.history.replaceState(null, "", "#" + path);
    start(null);
    await screen.findByRole("heading", { name: new RegExp(code + ".*" + title) });
    fireEvent.click(screen.getByRole("button", { name: "Go home" }));
    await screen.findByText("GitHub");
  });
});

it("checks a failed service one time for each Try again", async () => {
  window.history.replaceState(null, "", "#/desk");
  let checks = 0;
  let answer!: (response: Response) => void;
  start("token", {
    fetch: (url) => {
      if (!url.endsWith("/api/me")) return Promise.resolve(Response.json([]));
      checks += 1;
      if (checks === 1) return Promise.resolve(new Response(null, { status: 503 }));
      return new Promise((resolve) => (answer = resolve));
    },
  });
  const button = await screen.findByRole("button", { name: "Try again" });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(checks).toBe(1);
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByRole("status", { name: "Loading" });
  expect(checks).toBe(2);
  await act(async () => answer(new Response(null, { status: 503 })));
  await screen.findByRole("button", { name: "Try again" });
  expect(checks).toBe(2);
});

describe("the start of Desktop", () => {
  const NOW = "2026-12-11T09:00:00.000Z";
  const bot = {
    id: "bot_1",
    slug: "chief-of-staff",
    name: "Chief of Staff",
    role: "chief-of-staff",
    description: "",
    status: "active",
    createdAt: NOW,
  };
  const group = {
    id: "grp_1",
    name: "Launch team",
    members: [],
    leadBotId: null,
    responderMode: "lead",
    roundLimit: 6,
    archived: false,
    createdAt: NOW,
  };
  const lastConversation = (user: string) => `duckbot.draft.user.${user}.last-conversation`;

  /** One start at `hash`. The server knows one User for each token. */
  function startAt(hash: string, token: string | null) {
    window.history.replaceState(null, "", hash);
    const hashes: string[] = [];
    let current = token;
    const user = () => ({
      id: current,
      name: "Alex Adams",
      email: `${current}@example.com`,
      timezone: "UTC",
      createdAt: NOW,
    });
    const app = start(token, {
      fetch: async (url, init) => {
        hashes.push(window.location.hash);
        const { pathname } = new URL(url);
        if (pathname.endsWith("/providers")) return Response.json([]);
        if (pathname === "/api/auth/sign-in/email") {
          current = (JSON.parse(init!.body as string) as { email: string }).email.split("@")[0]!;
          return Response.json({}, { headers: { "set-auth-token": current } });
        }
        if (pathname === "/api/auth/sign-out") {
          current = null;
          return Response.json({ success: true });
        }
        if (!current) return new Response(null, { status: 401 });
        if (pathname === "/api/me") return Response.json({ user: user(), bots: [bot], hasModelKey: true });
        if (pathname === "/api/bots") return Response.json([bot]);
        if (pathname === "/api/groups") return Response.json(current === "alex" ? [group] : []);
        if (pathname === "/api/channels" || pathname === "/api/conversations") return Response.json([]);
        return new Response(null, { status: 404 });
      },
    });
    return {
      ...app,
      hashes,
      async signIn(name: string) {
        await screen.findByRole("button", { name: "Sign in" });
        const fill = (type: string, value: string) =>
          fireEvent.change(app.container.querySelector(`input[type=${type}]`)!, { target: { value } });
        fill("email", `${name}@example.com`);
        fill("password", "password-1");
        fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
      },
    };
  }
  const opens = (hash: string) => waitFor(() => expect(window.location.hash).toBe(hash));

  afterEach(() => localStorage.clear());

  it("opens the last conversation, and the Chief of Staff without one", async () => {
    localStorage.setItem(lastConversation("alex"), "/groups/grp_1");
    const app = startAt("#/", "alex");
    await opens("#/groups/grp_1");
    expect(app.hashes).not.toContain("#/chat/chief-of-staff");
    app.unmount();
    localStorage.clear();
    startAt("#/", "alex");
    await opens("#/chat/chief-of-staff");
  });

  it("opens the last conversation of the User who signs in", async () => {
    localStorage.setItem(lastConversation("alex"), "/groups/grp_1");
    const sam = startAt("#/", null);
    await sam.signIn("sam");
    await opens("#/chat/chief-of-staff");
    sam.unmount();
    const alex = startAt("#/", null);
    await alex.signIn("alex");
    await opens("#/groups/grp_1");
  });

  it("keeps no address of the User who signed out", async () => {
    const app = startAt("#/tasks", "alex");
    fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Log out" }));
    await opens("#/sign-in");
    await app.signIn("sam");
    await opens("#/chat/chief-of-staff");
  });

  it("opens the page of the redirect after sign-in", async () => {
    localStorage.setItem(lastConversation("alex"), "/groups/grp_1");
    const app = startAt("#/tasks", null);
    await opens("#/sign-in?redirect=%2Ftasks");
    await app.signIn("alex");
    await screen.findByRole("heading", { name: "Tasks" });
    expect(window.location.hash).toBe("#/tasks");
  });

  it("keeps the Desk filter and the hash of the link through sign-in", async () => {
    const app = startAt("#/desk?type=usage-warning#top", null);
    await opens(`#/sign-in?redirect=${encodeURIComponent("/desk?type=usage-warning#top")}`);
    await app.signIn("alex");
    await screen.findByRole("button", { name: "Remove filter: Usage" });
    expect(window.location.hash).toBe("#/desk?type=usage-warning#top");
  });
});

it.each(["Macintosh", "Linux", "Windows"])("offers only supported server choices on %s", async (os) => {
  const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (" + os + ")");
  try {
    start(null);
    await screen.findByRole("button", { name: "Sign in" });
    expect(!!screen.queryByText("Use your own server")).toBe(os !== "Windows");
  } finally {
    agent.mockRestore();
  }
});
