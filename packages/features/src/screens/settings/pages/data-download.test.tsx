// @vitest-environment jsdom
import { ApiError, CONFIRM_SIGN_IN, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { DataDownload } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot, type FeaturesConfig } from "../../../app/config";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";

beforeAll(stubDom);
/** Addresses that the browser saved. */
const saved: string[] = [];
beforeEach(() => {
  saved.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.getAttribute("href")!);
  });
});
afterEach(async () => {
  // Toasts are global. Close them while the Toaster is there, and wait for its timer.
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
  vi.restoreAllMocks();
});

const ACCOUNT = "/desk?settings=account";
const DIALOG = `${ACCOUNT}&data=download`;
const READY = { status: "ready", id: "dl_1", size: 10, expiresAt: "2027-01-05T12:00:00.000Z" } as const;
const PREPARING = { status: "preparing", id: "dl_1", progress: 40 } as const;

function server(first: DataDownload = { status: "none" }) {
  const state = { now: first, old: false, offline: false };
  const recent = () => {
    if (state.offline) throw new TypeError("Failed to fetch");
    if (state.old) throw new ApiError(403, "forbidden", "Confirm it's you first.", { reason: CONFIRM_SIGN_IN });
  };
  return {
    state,
    methods: {
      getDataDownload: vi.fn(async () => {
        if (state.offline) throw new TypeError("Failed to fetch");
        return state.now;
      }),
      startDataDownload: vi.fn(async () => {
        recent();
        return (state.now = { ...PREPARING, progress: 0 });
      }),
      stopDataDownload: vi.fn(async () => (state.now = { status: "none" })),
      dataDownloadUrl: (id: string) => `/file?id=${id}`,
      checkSignIn: vi.fn(async () => {
        recent();
        return { ok: true };
      }),
      confirmPassword: vi.fn(async () => {
        state.old = false;
        return { ok: true };
      }),
    },
  };
}
function open(
  { methods }: ReturnType<typeof server>,
  { path = DIALOG, storage = fakeStorage(), ...config }: FeaturesConfig & { path?: string } = {},
) {
  const href = { current: "" };
  const { unmount } = render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
        listAccounts: async () => [{ id: "a", providerId: "credential", accountId: "1" }],
        listAgents: async () => [],
        listDevices: async () => [],
        listVendors: async () => [],
        listMcpServers: async () => [],
        listApps: async () => ({ configured: false, catalog: [], connections: [] }),
        getEmailSettings: async () => ({ configured: false }),
        ...methods,
      })}
    >
      <PlatformProvider platform={createBrowserPlatform()}>
        <MemoryNavigation initial={path} hrefRef={href}>
          <FeaturesRoot config={{ ...config, storage }}>
            <SettingsHost />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return { href, unmount };
}
const pressIn = async (dialog: string, name: string) =>
  // `Close` is also the name of the × in the corner.
  fireEvent.click(within(await screen.findByRole("dialog", { name: dialog })).getAllByRole("button", { name })[0]!);
/** The app comes back to the front, which reads the state again. */
const focus = () =>
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

