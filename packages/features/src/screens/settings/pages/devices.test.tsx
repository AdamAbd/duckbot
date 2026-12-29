// @vitest-environment jsdom
import { ApiError, CONFIRM_SIGN_IN, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { LoggedInDevice } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../../app/config";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";
import { deviceNames, lastUsed } from "./devices";

beforeAll(stubDom);
afterEach(async () => {
  // Toasts are global. Close them while the Toaster is there, and wait for its timer.
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
});

const DEVICES = "/desk?settings=account&show=devices";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const MINE = { id: "s_1", name: "MacBook Pro", app: "desktop", lastUsedAt: ago(0), current: true } as const;
const PIXEL = { id: "s_2", name: "Pixel 9", app: "android", lastUsedAt: ago(5), current: false } as const;
const CHROME = { id: "s_3", name: "Chrome on Windows", app: "web", lastUsedAt: ago(300), current: false } as const;

/** The server: a log out changes its list. */
function server(list: LoggedInDevice[] = [MINE, PIXEL, CHROME]) {
  const state = { list, old: false, offline: false };
  const change = (next: LoggedInDevice[]) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    if (state.old) throw new ApiError(403, "forbidden", "Confirm it's you first.", { reason: CONFIRM_SIGN_IN });
    state.list = next;
    return { ok: true as const };
  };
  return {
    state,
    methods: {
      listDevices: vi.fn(async () => state.list),
      logOutDevice: vi.fn(async (id: string) => change(state.list.filter((d) => d.id !== id))),
      logOutOtherDevices: vi.fn(async () => change(state.list.filter((d) => d.current))),
      checkSignIn: vi.fn(async () => change(state.list)),
      confirmPassword: vi.fn(async () => {
        state.old = false;
        return { ok: true };
      }),
    },
  };
}
function open(methods: Parameters<typeof fakeClient>[0], path = DEVICES, storage = fakeStorage()) {
  const href = { current: "" };
  render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
        listAccounts: async () => [{ id: "a", providerId: "credential", accountId: "1" }],
        ...methods,
      })}
    >
      <PlatformProvider platform={createBrowserPlatform()}>
        <MemoryNavigation initial={path} hrefRef={href}>
          <FeaturesRoot config={{ storage }}>
            <SettingsHost />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return href;
}
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const pressIn = async (dialog: string, name: string) =>
  fireEvent.click(within(await screen.findByRole("dialog", { name: dialog })).getByRole("button", { name }));

it("shows this device first, and the app and the last use of the others", async () => {
  open(server().methods);
  const mine = await screen.findByRole("group", { name: "This device" });
  expect(within(mine).getByText("MacBook Pro")).toBeTruthy();
  expect(within(mine).getByText("Desktop app")).toBeTruthy();
  const others = screen.getByRole("group", { name: "Other devices" });
  expect(within(others).getByText("Android app · 5 minutes ago")).toBeTruthy();
  expect(within(others).getByText(/^Web · /)).toBeTruthy();
  expect(screen.getByText("You don't know a device? Log it out, then change your password.")).toBeTruthy();
});

it("logs out one device without a question, and the others stay", async () => {
  const { methods } = server();
  open(methods);
  await press("Log out Pixel 9");
  await waitFor(() => expect(screen.queryByText("Pixel 9")).toBeNull());
  expect(methods.logOutDevice).toHaveBeenCalledExactlyOnceWith("s_2");
  expect(screen.getByText("Chrome on Windows")).toBeTruthy();
});

it("names the devices before it logs out all others", async () => {
  const { methods } = server();
  open(methods);
  await press("Log out all");
  expect(
    await screen.findByText("Pixel 9 and Chrome on Windows need a new sign-in. Your Bots keep working."),
  ).toBeTruthy();
  expect(methods.logOutOtherDevices).not.toHaveBeenCalled();
  await pressIn("Log out 2 devices?", "Log out");
  expect(await screen.findByText("You are not logged in on another device.")).toBeTruthy();
  expect(screen.getByText("MacBook Pro")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Log out all" })).toBeNull();
});

it("keeps the row after a failure, names the device in one Toast, and tries again", async () => {
  const { methods, state } = server();
  open(methods);
  await screen.findByText("Pixel 9");
  state.offline = true;
  await press("Log out Pixel 9");
  expect(await screen.findByText("Couldn't log out Pixel 9")).toBeTruthy();
  expect(screen.getByText("Check your connection.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Log out Pixel 9" })).toBeTruthy();
  state.offline = false;
  await press("Try again");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Log out Pixel 9" })).toBeNull());
});

it("opens the list with an old sign-in, and asks before a log out", async () => {
  const { methods, state } = server();
  state.old = true;
  open(methods);
  await press("Log out Pixel 9");
  const dialog = await screen.findByRole("dialog", { name: "Confirm it's you" });
  expect(state.list).toHaveLength(3);
  fireEvent.change(await within(dialog).findByLabelText("Password"), { target: { value: "correct-password" } });
  await pressIn("Confirm it's you", "Continue");
  await waitFor(() => expect(screen.queryByText("Pixel 9")).toBeNull());
  expect(methods.logOutDevice).toHaveBeenCalledTimes(2);
});

it("continues after the return from Google, one time", async () => {
  const { methods } = server();
  const saved = JSON.stringify({ action: "logout:s_2", at: Date.now() });
  const href = open(methods, `${DEVICES}&confirmed=1`, fakeStorage(new Map([["duckbot.confirmIdentity", saved]])));
  await waitFor(() => expect(methods.logOutDevice).toHaveBeenCalledExactlyOnceWith("s_2"));
  expect(href.current).toBe(DEVICES);
  cleanup();
  // An address that somebody else made does nothing.
  const other = server();
  open(other.methods, `${DEVICES}&confirmed=1`);
  await screen.findByText("Pixel 9");
  expect(other.methods.logOutDevice).not.toHaveBeenCalled();
});

it("writes the last use and the names", () => {
  const now = new Date(2026, 11, 29, 12, 0);
  const at = (...time: [number, number, number]) => lastUsed(new Date(2026, 11, ...time).toISOString(), now);
  expect([at(29, 11, 58), at(29, 11, 30), at(29, 11, 0), at(29, 8, 0), at(28, 23, 0), at(20, 9, 0)]).toEqual([
    "Just now",
    "30 minutes ago",
    "1 hour ago",
    "4 hours ago",
    "Yesterday",
    "9 days ago",
  ]);
  expect(deviceNames([PIXEL])).toBe("Pixel 9");
  expect(deviceNames([PIXEL, CHROME, PIXEL, CHROME])).toBe("Pixel 9, Chrome on Windows and 2 others");
});
