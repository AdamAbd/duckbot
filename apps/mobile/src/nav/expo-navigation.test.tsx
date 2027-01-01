// @vitest-environment jsdom
import type { LeaveGuard, Navigation } from "@duckbot/features";
import { act, useEffect, useState, type ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { ExpoNavigation } from "./expo-navigation";

const phone = vi.hoisted(() => ({
  params: {} as Record<string, string | undefined>,
  changed: () => {},
  back: (): boolean => false,
  setOptions: vi.fn(),
  push: vi.fn(),
  goBack: vi.fn(),
  nav: null as unknown as Navigation,
}));

// The mobile app has its own version of React, so the test cannot use a hook of the package.
vi.mock("@duckbot/features", async (original) => ({
  ...(await original<typeof import("@duckbot/features")>()),
  NavigationProvider: ({ value, children }: { value: Navigation; children: ReactNode }) => {
    phone.nav = value;
    return children;
  },
}));
vi.mock("react-native", () => ({
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      phone.back = listener;
      return { remove() {} };
    },
  },
}));
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    router: {
      setParams: (patch: Record<string, string | undefined>) => {
        phone.params = { ...phone.params, ...patch };
        phone.changed();
      },
      push: phone.push,
      replace: vi.fn(),
      canGoBack: () => true,
      back: phone.goBack,
    },
    useNavigation: () => phone,
    useFocusEffect: react.useEffect,
    useIsFocused: () => true,
    useLocalSearchParams: () => {
      const [, draw] = react.useState(0);
      phone.changed = () => draw((n) => n + 1);
      return phone.params;
    },
  };
});

// The mobile app has no types for `react-dom`.
interface Root {
  render(node: ReactNode): void;
  unmount(): void;
}
const { createRoot } = await vi.importActual<{ createRoot: (element: Element) => Root }>("react-dom/client");

let root: Root;
beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => act(() => root.unmount()));

/** A page with text that is not saved. */
function Page({ ask }: { ask: LeaveGuard }) {
  const [typed, setTyped] = useState(false);
  const { guard } = phone.nav;
  useEffect(() => (typed ? guard?.(ask) : undefined), [typed, guard, ask]);
  return (
    <>
      <button onClick={() => setTyped(true)}>Type</button>
      <button onClick={() => phone.nav.navigate("/chat/chief-of-staff")}>Close</button>
      <button onClick={() => phone.nav.navigate("/desk")}>Desk</button>
      <button onClick={() => phone.nav.back()}>Back</button>
    </>
  );
}

function open(ask: LeaveGuard, params: typeof phone.params = { settings: "vault" }) {
  phone.params = params;
  phone.push.mockClear();
  phone.goBack.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("main")));
  act(() =>
    root.render(
      <ExpoNavigation pathname="/chat/chief-of-staff">
        <Page ask={ask} />
      </ExpoNavigation>,
    ),
  );
}
const search = () => JSON.stringify(phone.nav.search);
const press = (name: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLElement>("main:last-of-type button")]
      .find((b) => b.textContent === name)!
      .click(),
  );

it("asks before Android Back, a close, another page and Back when text is not saved", async () => {
  let answer = false;
  const ask = vi.fn<LeaveGuard>(async () => answer);
  open(ask);
  await press("Type");
  let handled = false;
  await act(async () => void (handled = phone.back()));
  // Duck Bot handles this Back: Android must not leave the screen.
  expect(handled).toBe(true);
  expect(ask).toHaveBeenLastCalledWith({ pathname: "/chat/chief-of-staff", search: {} });
  for (const name of ["Close", "Desk", "Back"]) await press(name);
  expect(ask).toHaveBeenCalledTimes(4);
  expect(search()).toBe('{"settings":"vault"}');
  expect(phone.push).not.toHaveBeenCalled();
  expect(phone.goBack).not.toHaveBeenCalled();

  answer = true;
  await act(async () => void phone.back());
  expect(search()).toBe("{}");
});

it("asks nothing when all text is saved", async () => {
  const ask = vi.fn<LeaveGuard>(async () => false);
  open(ask);
  act(() => void phone.back());
  expect(search()).toBe("{}");
  await press("Desk");
  expect(phone.push).toHaveBeenCalledWith("/desk");
  expect(ask).not.toHaveBeenCalled();
});

it.each([
  ["the search of Chats", { search: "1" }],
  ["Approvals on Desk", { type: "approval" }],
])("Android Back closes %s first, then goes to the previous page", async (_name, params) => {
  open(async () => true, params);
  let handled = false;
  act(() => void (handled = phone.back()));
  expect(handled).toBe(true);
  expect(search()).toBe("{}");
  // Android goes to the previous page when Duck Bot does not handle Back.
  act(() => void (handled = phone.back()));
  expect(handled).toBe(false);
});

it("Android Back from an item of a notification goes to the previous page", () => {
  open(async () => true, { item: "d1" });
  expect(phone.back()).toBe(false);
});

it("keeps the hash of an old link to Notifications, and forgets it when Settings closes", async () => {
  open(async () => true, { settings: "account", "#": "notifications" });
  expect(phone.nav.hash).toBe("notifications");
  expect(search()).toBe('{"settings":"account"}');
  await press("Close");
  expect([phone.nav.hash, search()]).toEqual(["", "{}"]);
  // After sign-in, the address of the link opens on another screen.
  act(() => phone.nav.navigate("/desk?settings=account#notifications"));
  expect(phone.push).toHaveBeenCalledWith("/desk?settings=account#notifications");
  act(() => phone.nav.navigate("/chat/chief-of-staff?settings=account#notifications"));
  expect(phone.nav.hash).toBe("notifications");
  act(() => void phone.back());
  expect([phone.nav.hash, search()]).toEqual(["", "{}"]);
});

it("restores portrait when the large Run output closes", () => {
  open(vi.fn());
  const close = phone.nav.enterLandscape?.();
  expect(phone.setOptions).toHaveBeenCalledWith({ orientation: "landscape" });
  close?.();
  expect(phone.setOptions).toHaveBeenLastCalledWith({ orientation: "portrait" });
});
