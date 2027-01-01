// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { appPrompts } from "../app-prompts";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, fakeClient, stubDom } from "../test-utils";

const give = vi.hoisted(() => vi.fn());
vi.mock("../../chat/first-prompt", () => ({ useGiveFirstPrompt: () => give }));

beforeAll(stubDom);
let opened: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  opened = vi.spyOn(window, "open").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const GMAIL = {
  toolkit: "gmail",
  name: "Gmail",
  description: "Sum up threads",
  connected: false,
  category: "email",
  usageRank: null,
};
const DETAILS = {
  toolkit: "gmail",
  name: "Gmail",
  description: "Sum up threads",
  category: "email",
  tools: [
    { actionClass: "read", count: 26, examples: ["Fetch emails", "List drafts"] },
    { actionClass: "send", count: 1, examples: ["Send email"] },
    { actionClass: null, count: 5, examples: ["Untrash message"] },
  ],
  toolsCheckedOn: "2026-12-28",
};
const connection = (status = "connected", connectedAt: string | null = NOW) => ({
  toolkit: "gmail",
  name: "Gmail",
  status,
  accountLabel: null,
  connectedAt,
  updatedAt: NOW,
});
const LINK = { toolkit: "gmail", redirectUrl: "https://connect.test/1", expiresAt: NOW };
const RESEARCH = { ...BOT, id: "bot_2", slug: "research", name: "Research Bot", role: "specialist" };
const KEY = "ck-fake-0001";

