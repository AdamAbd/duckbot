// @vitest-environment jsdom
import { ACCOUNT_STOPPED, ApiError, CONFIRM_SIGN_IN, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import type { DataDownload } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot, type FeaturesConfig } from "../../../app/config";
import { NavigationProvider } from "../../../navigation";
import { RegistryOutlet } from "../../../routes";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(async () => {
  // Toasts are global. Close them while the Toaster is there, and wait for its timer.
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
  vi.useRealTimers();
});

const ACCOUNT = "/desk?settings=account";
const DIALOG = `${ACCOUNT}&data=delete`;
const FINAL = "2099-12-31T12:00:00.000Z";
const ASK = { name: "Delete your account?" };
const LAST = { name: "Delete on 31 December?" };

function server() {
  const state = {
    available: true,
    old: false,
    file: { status: "none" } as DataDownload,
    me: undefined as ApiError | undefined,
  };
  const recent = () => {
    if (state.old) throw new ApiError(403, "forbidden", "Confirm it's you first.", { reason: CONFIRM_SIGN_IN });
  };
  return {
    state,
    methods: {
      me: vi.fn(async () => {
        if (state.me) throw state.me;
        return { user: USER, bots: [BOT], hasModelKey: true, canDeleteAccount: state.available };
      }),
      getAccountDeletion: vi.fn(async () => ({ bots: 6, secrets: 3, finalDate: FINAL })),
      getDataDownload: async () => state.file,
      deleteAccount: vi.fn(async (_email: string) => {
        recent();
        return { finalDate: FINAL };
      }),
      checkSignIn: vi.fn(async () => {
        recent();
        return { ok: true };
      }),
      confirmPassword: async () => {
        state.old = false;
        return { ok: true };
      },
    },
  };
}
const SignIn = () => (
  <NavigationProvider value={{ pathname: "/sign-in", search: {}, hash: "", navigate: () => {}, back: () => {} }}>
    <RegistryOutlet />
  </NavigationProvider>
);
type Server = ReturnType<typeof server>;
function open(
  { methods }: Server,
  { path = DIALOG, storage = fakeStorage(), signIn, ...config }: FeaturesConfig & { path?: string; signIn?: true } = {},
) {
  const href = { current: "" };
  render(
    <Providers
      client={fakeClient({
        listAccounts: async () => [{ id: "a", providerId: "credential", accountId: "1" }],
        listAgents: async () => [],
        listDevices: async () => [],
        listVendors: async () => [],
        listMcpServers: async () => [],
        listApps: async () => ({ configured: false, catalog: [], connections: [] }),
        getEmailSettings: async () => ({ configured: false }),
        getPasswordReset: async () => ({ available: false }),
        ...methods,
      })}
    >
      <PlatformProvider platform={createBrowserPlatform()}>
        <MemoryNavigation initial={path} hrefRef={href}>
          <FeaturesRoot config={{ ...config, storage }}>{signIn ? <SignIn /> : <SettingsHost />}</FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return { href, storage };
}
const dialog = async (options: { name: string }) => {
  const role = options.name === LAST.name ? "alertdialog" : "dialog";
  return within(await screen.findByRole(role, options));
};
const press = async (options: { name: string }, name: string) =>
  fireEvent.click((await dialog(options)).getByRole("button", { name }));
const type = async (email: string) =>
  fireEvent.change((await dialog(LAST)).getByLabelText("Type your email to confirm"), { target: { value: email } });

it("shows the row of today when the server does not have it", async () => {
  const s = server();
  s.state.available = false;
  open(s);
  expect(await screen.findByText("Removes all your Bots and data. Not available yet.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(true);
  // Also with the address of the dialog.
  expect(screen.queryByRole("dialog", ASK)).toBeNull();
  expect(s.methods.getAccountDeletion).not.toHaveBeenCalled();
});

it("says what goes away, then asks for the email, and shows the date on the sign-in page", async () => {
  const s = server();
  const { href, storage } = open(s, { path: ACCOUNT });
  fireEvent.click(await screen.findByRole("button", { name: /Delete account/ }));
  const first = await dialog(ASK);
  for (const text of [
    "You have 7 days to change your mind.",
    "6 Bots with their chats and Memory",
    "Tasks, Routines and files",
    "3 Secrets",
    "Emails, code and files that Bots made in your apps and on your computers stay.",
  ])
    expect(await first.findByText(text)).toBeTruthy();
  expect(first.queryByText(/Your file isn’t ready/)).toBeNull();
  await press(ASK, "Continue");
  expect(
    (await dialog(LAST)).getByText(
      "Your Bots stop and your devices are logged out now. Sign in before that date to keep your account.",
    ),
  ).toBeTruthy();
  const button = (await dialog(LAST)).getByRole("button", { name: "Delete account" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  await type("alex@example.com");
  fireEvent.click(button);
  await waitFor(() => expect(href.current).toBe("/sign-in"));
  expect(s.methods.deleteAccount).toHaveBeenCalledExactlyOnceWith("alex@example.com");
  cleanup();

  const guest = server();
  guest.state.me = new ApiError(401, "unauthorized", "Signed out");
  open(guest, { path: "/sign-in", signIn: true, storage });
  expect(await screen.findByText("Deletion is set for 31 December")).toBeTruthy();
  expect(screen.getByText("Sign in before then to keep it.")).toBeTruthy();
});

it("locks the button while the server works, and `Cancel` changes nothing before", async () => {
  const s = server();
  let answer: (result: { finalDate: string }) => void = () => {};
  s.methods.deleteAccount.mockImplementation(() => new Promise((done) => (answer = done)));
  const { href } = open(s);
  await press(ASK, "Continue");
  await type("alex@example.com");
  await press(LAST, "Cancel");
  await waitFor(() => expect(href.current).toBe(ACCOUNT));
  expect(s.methods.deleteAccount).not.toHaveBeenCalled();

  cleanup();
  open(s);
  await press(ASK, "Continue");
  await type("alex@example.com");
  await press(LAST, "Delete account");
  const busy = await (await dialog(LAST)).findByRole("button", { name: /Deleting…/ });
  fireEvent.click(busy);
  fireEvent.keyDown((await dialog(LAST)).getByLabelText("Type your email to confirm"), { key: "Enter" });
  expect(((await dialog(LAST)).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);
  expect(s.methods.deleteAccount).toHaveBeenCalledTimes(1);
  await act(async () => answer({ finalDate: FINAL }));
});

it("shows the refusal of the server at the field, and the User can try again", async () => {
  const s = server();
  s.methods.deleteAccount.mockRejectedValueOnce(
    new ApiError(400, "bad_request", "This is not the email of your account."),
  );
  const { href } = open(s);
  await press(ASK, "Continue");
  await type("sam@example.com");
  await press(LAST, "Delete account");
  expect(await (await dialog(LAST)).findByText("This is not the email of your account.")).toBeTruthy();
  expect(href.current).toBe(DIALOG);
  await type("alex@example.com");
  await press(LAST, "Delete account");
  await waitFor(() => expect(href.current).toBe("/sign-in"));
});

it("asks `Confirm it's you` before the second step", async () => {
  const s = server();
  s.state.old = true;
  open(s);
  await press(ASK, "Continue");
  const confirm = await dialog({ name: "Confirm it's you" });
  expect(screen.queryByRole("alertdialog", LAST)).toBeNull();
  fireEvent.change(confirm.getByLabelText("Password"), { target: { value: "password-1" } });
  fireEvent.click(confirm.getByRole("button", { name: "Continue" }));
  expect(await dialog(LAST)).toBeTruthy();
  expect(s.methods.deleteAccount).not.toHaveBeenCalled();
});

it("opens the second step after the return from a provider, without the email", async () => {
  const storage = fakeStorage();
  storage.set("duckbot.confirmIdentity", JSON.stringify({ action: "delete", at: Date.now() }));
  const s = server();
  open(s, { path: `${DIALOG}&confirmed=google`, storage });
  expect(((await dialog(LAST)).getByLabelText("Type your email to confirm") as HTMLInputElement).value).toBe("");
  expect(s.methods.deleteAccount).not.toHaveBeenCalled();
});

it("tells the User to wait for a file that is not ready, and `Download first` opens it", async () => {
  const s = server();
  s.state.file = { status: "preparing", id: "dl_1", progress: 40 };
  const { href } = open(s);
  expect(await (await dialog(ASK)).findByText(/Your file isn’t ready yet. Wait for it/)).toBeTruthy();
  await press(ASK, "Download first");
  await waitFor(() => expect(href.current).toBe(`${ACCOUNT}&data=download`));
  expect(await screen.findByRole("dialog", { name: "Preparing your file" })).toBeTruthy();
});

it("tells the date of the server to a User who signed in again, and forgets an old date", async () => {
  const s = server();
  s.state.me = new ApiError(403, "forbidden", "This account will be deleted.", {
    reason: ACCOUNT_STOPPED,
    finalDate: FINAL,
  });
  open(s, { path: "/sign-in", signIn: true });
  expect(await screen.findByText("Deletion is set for 31 December")).toBeTruthy();
  // The page must not load the session again: the guard would remove the page and open it again, without an end.
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(s.methods.me).toHaveBeenCalledTimes(1);
  act(() => void toast.dismiss());
  cleanup();

  // A date in the past, and a date of a different account.
  const storage = fakeStorage();
  storage.set("duckbot.accountDeletion", "2020-01-01T00:00:00.000Z");
  const guest = server();
  guest.state.me = new ApiError(401, "unauthorized", "Signed out");
  open(guest, { path: "/sign-in", signIn: true, storage });
  await screen.findByLabelText("Email");
  expect(screen.queryByText(/Deletion is set/)).toBeNull();
  cleanup();
  storage.set("duckbot.accountDeletion", FINAL);
  open(server(), { path: ACCOUNT, storage });
  await waitFor(() => expect(storage.get("duckbot.accountDeletion")).toBeFalsy());
});
