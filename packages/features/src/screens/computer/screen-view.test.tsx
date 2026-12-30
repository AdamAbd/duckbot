// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ScreenRequest } from "@duckbot/domain";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient, stubDom } from "../settings/test-utils";
import { ScreenView } from "./screen-view";

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps the last picture during an outage, resumes View only and disconnects in the background", async () => {
  vi.useFakeTimers();
  const calls: ScreenRequest[] = [];
  let frames = 0;
  let disconnects = 0;
  const client = fakeClient({
    getBotSettings: async () => ({ execution: "computer" }),
    getComputers: async () => ({
      computer: { computer: { id: "c", name: "Studio" }, capabilities: { screenView: true } },
    }),
    screen: async (input: ScreenRequest) => {
      calls.push(input);
      if (input.action === "disconnect" && disconnects++ === 0) throw new TypeError("lost packet");
      if (input.action === "issue") return { kind: "grant", key: "grant" };
      if (input.action === "frame" && frames++ === 0) throw new TypeError("offline");
      return { kind: "picture", picture: "data:image/svg+xml," + frames, key: "session", remaining: 900000 };
    },
  });
  await act(async () => {
    render(
      <Providers client={client}>
        <NavigationProvider
          value={{
            pathname: "/chat/chief-of-staff",
            hash: "",
            search: { view: "screen" },
            navigate: vi.fn(),
            back: vi.fn(),
          }}
        >
          <ScreenView bot="chief-of-staff" />
        </NavigationProvider>
      </Providers>,
    );
  });
  expect(screen.getByText("Connected")).toBeTruthy();
  expect(screen.getByText("Studio")).toBeTruthy();
  expect(screen.getByText(/View only · 15:00/)).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.getByText(/Connecting again… You see an older picture/)).toBeTruthy();
  expect(screen.getByAltText("Computer screen").getAttribute("src")).toBe("data:image/svg+xml,0");
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.getByText("Connected")).toBeTruthy();
  expect(screen.getByAltText("Computer screen").getAttribute("src")).toBe("data:image/svg+xml,2");
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(screen.queryByAltText("Computer screen")).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(calls.map((c) => c.action)).toEqual(["issue", "connect", "frame", "frame", "disconnect", "disconnect"]);
  expect(calls.every((c) => c.mode === "view")).toBe(true);
});
it("never opens a replacement target if the Bot assignment changed after selection", async () => {
  const open = vi.fn();
  const client = fakeClient({
    getBotSettings: async () => ({ execution: "computer" }),
    getComputers: async () => ({
      computer: { computer: { id: "replacement", name: "Wrong" }, capabilities: { screenView: true } },
    }),
    screen: open,
  });
  await act(async () => {
    render(
      <Providers client={client}>
        <NavigationProvider
          value={{
            pathname: "/chat/chief-of-staff",
            hash: "",
            search: { view: "screen", target: "selected" },
            navigate: vi.fn(),
            back: vi.fn(),
          }}
        >
          <ScreenView bot="chief-of-staff" />
        </NavigationProvider>
      </Providers>,
    );
  });
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByText("Session ended")).toBeTruthy();
});

it("drops control on frame loss and reconnects with a fresh View only grant", async () => {
  vi.useFakeTimers();
  const actions: string[] = [];
  let sessions = 0;
  const client = fakeClient({
    getBotSettings: async () => ({ execution: "computer" }),
    getComputers: async () => ({
      computer: { computer: { id: "c", name: "Studio" }, capabilities: { screenView: true, screenInput: true } },
    }),
    screen: async (input: ScreenRequest) => {
      actions.push(input.action);
      if (input.action === "issue") return { kind: "grant", key: "grant" };
      if (input.action === "disconnect") return { kind: "ended" };
      if (input.action === "frame") throw new TypeError("offline");
      sessions++;
      return {
        kind: "picture",
        picture: "data:image/svg+xml,frame",
        key: "session-" + sessions,
        remaining: 900000,
        control: sessions === 1 ? { kind: "idle", id: "old", seconds: 30 } : { kind: "view" },
      };
    },
  });
  await act(async () => {
    render(
      <Providers client={client}>
        <NavigationProvider
          value={{
            pathname: "/chat/chief-of-staff",
            hash: "",
            search: { view: "screen" },
            navigate: vi.fn(),
            back: vi.fn(),
          }}
        >
          <ScreenView bot="chief-of-staff" />
        </NavigationProvider>
      </Providers>,
    );
  });
  expect(screen.getByText("Still there? Control ends in 30 seconds")).toBeTruthy();
  expect(screen.getByText("Keep control")).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.queryByText("Give back")).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.getByText("Take control")).toBeTruthy();
  expect(actions).toEqual(["issue", "connect", "frame", "disconnect", "issue", "connect"]);
});

it.each(["view", "other"])("closes a %s confirmation if a frame identifies a new controller", async (initial) => {
  vi.useFakeTimers();
  const requests: ScreenRequest[] = [];
  const client = fakeClient({
    getBotSettings: async () => ({ execution: "computer" }),
    getComputers: async () => ({
      computer: { computer: { id: "c", name: "Studio" }, capabilities: { screenView: true, screenInput: true } },
    }),
    screen: async (input: ScreenRequest) => {
      requests.push(input);
      if (input.action === "issue") return { kind: "grant", key: "grant" };
      return {
        kind: "picture",
        picture: "data:image/svg+xml,frame",
        key: "session",
        remaining: 900000,
        control:
          input.action === "frame"
            ? { kind: "other", id: "new", device: "Browser" }
            : initial === "view"
              ? { kind: "view" }
              : { kind: "other", id: "original", device: "Browser" },
      };
    },
  });
  await act(async () => {
    render(
      <Providers client={client}>
        <NavigationProvider
          value={{
            pathname: "/chat/chief-of-staff",
            hash: "",
            search: { view: "screen" },
            navigate: vi.fn(),
            back: vi.fn(),
          }}
        >
          <ScreenView bot="chief-of-staff" />
        </NavigationProvider>
      </Providers>,
    );
  });
  await act(async () => screen.getByText(initial === "view" ? "Take control" : "Use it here").click());
  expect(screen.getByText("Take control?")).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(1900));
  expect(screen.queryByText("Take control?")).toBeNull();
  expect(screen.getByText("Use it here")).toBeTruthy();
  expect(requests.every((request) => request.mode === "view")).toBe(true);
});