function open(apps: object = {}, methods: Parameters<typeof fakeClient>[0] = {}, query = "&app=gmail") {
  const href = { current: "" };
  const list = { configured: true, catalog: [GMAIL], connections: [] as object[], ...apps };
  const client = fakeClient({
    listApps: async () => list,
    refreshApps: async () => list,
    getApp: async () => DETAILS,
    listMcpServers: async () => [],
    listVendors: async () => [],
    listAgents: async () => [],
    listSecrets: async () => [],
    listBots: async () => [BOT, RESEARCH],
    getBotSettings: async (bot: string) => ({ disabledApps: bot === "research" ? ["gmail"] : [] }),
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/tasks?view=board&settings=apps${query}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}
const connectButton = () => screen.findByRole<HTMLButtonElement>("button", { name: "Connect Gmail" });
const enabledConnect = async () => {
  const button = await connectButton();
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
};

it("shows what the App can do by Action Class before the User connects it", async () => {
  let show: (details: object) => void = () => {};
  open({ configured: false }, { getApp: () => new Promise((resolve) => (show = resolve)) });
  // No `Connect` before the scope is on the page.
  expect((await connectButton()).disabled).toBe(true);
  show(DETAILS);
  expect(await screen.findByText("Fetch emails, List drafts and more")).toBeTruthy();
  for (const text of ["Read", "26 tools", "Send", "1 tool", "Other", "5 tools"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText("Composio")).toBeTruthy();
  expect(screen.getByText("Public Composio list, 28 December 2026")).toBeTruthy();
  expect((await enabledConnect()).disabled).toBe(false);
  expect(screen.getByText("Bots that can use it")).toBeTruthy();
  expect(screen.queryByText("Account", { selector: "h3,legend,h2" })).toBeNull();
});

it("says so when it does not have the tools of an App", async () => {
  open({}, { getApp: async () => ({ ...DETAILS, tools: null }) });
  expect(await screen.findByText(/does not have the tool list of Gmail/)).toBeTruthy();
  expect(screen.queryByText("Tool list")).toBeNull();
});

it("connects without a key question when there is a key, and accepts no second click", async () => {
  let answer: (link: object) => void = () => {};
  const connectApp = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  open({}, { connectApp });
  const button = await enabledConnect();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByRole("button", { name: "Connecting…" })).toBeTruthy();
  expect(screen.queryByLabelText("Composio key")).toBeNull();
  answer(LINK);
  fireEvent.click(await screen.findByRole("button", { name: "Waiting…" }));
  // The same link again, not a second sign-in.
  fireEvent.click(screen.getByRole("button", { name: /Open it again/ }));
  await waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
  expect(opened.mock.calls.map((c: unknown[]) => c[0])).toEqual([LINK.redirectUrl, LINK.redirectUrl]);
  expect(connectApp).toHaveBeenCalledOnce();
});

it("opens no sign-in page after the User leaves the page of the App", async () => {
  let answer: (link: object) => void = () => {};
  open({}, { connectApp: () => new Promise((resolve) => (answer = resolve)) });
  fireEvent.click(await enabledConnect());
  await screen.findByRole("button", { name: "Connecting…" });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(screen.queryByText("What it can do")).toBeNull());
  answer(LINK);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(opened).not.toHaveBeenCalled();
});

it("shows why a key is not accepted, then saves the good key and starts one sign-in", async () => {
  const connectApp = vi.fn(async () => LINK);
  let answer: () => void = () => {};
  const saveSecret = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(400, "bad_request", "Composio did not accept this key. Copy it again."))
    .mockImplementationOnce(() => new Promise<object>((resolve) => (answer = () => resolve({}))));
  open({ configured: false }, { connectApp, saveSecret });
  fireEvent.click(await enabledConnect());
  const type = async () => {
    fireEvent.change(await screen.findByLabelText("Composio key"), { target: { value: KEY } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
  };
  await type();
  expect(await screen.findByText("Composio did not accept this key. Copy it again.")).toBeTruthy();
  expect(screen.getByLabelText("Composio key").getAttribute("aria-invalid")).toBe("true");
  expect(connectApp).not.toHaveBeenCalled();
  await type();
  const busy = await screen.findByRole("button", { name: /Checking your key…/ });
  fireEvent.click(busy);
  fireEvent.keyDown(screen.getByLabelText("Composio key"), { key: "Enter" });
  answer();
  await waitFor(() => expect(connectApp).toHaveBeenCalledWith("gmail", undefined));
  await waitFor(() => expect(screen.queryByLabelText("Composio key")).toBeNull());
  expect(connectApp).toHaveBeenCalledOnce();
  expect(saveSecret).toHaveBeenCalledTimes(2);
  expect(document.body.innerHTML).not.toContain(KEY);
});

it("shows the account, the Bots that use it and its source, and offers no second account from an older server", async () => {
  const href = open({ connections: [connection()] });
  expect(await screen.findByText("Gmail account")).toBeTruthy();
  expect(await screen.findByRole("button", { name: /Chief of Staff/ })).toBeTruthy();
  expect(screen.queryByText("Research Bot")).toBeNull();
  expect(screen.queryByText(/add (another )?account/i)).toBeNull();
  expect(screen.queryByRole("button", { name: "Connect Gmail" })).toBeNull();
  // No Trigger, so no webhook.
  expect(screen.queryByText("Webhook address")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Chief of Staff/ }));
  expect(href.current).toBe("/chat/chief-of-staff?panel=profile&view=apps");
});

it("shows the vendor identity of the account as plain text", async () => {
  const identity = "sam@example.com <b>x</b>";
  open({ connections: [{ ...connection(), accountLabel: identity }] });
  expect(await screen.findByText(identity)).toBeTruthy();
  expect(screen.queryByText("Gmail account")).toBeNull();
});

it("starts one chat with a prompt", async () => {
  const href = open({ connections: [connection()] });
  const prompt = await screen.findByRole("button", { name: /Sum up my unread Gmail threads/ });
  expect(screen.getAllByRole("button", { name: /Gmail (email|threads)|in Gmail/ })).toHaveLength(3);
  fireEvent.click(prompt);
  fireEvent.click(prompt);
  expect(give).toHaveBeenCalledExactlyOnceWith("chief-of-staff", "Sum up my unread Gmail threads.");
  expect(href.current).toBe("/chat/chief-of-staff");
});

