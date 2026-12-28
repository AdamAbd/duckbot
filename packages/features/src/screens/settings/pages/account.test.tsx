// @vitest-environment jsdom
import { ApiError, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot, type FeaturesConfig } from "../../../app/config";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(() => {
  toast.dismiss();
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
        listAgents: async () => [AGENT],
        listApps: async () => ({ configured: true, catalog: [], connections: [] }),
        listMcpServers: async () => [],
        listVendors: async () => [],
        getEmailSettings: async () => ({ configured: false }),
        accountLabel: async () => null,
        getNotificationSettings: async () => ({ needsYou: true, doneWhileAway: true }),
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
    for (const later of ["Where you're logged in", "Download your data"]) expect(screen.queryByText(later)).toBeNull();
    expect((await button("Delete")).disabled).toBe(true);
    expect(screen.queryByText("Add a second way to sign in")).toBeNull();
    await press(/^Ways to sign in/);
    expect(href.current).toBe(SIGN_IN);
    expect(await screen.findByRole("dialog", { name: "Ways to sign in" })).toBeTruthy();
    await press("Back");
    expect(href.current).toBe(ACCOUNT);
    await press(/^Agents with access/);
    expect(href.current).toBe(`${ACCOUNT}&show=agents`);
  });

  it("waits only for the values", async () => {
    open(ACCOUNT, { listAccounts: never, listAgents: never });
    expect(await screen.findByText(USER.name)).toBeTruthy();
    expect(screen.getAllByText("Loading…")).toHaveLength(2);
    for (const name of [/^Ways to sign in/, /^Agents with access/, "Edit name", "Log out"])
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
    expect(href.current).toBe(`${SIGN_IN}&edit=password`);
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
    expect(screen.queryByRole("button", { name: "Email and password options" })).toBeNull();
    expect(screen.getByText(`Every way must use ${USER.email}. Keep at least one.`)).toBeTruthy();
  });

  it.each([
    [400, "Keep at least one way to sign in."],
    [403, "Log out and sign in again. Then unlink it."],
  ])("shows why the server refuses to unlink (%s)", async (status, reason) => {
    const unlinkAccount = async () => Promise.reject(new ApiError(status, "bad_request", "Session is not fresh"));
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
