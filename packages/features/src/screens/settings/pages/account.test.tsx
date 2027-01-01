// @vitest-environment jsdom
import { ApiError, CONFIRM_SIGN_IN, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot, type FeaturesConfig } from "../../../app/config";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(async () => {
  // Toasts are global. Close them while the Toaster is there, and wait for its timer.
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
});

const ACCOUNT = "/desk?view=board&settings=account";
const SIGN_IN = `${ACCOUNT}&show=sign-in`;
const method = (providerId: string) => ({ id: `${providerId}-row`, providerId, accountId: "123456" });
const AGENT = {
  clientId: "agent_1",
  name: "Release helper",
  scopes: ["tasks:read", "tasks:write", "offline_access"],
  connectedAt: NOW,
};
const never = () => new Promise<never>(() => {});
const offline = async () => Promise.reject(new TypeError("Failed to fetch"));

function open(path: string, methods: Parameters<typeof fakeClient>[0] = {}, config: FeaturesConfig = {}) {
  const href = { current: "" };
  render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
        listAccounts: async () => [method("google"), method("credential")],
        checkSignIn: async () => ({ ok: true }),
        listAgents: async () => [AGENT],
        listDevices: async () => [
          { id: "s_1", name: "Chrome on Mac", app: "web", lastUsedAt: NOW, current: true },
          { id: "s_2", name: "Pixel 9", app: "android", lastUsedAt: NOW, current: false },
        ],
        listApps: async () => ({ configured: true, catalog: [], connections: [] }),
        listMcpServers: async () => [],
        listVendors: async () => [],
        getEmailSettings: async () => ({ configured: false }),
        accountLabel: async () => null,
        ...methods,
      })}
    >
      <PlatformProvider platform={createBrowserPlatform()}>
        <MemoryNavigation initial={path} hrefRef={href}>
          <FeaturesRoot config={{ storage: fakeStorage(), socialProviders: ["google", "github"], ...config }}>
            <SettingsHost />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return href;
}
const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });
const press = async (name: string | RegExp) => fireEvent.click(await button(name));
/** A menu of Base UI opens with a press of the mouse, or with the keyboard. */
const chooseUnlink = async (title: string) => {
  await press(`${title} options`);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Unlink" }));
};