it("gives the prompt to a Bot that has the App on", async () => {
  open(
    { connections: [connection()] },
    { getBotSettings: async (bot: string) => ({ disabledApps: bot === "research" ? [] : ["gmail"] }) },
  );
  fireEvent.click(await screen.findByRole("button", { name: /Sum up my unread Gmail threads/ }));
  expect(give).toHaveBeenCalledExactlyOnceWith("research", expect.any(String));
});

it("gives no prompt to another Bot while it does not know if the Chief of Staff can use the App", async () => {
  open(
    { connections: [connection()] },
    {
      getBotSettings: async (bot: string) => {
        if (bot === "research") return { disabledApps: [] };
        throw new Error("no answer");
      },
    },
  );
  expect(await screen.findByText("Bots did not load")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Sum up my unread Gmail threads/ })).toBeNull();
  expect((screen.getByRole("button", { name: "Try in chat" }) as HTMLButtonElement).disabled).toBe(true);
});

it("names the App before it disconnects, and `Cancel` changes nothing", async () => {
  const disconnectApp = vi.fn(async () => ({ configured: true, catalog: [GMAIL], connections: [] }));
  open({ connections: [connection()] }, { disconnectApp });
  const ask = async () => {
    const menu = await screen.findByRole("button", { name: "Gmail options" });
    fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
    fireEvent.mouseDown(menu, { button: 0 });
    fireEvent.click(menu);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
    return screen.findByRole("alertdialog", { name: "Disconnect Gmail?" });
  };
  fireEvent.click(within(await ask()).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(disconnectApp).not.toHaveBeenCalled();
  expect(screen.getByText("Gmail account")).toBeTruthy();
  fireEvent.click(within(await ask()).getByRole("button", { name: "Disconnect" }));
  expect(await connectButton()).toBeTruthy();
  expect(disconnectApp).toHaveBeenCalledExactlyOnceWith("gmail");
});

it("shows the webhook address of an App with a Trigger, and never a Secret value", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const url = "https://duck.test/api/webhooks/composio/abc";
  // Also without a connection: the Trigger stays after `Disconnect`.
  const href = open(
    { connections: [] },
    {
      listRoutines: async () => ({ routines: [], agenda: [], triggers: [{ id: "t1", app: "gmail" }] }),
      getAppsWebhook: async () => ({ url }),
    },
  );
  expect(await screen.findByText(url)).toBeTruthy();
  expect(screen.getByText(/Save it in the Vault with the name COMPOSIO_WEBHOOK_SECRET/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy webhook address" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
  vi.unstubAllGlobals();
  fireEvent.click(screen.getByRole("button", { name: "Open Vault" }));
  expect(href.current).toBe("/tasks?view=board&settings=vault");
});

it("asks Composio one time when it opens, and puts an App with an expired sign-in first", async () => {
  const slack = { ...connection(), toolkit: "slack", name: "Slack" };
  const list = { configured: true, catalog: [GMAIL], connections: [connection(), slack] };
  const refreshApps = vi.fn(async () => ({
    ...list,
    connections: [connection(), { ...slack, status: "needs-sign-in" }],
  }));
  open(list, { refreshApps }, "&show=connected");
  const first = (await screen.findByRole("heading", { name: "Needs you" })).closest("section")!;
  expect(within(first).getByText("Sign in again")).toBeTruthy();
  expect(within(first).getByRole("button", { name: "Sign in to Slack" })).toBeTruthy();
  expect(refreshApps).toHaveBeenCalledOnce();
});

it("keeps the saved state when Composio does not answer", async () => {
  open({ connections: [connection()] }, { refreshApps: () => Promise.reject(new Error("offline")) });
  expect(await screen.findByText("Gmail account")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try in chat" })).toBeTruthy();
});

it.each([
  ["&app=gmail", ""],
  ["&show=connected&app=gmail", "&show=connected"],
])("goes back to the list that opened it (%s)", async (query, back) => {
  const href = open({ connections: [connection()] }, {}, query);
  await screen.findByText("Gmail account");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(href.current).toBe(`/tasks?view=board&settings=apps${back}`);
});

it("sends the User to the catalog from an App that does not exist", async () => {
  const href = open({}, { getApp: () => Promise.reject(new Error("x")) }, "&app=nope");
  fireEvent.click(await screen.findByRole("button", { name: "Browse Apps" }));
  expect(href.current).toBe("/tasks?view=board&settings=apps");
});

describe("several accounts", () => {
  const account = (id: string, over: object = {}) => ({
    id,
    name: null,
    identity: `${id}@example.com`,
    status: "connected",
    onForBots: false,
    connectedAt: NOW,
    updatedAt: NOW,
    ...over,
  });
  const first = account("a", { name: "Work", onForBots: true });
  const gmail = (...accounts: object[]) => ({ ...connection(), accountLabel: "Work", accounts });
  const list = (...accounts: object[]) => ({ configured: true, catalog: [GMAIL], connections: [gmail(...accounts)] });
  /** A row of `Accounts`. The rows of the Bots also show the names. */
  const row = async (name: string) => {
    const accounts = within(await screen.findByRole("group", { name: "Accounts" }));
    return (await accounts.findByText(name)).closest<HTMLElement>('[data-slot="item"]')!;
  };
  const openMenu = async (name: string) => {
    const menu = await screen.findByRole("button", { name });
    fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
    fireEvent.mouseDown(menu, { button: 0 });
    fireEvent.click(menu);
  };

  it("shows the name first, then the address, the count, and which account the Bots use", async () => {
    open({ connections: [gmail(first, account("b"))] });
    expect((await row("Work")).textContent).toMatch(/^Work.*a@example\.com/);
    expect(await row("b@example.com")).toBeTruthy();
    expect(screen.getByText("2 of 5")).toBeTruthy();
    const prompt = appPrompts({ ...GMAIL, category: "email" })[0]!;
    const bots = await screen.findByText("Bots that can use it");
    expect(bots.compareDocumentPosition(screen.getByText(prompt)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("A new account is off until you turn it on for a Bot.")).toBeNull();
    expect(screen.getByText("Add account")).toBeTruthy();
  });

  it("shows the prompts before the Bots load, so `Add account` does not move under a click", async () => {
    let load: () => void = () => {};
    const loaded = new Promise<void>((resolve) => (load = resolve));
    const getBotSettings = () => loaded.then(() => ({ disabledApps: [] }));
    open({ connections: [gmail(first)] }, { getBotSettings });
    await screen.findByText("Add account");
    const prompt = appPrompts({ ...GMAIL, category: "email" })[0]!;
    fireEvent.click(screen.getByText(prompt));
    expect(give).not.toHaveBeenCalled();
    load();
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: prompt });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(give).toHaveBeenCalledOnce();
  });

  it("hides `Add account` at five accounts, and says why", async () => {
    open({ connections: [gmail(first, ...["b", "c", "d", "e"].map((id) => account(id)))] });
    expect(await screen.findByText("5 of 5")).toBeTruthy();
    expect(screen.getByText("You have 5 accounts, the most for one App. Disconnect one to add another.")).toBeTruthy();
    expect(screen.queryByText("Add account")).toBeNull();
  });

  it("adds an account, and asks for its name", async () => {
    let now = list(first);
    const connectApp = vi.fn(async () => LINK);
    const renameAppAccount = vi.fn(async () => now);
    open(now, { connectApp, renameAppAccount, listApps: async () => now, refreshApps: async () => now });
    fireEvent.click(await screen.findByText("Add account"));
    await waitFor(() => expect(connectApp).toHaveBeenCalledExactlyOnceWith("gmail", { add: true }));
    expect(await screen.findByText("Waiting…")).toBeTruthy();
    now = list(first, account("b", { connectedAt: new Date().toISOString() }));
    const dialog = await screen.findByRole("dialog", { name: "Name this account" }, { timeout: 6_000 });
    expect(within(dialog).getByText("b@example.com is connected.")).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: " Home " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(renameAppAccount).toHaveBeenCalledExactlyOnceWith("gmail", "b", { name: "Home" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Name this account" })).toBeNull());
  }, 15_000);

  it("keeps the address as the name after `Skip`", async () => {
    const connectApp = vi.fn(async () => LINK);
    const renameAppAccount = vi.fn();
    const refreshed = list(first, account("b", { connectedAt: new Date().toISOString() }));
    let done = false;
    open(list(first), {
      connectApp,
      renameAppAccount,
      refreshApps: async () => (done ? refreshed : list(first)),
    });
    fireEvent.click(await screen.findByText("Add account"));
    await screen.findByText("Waiting…");
    done = true;
    const dialog = await screen.findByRole("dialog", { name: "Name this account" }, { timeout: 6_000 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Name this account" })).toBeNull());
    expect(renameAppAccount).not.toHaveBeenCalled();
    expect(await row("b@example.com")).toBeTruthy();
  }, 15_000);

  it("stops with a clear message when the sign-in ended after the limit", async () => {
    let answer: object = list(first);
    open(list(first), { connectApp: async () => LINK, refreshApps: async () => answer });
    fireEvent.click(await screen.findByText("Add account"));
    await screen.findByText("Waiting…");
    answer = { ...list(first), notAdded: ["gmail"] };
    expect(
      await screen.findByText("You have 5 Gmail accounts. One App can have 5.", {}, { timeout: 6_000 }),
    ).toBeTruthy();
    expect(screen.queryByText("Waiting…")).toBeNull();
  }, 15_000);

  it("renames an account, and shows at the field why a name is refused", async () => {
    const renameAppAccount = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, "conflict", "Another Gmail account has this name."))
      .mockResolvedValueOnce(list({ ...first, name: null }));
    open(list(first), { renameAppAccount });
    await openMenu("Work options");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename account" });
    const field = within(dialog).getByLabelText<HTMLInputElement>("Name");
    expect(field.value).toBe("Work");
    fireEvent.change(field, { target: { value: "Home" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Another Gmail account has this name.")).toBeTruthy();
    // Without a name, the address is the name again.
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(renameAppAccount).toHaveBeenLastCalledWith("gmail", "a", { name: null }));
    expect(await row("a@example.com")).toBeTruthy();
  });

  describe("Disconnect of one account (#235)", () => {
    const second = account("b", { name: "Personal" });
    const pause = (title: string, kind = "routine") => ({ kind, id: title, botId: "bot_1", title });
    const ask = async (name = "Personal") => {
      await openMenu(`${name} options`);
      fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
      return within(await screen.findByRole("alertdialog", { name: `Disconnect ${name}?` }));
    };

    it("names the account, the one that stays and each Routine, and `Cancel` changes nothing", async () => {
      const disconnectAppAccount = vi.fn();
      const getAppAccountPauses = vi.fn(async () => ({
        pauses: [pause("Morning mail"), pause("New mail", "trigger")],
      }));
      open(list(first, second), { getAppAccountPauses, disconnectAppAccount });
      const dialog = await ask();
      expect(getAppAccountPauses).toHaveBeenCalledExactlyOnceWith("gmail", "b");
      expect(dialog.getByText("Your Bots lose b@example.com. Work stays connected.")).toBeTruthy();
      expect(dialog.getByText("Morning mail")).toBeTruthy();
      expect(dialog.getByText("This Routine pauses")).toBeTruthy();
      expect(dialog.getByText("This Trigger pauses")).toBeTruthy();
      fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(disconnectAppAccount).not.toHaveBeenCalled();
      expect(await row("Personal")).toBeTruthy();
    });

    it("shows the dialog only with its list, so no button moves under the pointer", async () => {
      let answer: (value: object) => void = () => {};
      open(list(first, second), { getAppAccountPauses: () => new Promise((resolve) => (answer = resolve)) });
      await openMenu("Personal options");
      fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      answer({ pauses: [pause("Morning mail")] });
      expect(within(await screen.findByRole("alertdialog")).getByText("Morning mail")).toBeTruthy();
    });

    it("sends one request with the list that the User saw, and shows `Disconnecting…`", async () => {
      let answer: (value: object) => void = () => {};
      const disconnectAppAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
      const pauses = [pause("Morning mail")];
      open(list(first, second), { getAppAccountPauses: async () => ({ pauses }), disconnectAppAccount });
      const dialog = await ask();
      const button = dialog.getByRole("button", { name: "Disconnect" });
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(await dialog.findByRole("button", { name: "Disconnecting…" }));
      expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Cancel" }).disabled).toBe(true);
      expect(disconnectAppAccount).toHaveBeenCalledExactlyOnceWith("gmail", "b", { pauses });
      answer(list(first));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(screen.queryByText("Personal")).toBeNull();
      expect(await row("Work")).toBeTruthy();
    });

    it("shows the new list when another Routine needs the account now", async () => {
      let pauses = [pause("Morning mail")];
      const disconnectAppAccount = vi
        .fn()
        .mockImplementationOnce(async () => {
          pauses = [...pauses, pause("Late mail")];
          throw new ApiError(409, "conflict", "The Routines of this account changed.");
        })
        .mockResolvedValueOnce(list(first));
      open(list(first, second), { getAppAccountPauses: async () => ({ pauses }), disconnectAppAccount });
      const dialog = await ask();
      fireEvent.click(dialog.getByRole("button", { name: "Disconnect" }));
      expect(await dialog.findByText("The Routines of this account changed.")).toBeTruthy();
      expect(dialog.getByText("Late mail")).toBeTruthy();
      fireEvent.click(await dialog.findByRole("button", { name: "Disconnect" }));
      await waitFor(() => expect(disconnectAppAccount).toHaveBeenLastCalledWith("gmail", "b", { pauses }));
      expect(pauses).toHaveLength(2);
    });

    it("does not say that an expired account stays connected", async () => {
      open(list(first, second, account("c", { status: "needs-sign-in" })), {
        getAppAccountPauses: async () => ({ pauses: [] }),
      });
      const text = "Your Bots lose b@example.com. Work stays connected. c@example.com still needs a sign-in.";
      expect((await ask()).getByText(text)).toBeTruthy();
    });

    it("opens the same dialog for the App when it has one account", async () => {
      const unfinished = account("b", { identity: null, status: "needs-sign-in", connectedAt: null });
      open(list(first, unfinished), { getAppAccountPauses: async () => ({ pauses: [pause("Morning mail")] }) });
      await openMenu("Gmail options");
      fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
      const dialog = within(await screen.findByRole("alertdialog", { name: "Disconnect Work?" }));
      expect(
        dialog.getByText("Your Bots lose a@example.com. They can't use Gmail until you connect it again."),
      ).toBeTruthy();
      expect(dialog.getByText("Morning mail")).toBeTruthy();
    });
  });

  it("asks for a sign-in only for the account that expired", async () => {
    const connectApp = vi.fn(async () => LINK);
    open({ connections: [gmail(first, account("b", { status: "needs-sign-in" }))] }, { connectApp });
    expect((await row("b@example.com")).textContent).toContain("Sign in again");
    expect(within(await row("Work")).queryByRole("button", { name: /^Sign in/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to Gmail as b@example.com" }));
    await waitFor(() => expect(connectApp).toHaveBeenCalledExactlyOnceWith("gmail", { account: "b" }));
    expect(screen.getByRole("button", { name: "Try in chat" })).toBeTruthy();
  });

  describe("the Bots and their accounts (#234)", () => {
    const world = (over: Record<string, object> = {}) => {
      const settings: Record<string, { disabledApps: string[]; appAccountChoices: Record<string, boolean> }> = {
        "chief-of-staff": { disabledApps: [], appAccountChoices: {}, ...over["chief-of-staff"] },
        research: { disabledApps: ["gmail"], appAccountChoices: { b: true }, ...over["research"] },
      };
      const updateBotSettings = vi.fn(async (bot: string, body: Partial<(typeof settings)[string]>) => {
        const now = settings[bot]!;
        const appAccountChoices = { ...now.appAccountChoices, ...body.appAccountChoices };
        return (settings[bot] = { ...now, ...body, appAccountChoices });
      });
      const second = account("b", { name: "Personal" });
      open(
        { connections: [gmail(first, second)] },
        { getBotSettings: async (bot: string) => settings[bot], updateBotSettings },
      );
      return { settings, updateBotSettings };
    };
    const openBot = async (name: string) => {
      fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
      return within(await screen.findByRole("dialog", { name: `${name} and Gmail` }));
    };

    it("changes the accounts of one Bot, and the list shows them", async () => {
      const { updateBotSettings } = world();
      expect((await screen.findByRole("button", { name: /^Chief of Staff/ })).textContent).toContain("Work");
      const dialog = await openBot("Chief of Staff");
      expect(dialog.getByText("Choose the accounts this Bot can use.")).toBeTruthy();
      fireEvent.click(dialog.getByRole("switch", { name: "Personal" }));
      await waitFor(() =>
        expect(updateBotSettings).toHaveBeenCalledExactlyOnceWith("chief-of-staff", { appAccountChoices: { b: true } }),
      );
      expect(dialog.getByRole("switch", { name: "Personal" }).getAttribute("aria-checked")).toBe("true");
      fireEvent.click(dialog.getByRole("button", { name: "Close" }));
      const row = await screen.findByRole("button", { name: /^Chief of Staff/ });
      expect(row.textContent).toContain("Work, Personal");
    });

    it("shows a Bot that has the App off, and turns the App on with the saved accounts", async () => {
      const { settings } = world();
      expect((await screen.findByRole("button", { name: /^Research Bot/ })).textContent).toContain("Off");
      const dialog = await openBot("Research Bot");
      expect(dialog.getByRole<HTMLButtonElement>("switch", { name: "Personal" }).disabled).toBe(true);
      fireEvent.click(dialog.getByRole("button", { name: "Turn on Gmail" }));
      await waitFor(() => expect(settings["research"]).toEqual({ disabledApps: [], appAccountChoices: { b: true } }));
      for (const name of ["Work", "Personal"])
        expect(dialog.getByRole("switch", { name }).getAttribute("aria-checked")).toBe("true");
      expect(dialog.queryByRole("button", { name: "Turn on Gmail" })).toBeNull();
    });
  });

  it("offers no chat when the account of the Bots expired and another one works", async () => {
    open({ connections: [{ ...gmail({ ...first, status: "needs-sign-in" }, account("b")), status: "needs-sign-in" }] });
    expect(await screen.findByRole("button", { name: "Sign in to Gmail as Work" })).toBeTruthy();
    expect((await screen.findByRole("button", { name: /^Chief of Staff/ })).textContent).toContain("Work");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Try in chat" }).disabled).toBe(true);
  });

  it("does not show a sign-in that did not finish beside an account", async () => {
    open({ connections: [gmail(first, account("b", { identity: null, status: "needs-sign-in", connectedAt: null }))] });
    expect(await screen.findByText("1 of 5")).toBeTruthy();
    expect(screen.queryByText("Sign-in not finished")).toBeNull();
  });

  it("says that `Disconnect` is for all accounts", async () => {
    open({ connections: [gmail(first, account("b"))] });
    await openMenu("Gmail options");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Gmail?" });
    expect(within(dialog).getByText(/This disconnects all 2 accounts and pauses their Triggers\./)).toBeTruthy();
  });

  it("puts the App first in the list when one of its accounts expired", async () => {
    const connectApp = vi.fn();
    const href = open(
      { connections: [gmail(first, account("b", { status: "needs-sign-in" }))] },
      { connectApp },
      "&show=connected",
    );
    const needs = (await screen.findByRole("heading", { name: "Needs you" })).closest("section")!;
    expect(within(needs).getByText("b@example.com · Sign in again")).toBeTruthy();
    fireEvent.click(within(needs).getByRole("button", { name: "Sign in to Gmail" }));
    expect(href.current).toContain("app=gmail");
    expect(connectApp).not.toHaveBeenCalled();
  });
});