it("says what is in the file, prepares it, and tells the result in one Toast", async () => {
  const s = server();
  const { href } = open(s, { path: ACCOUNT });
  fireEvent.click(await screen.findByRole("button", { name: /Download your data/ }));
  const dialog = within(await screen.findByRole("dialog", { name: "Download your data" }));
  for (const text of [
    "You get one ZIP file.",
    "Chats and files",
    "Memory",
    "Tasks and Routines",
    "Secrets are never in the file.",
  ])
    expect(await dialog.findByText(text)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Prepare file" }));
  const work = within(await screen.findByRole("dialog", { name: "Preparing your file" }));
  expect(work.getByText("You can close this. We tell you in Desk when it’s ready.")).toBeTruthy();
  expect(work.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");

  s.state.now = READY;
  focus();
  expect(await screen.findByText("Your file is ready")).toBeTruthy();
  expect(screen.getByText("You can download it for 7 days.")).toBeTruthy();
  // The dialog closes, so that no new button comes below the pointer.
  await waitFor(() => expect(href.current).toBe(ACCOUNT));
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await waitFor(() => expect(saved).toEqual(["/file?id=dl_1"]));
  focus();
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(screen.queryByText("You can download it for 7 days.")).toBeNull();
});

it("tells the result one time after the User closed the app", async () => {
  const s = server();
  const storage = fakeStorage();
  const first = open(s, { storage });
  await screen.findByText("Chats and files");
  await pressIn("Download your data", "Prepare file");
  await pressIn("Preparing your file", "Close");
  await waitFor(() => expect(first.href.current).toBe(ACCOUNT));
  first.unmount();

  s.state.now = READY;
  const again = open(s, { storage, path: "/desk" });
  expect(await screen.findByText("Your file is ready")).toBeTruthy();
  again.unmount();
  act(() => void toast.dismiss());
  s.methods.getDataDownload.mockClear();
  open(s, { storage, path: "/desk" });
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(screen.queryByText("Your file is ready")).toBeNull();
  // Without a download, the app start sends no request for it.
  expect(s.methods.getDataDownload).not.toHaveBeenCalled();
});

it("stops the work and closes", async () => {
  const s = server(PREPARING);
  const { href } = open(s);
  expect((await screen.findByRole("progressbar")).getAttribute("aria-valuenow")).toBe("40");
  await pressIn("Preparing your file", "Stop");
  await waitFor(() => expect(href.current).toBe(ACCOUNT));
  expect(s.methods.stopDataDownload).toHaveBeenCalledExactlyOnceWith("dl_1");
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(screen.queryByText("Could not prepare your file")).toBeNull();
});

it("tells a failure and offers to try again", async () => {
  const s = server(PREPARING);
  const { href } = open(s);
  await screen.findByRole("progressbar");
  s.state.now = { status: "failed", id: "dl_1" };
  focus();
  expect(await screen.findByText("Could not prepare your file")).toBeTruthy();
  await waitFor(() => expect(href.current).toBe(ACCOUNT));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The last file could not be prepared. Try again.")).toBeTruthy();
  await pressIn("Download your data", "Prepare file");
  expect(await screen.findByRole("dialog", { name: "Preparing your file" })).toBeTruthy();
});

it("asks `Confirm it's you` for an old sign-in, for the request and for the download", async () => {
  const s = server();
  s.state.old = true;
  open(s);
  await screen.findByText("Chats and files");
  await pressIn("Download your data", "Prepare file");
  const confirm = async () => {
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "password-1" } });
    await pressIn("Confirm it's you", "Continue");
  };
  await confirm();
  expect(await screen.findByRole("dialog", { name: "Preparing your file" })).toBeTruthy();
  expect(s.methods.startDataDownload).toHaveBeenCalledTimes(2);

  cleanup();
  const ready = server(READY);
  ready.state.old = true;
  open(ready);
  expect(await screen.findByText("You can download it until 5 January.")).toBeTruthy();
  await pressIn("Your file is ready", "Download");
  await screen.findByLabelText("Password");
  expect(saved).toEqual([]);
  await confirm();
  await waitFor(() => expect(saved).toEqual(["/file?id=dl_1"]));
});

it("continues after the return from the provider", async () => {
  const s = server();
  const values = new Map([["duckbot.confirmIdentity", JSON.stringify({ action: "prepare", at: Date.now() })]]);
  const { href } = open(s, { path: `${DIALOG}&confirmed=github`, storage: fakeStorage(values) });
  expect(await screen.findByRole("dialog", { name: "Preparing your file" })).toBeTruthy();
  expect(s.methods.startDataDownload).toHaveBeenCalledOnce();
  expect(href.current).toBe(DIALOG);
});

it("opens the web app for the file in Desktop and mobile, which cannot save a large file", async () => {
  const openWebAccount = vi.fn(async () => {});
  open(server(READY), { openWebAccount });
  await screen.findByText("You can download it until 5 January.");
  await pressIn("Your file is ready", "Download on web");
  await waitFor(() => expect(openWebAccount).toHaveBeenCalledExactlyOnceWith("download"));
  expect(saved).toEqual([]);
});

it("keeps the dialog after a failed request, and loads again without a network", async () => {
  const s = server();
  open(s);
  await screen.findByText("Chats and files");
  s.state.offline = true;
  await pressIn("Download your data", "Prepare file");
  expect(await screen.findByText("Check your connection. Then try again.")).toBeTruthy();
  expect(screen.getByText("Chats and files")).toBeTruthy();

  cleanup();
  open(s);
  expect(await screen.findByText("Couldn't load it. Check your connection.")).toBeTruthy();
  s.state.offline = false;
  await pressIn("Download your data", "Try again");
  expect(await screen.findByText("Chats and files")).toBeTruthy();
});