describe("Account", () => {
  it("is a short list, and shows only rows for functions that exist", async () => {
    const href = open(ACCOUNT);
    expect(await screen.findByText("Google, email and password")).toBeTruthy();
    expect(await screen.findByText("Release helper")).toBeTruthy();
    expect(screen.getByText(USER.email)).toBeTruthy();
    expect(await screen.findByText("This device and 1 more")).toBeTruthy();
    const ways = await button(/^Ways to sign in/);
    expect(ways.querySelector('[data-slot="app-logo"]')).toBeTruthy();
    expect(ways.querySelector(".lucide-mail")).toBeTruthy();
    const devices = await button(/^Where you're logged in/);
    expect(devices.querySelector(".lucide-globe")).toBeTruthy();
    expect(devices.querySelector(".lucide-smartphone")).toBeTruthy();
    expect(within(await button(/^Agents with access/)).getByText("1")).toBeTruthy();
    expect(screen.getByText("Chats, Memory, Tasks and files")).toBeTruthy();
    expect((await button("Delete")).disabled).toBe(true);
    expect(screen.queryByText("Add a second way to sign in")).toBeNull();
    await press(/^Ways to sign in/);
    expect(href.current).toBe(SIGN_IN);
    expect(await screen.findByRole("dialog", { name: "Ways to sign in" })).toBeTruthy();
    await press("Back");
    expect(href.current).toBe(ACCOUNT);
    await press(/^Agents with access/);
    expect(href.current).toBe(`${ACCOUNT}&show=agents`);
    await press("Back");
    await press(/^Where you're logged in/);
    expect(href.current).toBe(`${ACCOUNT}&show=devices`);
  });

  it("waits only for the values", async () => {
    open(ACCOUNT, { listAccounts: never, listAgents: never, listDevices: never });
    expect(await screen.findByText(USER.name)).toBeTruthy();
    expect(screen.getAllByText("Loading…")).toHaveLength(3);
    for (const name of [
      /^Ways to sign in/,
      /^Where you're logged in/,
      /^Agents with access/,
      "Edit name and picture",
      "Log out",
    ])
      expect((await button(name)).disabled).toBe(false);
  });

  it("offers Try again and Log out when it does not load", async () => {
    const me = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    me.mockResolvedValue({ user: USER, bots: [BOT], hasModelKey: true });
    open(ACCOUNT, { me });
    expect(await screen.findByText("Couldn't load your account")).toBeTruthy();
    expect(screen.queryByText("Ways to sign in")).toBeNull();
    await press("Try again");
    expect(await screen.findByText("Google, email and password")).toBeTruthy();
  });

  it("locks the entire Log out row while the request waits", async () => {
    const signOut = vi.fn(never);
    open(ACCOUNT, { signOut });
    const row = await button("Log out");
    expect(row.querySelector(".lucide-log-out")).toBeTruthy();
    // Figma 2253:184865: the row acts here, it opens no page.
    expect(row.querySelector(".lucide-chevron-right")).toBeNull();
    const description = within(row).getByText("Only on this device");
    fireEvent.click(description);
    fireEvent.click(description);
    const busy = await button("Logging out…");
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("logs out while the account does not load", async () => {
    const signOut = vi.fn(async () => undefined);
    const href = open(ACCOUNT, { me: offline, signOut });
    await screen.findByText("Couldn't load your account");
    await press("Log out");
    await waitFor(() => expect(href.current).toBe("/sign-in"));
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("keeps the rest of the page when only the sign-in methods do not load", async () => {
    const listAccounts = vi.fn().mockRejectedValueOnce(new Error("no"));
    listAccounts.mockResolvedValue([method("google"), method("credential")]);
    open(ACCOUNT, { listAccounts });
    expect(await screen.findByText("Couldn't load your account")).toBeTruthy();
    expect(screen.getByText(USER.name)).toBeTruthy();
    expect(await screen.findByText("Release helper")).toBeTruthy();
    expect(screen.queryByText("Ways to sign in")).toBeNull();
    await press("Try again");
    expect(await screen.findByText("Google, email and password")).toBeTruthy();
  });

  it("offers a password to a User with only Google", async () => {
    const href = open(ACCOUNT, { listAccounts: async () => [method("google")] });
    expect(await screen.findByText("You only use Google now.")).toBeTruthy();
    expect(screen.getByText("Google only")).toBeTruthy();
    await press("Set password");
    await waitFor(() => expect(href.current).toBe(`${SIGN_IN}&edit=password`));
    expect(await screen.findByLabelText("New password")).toBeTruthy();
  });

  it("offers Google to a User with only a password, and nothing when the server has no provider", async () => {
    const linkSocial = vi.fn(async () => ({ url: "https://accounts.example.com/o" }));
    const openInPlace = vi.fn();
    const only = { listAccounts: async () => [method("credential")], linkSocial };
    open(ACCOUNT, only, { openInPlace });
    expect(await screen.findByText("You only use your email and password now.")).toBeTruthy();
    await press("Link Google");
    await waitFor(() => expect(openInPlace).toHaveBeenCalledWith("https://accounts.example.com/o"));
    expect(linkSocial).toHaveBeenCalledWith("google", "/desk?settings=account&show=sign-in");
    cleanup();
    open(ACCOUNT, only, { socialProviders: [] });
    expect(await screen.findByText("Email and password only")).toBeTruthy();
    expect(screen.queryByText("Add a second way to sign in")).toBeNull();
  });
});

describe("Ways to sign in", () => {
  it("does not offer a provider that the server does not have, or to unlink the last method", async () => {
    open(SIGN_IN, { listAccounts: async () => [method("credential")] }, { socialProviders: ["google"] });
    expect(await button("Link · Google")).toBeTruthy();
    expect(screen.queryByText("GitHub")).toBeNull();
    await press("Email and password options");
    expect(await screen.findByRole("menuitem", { name: "Change password" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Unlink" })).toBeNull();
    expect(screen.getByText(`Every way must use ${USER.email}. Keep at least one.`)).toBeTruthy();
  });

  it("shows why the server refuses to unlink", async () => {
    const reason = "Keep at least one way to sign in.";
    const unlinkAccount = async () => Promise.reject(new ApiError(400, "bad_request", "No"));
    open(SIGN_IN, { unlinkAccount });
    await chooseUnlink("Google");
    const dialog = await screen.findByRole("alertdialog", { name: "Unlink Google?" });
    expect(dialog.textContent).toContain("You can still sign in with your email and password.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Unlink" }));
    expect(await within(dialog).findByText(reason)).toBeTruthy();
  });

  it("closes the question when another device unlinked the method", async () => {
    let methods = [method("google"), method("credential"), method("github")];
    const unlinkAccount = async () => {
      methods = methods.slice(1);
      throw new ApiError(400, "bad_request", "Account not found");
    };
    open(SIGN_IN, { listAccounts: async () => methods, unlinkAccount });
    await chooseUnlink("Google");
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Unlink" }));
    expect(await button("Link · Google")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("offers Try again when the User does not load", async () => {
    open(SIGN_IN, { me: offline });
    expect(await button("Try again")).toBeTruthy();
  });

  it("shows why a provider is not linked, and tries again", async () => {
    const linkSocial = vi.fn(async () => ({ url: "https://github.example.com/o" }));
    const openInPlace = vi.fn();
    const failed = "&linkFailed=github&error=email_does_not_match&error_description=x";
    const href = open(SIGN_IN + failed, { linkSocial }, { openInPlace });
    expect(await screen.findByText("GitHub uses another email")).toBeTruthy();
    expect(screen.getByText(`Sign in with ${USER.email}.`)).toBeTruthy();
    // A reload does not show it again.
    expect(href.current).toBe(SIGN_IN);
    expect(await button("Link · GitHub")).toBeTruthy();
    await press("Try again");
    await waitFor(() => expect(openInPlace).toHaveBeenCalledWith("https://github.example.com/o"));
    expect(linkSocial).toHaveBeenCalledOnce();
  });

  it("shows no text of the address for an unknown reason", async () => {
    open(`${SIGN_IN}&linkFailed=evil&error=Call%20us&error_description=Call%20us`);
    expect(await screen.findByText("This account is not linked")).toBeTruthy();
    expect(screen.queryByText(/Call us/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("opens the web app on mobile and Desktop", async () => {
    const openWebAccount = vi.fn(async () => {});
    const linkSocial = vi.fn();
    open(SIGN_IN, { listAccounts: async () => [method("google")], linkSocial }, { openWebAccount });
    await press("Link on web · GitHub");
    await waitFor(() => expect(openWebAccount).toHaveBeenCalledTimes(1));
    await press("Set on web");
    expect(openWebAccount).toHaveBeenCalledTimes(2);
    expect(linkSocial).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });
});

/** The server refuses a sign-in that is more than one day old, until the User confirms. */
function oldSignIn(password = "correct-password") {
  let old = true;
  const check = async () => {
    if (old) throw new ApiError(403, "forbidden", "Confirm it's you first.", { reason: CONFIRM_SIGN_IN });
    return { ok: true };
  };
  const confirmPassword = vi.fn(async (typed: string) => {
    if (typed !== password)
      throw new ApiError(400, "bad_request", "This password is not correct.", { reason: "wrong_password" });
    old = false;
    return { ok: true };
  });
  return { check, confirmPassword, checkSignIn: vi.fn(check), confirm: () => void (old = false) };
}
const type = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const chooseChange = async () => {
  await press("Email and password options");
  fireEvent.click(await screen.findByRole("menuitem", { name: "Change password" }));
  return screen.findByRole("dialog", { name: "Change password" });
};
const pressIn = (dialog: HTMLElement, name: string) => fireEvent.click(within(dialog).getByRole("button", { name }));

describe("Change password", () => {
  it("logs out the other devices by default, and keeps both texts after a wrong password", async () => {
    const changePassword = vi.fn(async (input: { currentPassword: string }) => {
      if (input.currentPassword === "wrong-password")
        throw new ApiError(400, "bad_request", "The current password is incorrect.", { reason: "wrong_password" });
      return { ok: true };
    });
    open(SIGN_IN, { changePassword });
    const dialog = await chooseChange();
    expect(within(dialog).getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Change password" }).disabled).toBe(true);
    await type("Current password", "wrong-password");
    await type("New password", "new-password");
    pressIn(dialog, "Change password");
    expect(await within(dialog).findByText("This password is not correct.")).toBeTruthy();
    expect(screen.getByLabelText("Current password").getAttribute("aria-invalid")).toBe("true");
    expect([valueOf("Current password"), valueOf("New password")]).toEqual(["wrong-password", "new-password"]);
    await type("Current password", "correct-password");
    pressIn(dialog, "Change password");
    expect(await screen.findByText("Your other devices are logged out.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Change password" })).toBeNull());
    expect(changePassword).toHaveBeenLastCalledWith({
      currentPassword: "correct-password",
      newPassword: "new-password",
      logOutOthers: true,
    });
  });

  it("keeps the other devices when the User turns the switch off", async () => {
    const changePassword = vi.fn(async () => ({ ok: true }));
    open(SIGN_IN, { changePassword });
    const dialog = await chooseChange();
    await type("Current password", "correct-password");
    await type("New password", "new-password");
    fireEvent.click(within(dialog).getByRole("switch"));
    pressIn(dialog, "Change password");
    expect(await screen.findByText("Password changed")).toBeTruthy();
    expect(screen.queryByText("Your other devices are logged out.")).toBeNull();
    expect(changePassword).toHaveBeenCalledWith(expect.objectContaining({ logOutOthers: false }));
  });
});

describe("Confirm it's you", () => {
  const TITLE = "Confirm it's you";

  it("asks for the password, then opens the form without a second selection", async () => {
    const { checkSignIn, confirmPassword } = oldSignIn();
    open(SIGN_IN, { checkSignIn, confirmPassword });
    await press("Email and password options");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change password" }));
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(within(dialog).getByRole("button", { name: "Use Google" })).toBeTruthy();
    await type("Password", "wrong-password");
    pressIn(dialog, "Continue");
    expect(await within(dialog).findByText("This password is not correct.")).toBeTruthy();
    await type("Password", "correct-password");
    pressIn(dialog, "Continue");
    expect(await screen.findByLabelText("New password")).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("opens one form when the User selects two times before the answer", async () => {
    let answer = () => {};
    const checkSignIn = vi.fn(() => new Promise<{ ok: true }>((resolve) => (answer = () => resolve({ ok: true }))));
    const href = open(ACCOUNT, { checkSignIn, listAccounts: async () => [method("google")] });
    const set = await button("Set password");
    fireEvent.click(set);
    fireEvent.click(set);
    expect(checkSignIn).toHaveBeenCalledOnce();
    expect(set.getAttribute("aria-busy")).toBe("true");
    await act(async () => answer());
    expect(href.current).toBe(`${SIGN_IN}&edit=password`);
  });

  it("does not open the provider after the User cancels", async () => {
    const { checkSignIn } = oldSignIn();
    const storage = fakeStorage();
    const openInPlace = vi.fn();
    let answer = () => {};
    const confirmProvider = () =>
      new Promise<{ url: string }>((resolve) => (answer = () => resolve({ url: "https://accounts.example.com/o" })));
    open(SIGN_IN, { checkSignIn, confirmProvider }, { openInPlace, storage });
    await chooseUnlink("Google");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    pressIn(dialog, "Use Google");
    pressIn(dialog, "Close");
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    await act(async () => answer());
    expect(openInPlace).not.toHaveBeenCalled();
    expect(storage.get("duckbot.confirmIdentity")).toBeNull();
  });

  it("changes nothing after Close", async () => {
    const { checkSignIn, confirmPassword } = oldSignIn();
    const unlinkAccount = vi.fn();
    open(SIGN_IN, { checkSignIn, confirmPassword, unlinkAccount });
    await chooseUnlink("Google");
    pressIn(await screen.findByRole("dialog", { name: TITLE }), "Close");
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    expect(screen.queryByText("Unlink Google?")).toBeNull();
    expect(unlinkAccount).not.toHaveBeenCalled();
    expect(confirmPassword).not.toHaveBeenCalled();
  });

  it("keeps the typed passwords when the sign-in becomes too old while the form is open", async () => {
    const { check, confirmPassword } = oldSignIn();
    const changePassword = vi.fn(check);
    open(SIGN_IN, { changePassword, confirmPassword });
    const form = await chooseChange();
    await type("Current password", "correct-password");
    await type("New password", "new-password");
    pressIn(form, "Change password");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    await type("Password", "correct-password");
    pressIn(dialog, "Continue");
    expect(await screen.findByText("Password changed")).toBeTruthy();
    expect(changePassword).toHaveBeenCalledTimes(2);
  });

  it("confirms with a linked method, and continues after the return", async () => {
    const server = oldSignIn();
    const storage = fakeStorage();
    const openInPlace = vi.fn();
    const confirmProvider = vi.fn(async () => ({ url: "https://accounts.example.com/o" }));
    const methods = {
      checkSignIn: server.checkSignIn,
      confirmProvider,
      listAccounts: async () => [method("google"), method("github")],
    };
    open(SIGN_IN, methods, { openInPlace, storage });
    await chooseUnlink("GitHub");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(within(dialog).queryByLabelText("Password")).toBeNull();
    pressIn(dialog, "Use Google");
    await waitFor(() => expect(openInPlace).toHaveBeenCalledWith("https://accounts.example.com/o"));
    expect(confirmProvider).toHaveBeenCalledWith("google", "/desk?settings=account&show=sign-in");
    cleanup();

    server.confirm();
    const href = open(`${SIGN_IN}&confirmed=1`, methods, { openInPlace, storage });
    expect(await screen.findByRole("alertdialog", { name: "Unlink GitHub?" })).toBeTruthy();
    expect(href.current).toBe(SIGN_IN);
    cleanup();

    // The action is used. A copy of the address does nothing.
    open(`${SIGN_IN}&confirmed=1`, methods, { openInPlace, storage });
    expect(await button("GitHub options")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does not continue when the provider did not confirm", async () => {
    const storage = fakeStorage(
      new Map([["duckbot.confirmIdentity", JSON.stringify({ action: "unlink:github", at: Date.now() })]]),
    );
    open(
      `${SIGN_IN}&confirmFailed=google&error=unable_to_link_account`,
      { listAccounts: async () => [method("google"), method("github")] },
      { storage },
    );
    expect(await screen.findByText("Could not confirm it's you")).toBeTruthy();
    expect(screen.getByText("Use the Google account that you linked to Duck Bot.")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("confirms before a link, and links in the same step", async () => {
    const { check, confirmPassword } = oldSignIn();
    const openInPlace = vi.fn();
    const linkSocial = vi.fn(async () => {
      await check();
      return { url: "https://github.example.com/o" };
    });
    open(SIGN_IN, { linkSocial, confirmPassword }, { openInPlace });
    await press("Link · GitHub");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(openInPlace).not.toHaveBeenCalled();
    await type("Password", "correct-password");
    pressIn(dialog, "Continue");
    await waitFor(() => expect(openInPlace).toHaveBeenCalledWith("https://github.example.com/o"));
  });

  it("continues on the web without a password on mobile and Desktop", async () => {
    const openWebAccount = vi.fn(async () => {});
    const { checkSignIn } = oldSignIn();
    const listAccounts = async () => [method("google"), method("github")];
    open(SIGN_IN, { checkSignIn, listAccounts }, { openWebAccount });
    await chooseUnlink("GitHub");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(within(dialog).queryByRole("button", { name: /^Use / })).toBeNull();
    pressIn(dialog, "Continue on web");
    await waitFor(() => expect(openWebAccount).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does not log out a User whose method the server does not have", async () => {
    const { checkSignIn } = oldSignIn();
    open(SIGN_IN, { checkSignIn, listAccounts: async () => [method("github")] }, { socialProviders: ["google"] });
    await press("Set password");
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(within(dialog).getByText(/You stay logged in/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: /Use|Continue/ })).toBeNull();
    // The × and a button, because a phone has no ×.
    const close = within(dialog).getAllByRole("button", { name: "Close" });
    expect(close).toHaveLength(2);
    fireEvent.click(close[0]!);
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
  });
});

describe("Agents with access", () => {
  it("removes an agent after a question", async () => {
    let agents = [AGENT];
    const revokeAgent = vi.fn(async () => void (agents = []));
    open(`${ACCOUNT}&show=agents`, { listAgents: async () => agents, revokeAgent });
    expect(await screen.findByText("See your Tasks · Claim, update, and release Tasks")).toBeTruthy();
    await press("Remove Release helper");
    const dialog = await screen.findByRole("alertdialog", { name: "Remove Release helper?" });
    expect(revokeAgent).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("No agents have access")).toBeTruthy();
    expect(revokeAgent).toHaveBeenCalledWith("agent_1");
    await act(async () => {});
  });
});

describe("Name and picture", () => {
  const EDIT = `${ACCOUNT}&edit=name`;
  const OLD = "00000000-0000-4000-8000-000000000001";
  const NEW = "00000000-0000-4000-8000-000000000002";
  const png = (name = "me.png", type = "image/png", size = 3) => {
    const file = new File([new Uint8Array(3)], name, { type });
    Object.defineProperty(file, "size", { value: size });
    return file;
  };
  const select = async (file: File) =>
    fireEvent.change(await screen.findByLabelText("Picture file"), { target: { files: [file] } });
  /** The addresses of the pictures on the page and in the dialog. */
  const shown = () => screen.queryAllByAltText("Your picture").map((e) => e.getAttribute("src"));
  /** A server with one picture. The address of a picture in the page has the text of its blob. */
  function openEdit(first: string | null, methods: Parameters<typeof fakeClient>[0] = {}) {
    let picture = first;
    const texts = new WeakMap<Blob, string>();
    vi.stubGlobal(
      "Image",
      class {
        complete = true;
        naturalWidth = 1;
        onload?: () => void;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    URL.createObjectURL = (blob) => `blob:${texts.get(blob as Blob) ?? "draft"}`;
    URL.revokeObjectURL = () => {};
    const setAccountPicture = vi.fn(async (_: Blob) => ({ picture: (picture = NEW) }));
    const removeAccountPicture = vi.fn(async () => ({ picture: (picture = null) }));
    const updateMe = vi.fn(async () => USER);
    const href = open(EDIT, {
      me: async () => ({ user: { ...USER, picture }, bots: [BOT], hasModelKey: true }),
      accountPicture: async (id: string) => {
        const blob = new Blob([id]);
        texts.set(blob, id);
        return blob;
      },
      setAccountPicture,
      removeAccountPicture,
      updateMe,
      ...methods,
    });
    return { href, setAccountPicture, removeAccountPicture, updateMe };
  }
  afterEach(() => vi.unstubAllGlobals());

  it("opens from the pencil, and closes with Cancel", async () => {
    const href = open(ACCOUNT);
    await screen.findByText(USER.name);
    await press("Edit name and picture");
    expect(href.current).toBe(EDIT);
    const dialog = await screen.findByRole("dialog", { name: "Name and picture" });
    expect(within(dialog).getByText("AA")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Remove" })).toBeNull();
    await press("Cancel");
    expect(href.current).toBe(ACCOUNT);
  });

  it("shows the new picture before Save, and on the page after Save", async () => {
    const t = openEdit(null);
    await select(png());
    await waitFor(() => expect(shown()).toEqual(["blob:draft"]));
    expect(t.setAccountPicture).not.toHaveBeenCalled();
    await press("Save");
    await waitFor(() => expect(t.href.current).toBe(ACCOUNT));
    await waitFor(() => expect(shown()).toEqual([`blob:${NEW}`]));
    expect(t.setAccountPicture).toHaveBeenCalledOnce();
    expect(t.updateMe).not.toHaveBeenCalled();
  });

  it("removes the picture only after Save, and the initials show", async () => {
    const t = openEdit(OLD);
    await waitFor(() => expect(shown()).toEqual([`blob:${OLD}`, `blob:${OLD}`]));
    await press("Remove");
    await waitFor(() => expect(shown()).toEqual([`blob:${OLD}`]));
    expect(t.removeAccountPicture).not.toHaveBeenCalled();
    await press("Save");
    await waitFor(() => expect(t.href.current).toBe(ACCOUNT));
    await waitFor(() => expect(shown()).toEqual([]));
    expect(screen.getByText("AA")).toBeTruthy();
  });

  it("tells why a file does not work, and sends nothing", async () => {
    const t = openEdit(OLD);
    await select(png("me.gif", "image/gif"));
    expect(await screen.findByText("Use a PNG, JPEG, or WebP picture.")).toBeTruthy();
    await select(png("me.png", "image/png", 5 * 1024 * 1024 + 1));
    expect(await screen.findByText("Use a picture of 5 MB or less.")).toBeTruthy();
    await waitFor(() => expect(shown()).toEqual([`blob:${OLD}`, `blob:${OLD}`]));
    expect(t.setAccountPicture).not.toHaveBeenCalled();
  });

  it("a failed upload keeps the old picture, and Try again sends the same file", async () => {
    const setAccountPicture = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ picture: NEW });
    const t = openEdit(OLD, { setAccountPicture });
    const file = png();
    await select(file);
    await press("Save");
    expect(await screen.findByText("Check your connection. Then try again.")).toBeTruthy();
    await waitFor(() => expect(shown()).toEqual([`blob:${OLD}`, "blob:draft"]));
    await press("Try again");
    await waitFor(() => expect(t.href.current).toBe(ACCOUNT));
    expect(setAccountPicture.mock.calls).toEqual([[file], [file]]);
  });

  it("shows the reason of the server, and the old picture again", async () => {
    const t = openEdit(OLD, {
      setAccountPicture: async () => {
        throw new ApiError(400, "bad_request", "Use a PNG, JPEG, or WebP picture.");
      },
    });
    await select(png());
    await press("Save");
    expect(await screen.findByText("Use a PNG, JPEG, or WebP picture.")).toBeTruthy();
    await waitFor(() => expect(shown()).toEqual([`blob:${OLD}`, `blob:${OLD}`]));
    expect(await button("Save")).toBeTruthy();
    expect(t.href.current).toBe(EDIT);
  });

  it.each([
    ["ends well", () => ({ picture: NEW }), null],
    [
      "fails",
      () => Promise.reject(new TypeError("Failed to fetch")),
      "Could not save your name and picture. Try again.",
    ],
  ])("the User left the dialog, and the upload %s: the open page stays", async (_name, result, text) => {
    let end!: () => void;
    const setAccountPicture = () => new Promise<void>((resolve) => (end = resolve)).then(result);
    const t = openEdit(OLD, { setAccountPicture });
    await select(png());
    await press("Save");
    await button("Saving…");
    fireEvent.click(await screen.findByRole("button", { name: "General", hidden: true }));
    await waitFor(() => expect(t.href.current).toBe("/desk?view=board&settings=general"));
    const problem = vi.spyOn(toast, "error");
    await act(async () => end());
    if (text) await waitFor(() => expect(problem).toHaveBeenCalledWith(text));
    else expect(problem).not.toHaveBeenCalled();
    expect(t.href.current).toBe("/desk?view=board&settings=general");
    problem.mockRestore();
  });

  it("a picture that is not saved asks before it goes away", async () => {
    const t = openEdit(OLD);
    await select(png());
    await press("Close");
    expect(await screen.findByText("Discard your changes?")).toBeTruthy();
    expect(t.href.current).toBe(EDIT);
  });
});
