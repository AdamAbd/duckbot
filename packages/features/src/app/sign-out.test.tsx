// @vitest-environment jsdom
import {
  ApiClientProvider,
  ApiError,
  PlatformProvider,
  createBrowserPlatform,
  type Platform,
  type SignInInput,
} from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { SettingsModalProps } from "@duckbot/ui";
import { useMemo, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider, parseSearch, resolveHref, type Navigation } from "../navigation";
import { RegistryOutlet } from "../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../screens/settings/test-utils";
import { FeaturesRoot } from "./config";
import { deleteUserText, userTextFor, type UiStorage } from "./user-text";

// Only the mobile Settings show `onLogOut` of the Settings host. This button stands in for it.
vi.mock("@duckbot/ui", async (original) => {
  const ui = await original<typeof import("@duckbot/ui")>();
  return {
    ...ui,
    SettingsModal: (props: SettingsModalProps) => (
      <>
        <ui.SettingsModal {...props} />
        <button type="button" onClick={props.onLogOut}>
          Settings log out
        </button>
      </>
    ),
  };
});

beforeAll(() => {
  stubDom();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
    },
  );
});

type Email = "alex@example.com" | "sam@example.com";
const USERS: Record<Email, typeof USER> = {
  "alex@example.com": USER,
  "sam@example.com": { ...USER, id: "u_2", name: "Sam Stone", email: "sam@example.com" },
};
// Both Users have a Channel with this name.
const CHANNEL = "/channels/pricing-desk";
const channel = {
  id: "chn_1",
  slug: "pricing-desk",
  name: "pricing-desk",
  description: "",
  members: [],
  archived: false,
  createdAt: NOW,
};

/** One browser: all tabs share the session cookie and the storage. */
function fakeBrowser() {
  const values = new Map<string, string>();
  const tabs = new Set<() => void>();
  const browser = {
    values,
    session: null as Email | null,
    /** Text that the server got, with the User of the session. */
    posts: [] as Array<{ user: Email | null; text: string }>,
    post: async () => {},
    signOut: async () => {},
    push: undefined as Platform["push"],
    savePush: vi.fn(async () => ({ ok: true as const, enabled: true })),
    /** `false`: the tab gets no event, as for a tab that the browser froze. */
    events: true,
    openTab,
  };
  const signedIn =
    <T,>(fn: (user: typeof USER) => T) =>
    async () => {
      if (!browser.session) throw new ApiError(401, "unauthorized", "Signed out");
      return fn(USERS[browser.session]);
    };
  const client = () =>
    fakeClient({
      me: signedIn((user) => ({ user, bots: [BOT] })),
      listBots: signedIn(() => [BOT]),
      listGroups: signedIn(() => []),
      listChannels: signedIn(() => [channel]),
      listConversations: signedIn(() => [
        { kind: "bot", id: BOT.id, lastMessage: null, readAt: null, unread: 0, needsApproval: false },
        { kind: "channel", id: channel.id, lastMessage: null, readAt: null, unread: 0, needsApproval: false },
      ]),
      channelState: signedIn(() => ({ channel, threads: [], working: [] })),
      chatSocketUrl: () => "ws://test",
      postThread: async (_c: string, body: { markdown: string }) => {
        browser.posts.push({ user: browser.session, text: body.markdown });
        await browser.post();
      },
      signInEmail: async ({ email }: SignInInput) => {
        browser.session = email as Email;
        return {};
      },
      vapidKey: async () => ({ publicKey: "key" }),
      savePushSubscription: browser.savePush,
      removePushSubscription: async () => ({ ok: true as const }),
      signOut: async () => {
        await browser.signOut();
        browser.session = null;
      },
    });

  function openTab(href = CHANNEL) {
    const listeners = new Set<() => void>();
    const notify = () => browser.events && listeners.forEach((l) => l());
    tabs.add(notify);
    const shared = fakeStorage(values);
    const storage: UiStorage = {
      ...shared,
      set(key, value) {
        shared.set(key, value);
        for (const other of tabs) if (other !== notify) setTimeout(() => act(other));
      },
      onChange(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const api = client();
    const platform = { ...createBrowserPlatform(), push: browser.push };
    const config = { storage };
    const nav = { current: null as unknown as Navigation };
    function Tab() {
      const [at, setAt] = useState(href);
      nav.current = useMemo(() => {
        const url = new URL(at, "http://test");
        const state = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
        return { ...state, navigate: (to) => setAt(resolveHref(state, to)), back: () => {} };
      }, [at]);
      return (
        <QueryClientProvider client={qc}>
          <ApiClientProvider client={api}>
            <PlatformProvider platform={platform}>
              <NavigationProvider value={nav.current}>
                <FeaturesRoot config={config}>
                  <RegistryOutlet />
                </FeaturesRoot>
              </NavigationProvider>
            </PlatformProvider>
          </ApiClientProvider>
        </QueryClientProvider>
      );
    }
    const view = render(<Tab />);
    const page = within(view.container);
    const editor = () => view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
    const tab = {
      page,
      go: (to: string) => act(async () => nav.current.navigate(to)),
      path: () => nav.current.pathname,
      text: () => editor()?.textContent,
      close() {
        view.unmount();
        tabs.delete(notify);
      },
      /** Wait for the Composer, then return its text. */
      async composer() {
        await waitFor(() => expect(editor()?.editor).toBeTruthy());
        return tab.text();
      },
      async type(text: string) {
        await tab.composer();
        act(() => void editor()!.editor!.commands.insertContent(text));
      },
      send: () => act(async () => void fireEvent.click(page.getByRole("button", { name: "Send" }))),
      async signIn(email: Email) {
        await tab.logIn(email);
        await tab.go(CHANNEL);
      },
      /** Sign in and stay on the page that opens. */
      async logIn(email: Email) {
        await page.findByRole("button", { name: "Sign in" });
        fireEvent.change(view.container.querySelector("input[type=email]")!, { target: { value: email } });
        fireEvent.change(view.container.querySelector("input[type=password]")!, { target: { value: "password-1" } });
        await act(async () => void fireEvent.click(page.getByRole("button", { name: "Sign in" })));
        await waitFor(() => expect(["/", "/sign-in"]).not.toContain(tab.path()));
      },
      /** The User Menu in the sidebar. */
      async signOutFromMenu() {
        const trigger = await page.findByRole("button", { name: "Account menu" });
        fireEvent.click(trigger);
        const item = await within(document.body).findByRole("menuitem", { name: "Log out" });
        await act(async () => void fireEvent.click(item));
      },
      /** Settings → Account. */
      async signOutFromAccount() {
        await tab.go(`${CHANNEL}?settings=account`);
        const button = await within(document.body).findByRole("button", { name: "Log out" });
        await act(async () => void fireEvent.click(button));
      },
      /** The first page of the mobile Settings. */
      async signOutFromSettings() {
        await tab.go(`${CHANNEL}?settings=account`);
        const button = await page.findByText("Settings log out");
        await act(async () => void fireEvent.click(button));
      },
    };
    return tab;
  }
  return browser;
}
type Editor = { commands: { insertContent(text: string): boolean } };

const debounce = () => act(() => new Promise((done) => setTimeout(done, 200)));
const stored = () => JSON.stringify([...browser.values]);

let browser = fakeBrowser();
beforeEach(() => {
  browser = fakeBrowser();
  browser.session = "alex@example.com";
});
afterEach(cleanup);

describe.each(["signOutFromMenu", "signOutFromAccount", "signOutFromSettings"] as const)("%s", (signOut) => {
  it("deletes the draft and the unsent message, and keeps the browser settings", async () => {
    browser.values.set("duckbot.theme", "dark");
    browser.post = () => Promise.reject(new Error("network"));
    const tab = browser.openTab();
    await tab.type("Alex unsent");
    await tab.send();
    await tab.page.findByText("Could not send your message");
    await tab.go("/chat/chief-of-staff");
    await tab.go(CHANNEL);
    expect(await tab.composer()).toBe("Alex unsent");
    await tab.type("Alex draft ");
    await debounce();
    expect(stored()).toContain("Alex draft");

    await tab[signOut]();
    await waitFor(() => expect(tab.path()).toBe("/sign-in"));
    await debounce();
    expect(stored()).not.toContain("Alex");
    expect(browser.values.get("duckbot.theme")).toBe("dark");

    await tab.signIn("sam@example.com");
    expect(await tab.composer()).toBe("");
    expect(tab.page.queryByRole("alert")).toBeNull();
    await tab.signOutFromMenu();
    await tab.signIn("alex@example.com");
    expect(await tab.composer()).toBe("");
    expect(tab.page.queryByRole("alert")).toBeNull();
  });

  it("deletes text that the User typed directly before", async () => {
    const tab = browser.openTab();
    await tab.composer();
    if (signOut !== "signOutFromMenu") await tab.go(`${CHANNEL}?settings=account`);
    await tab.type("Alex draft");
    await tab[signOut]();
    await waitFor(() => expect(tab.path()).toBe("/sign-in"));
    await debounce();
    expect(stored()).not.toContain("Alex");
  });

  it("keeps the session and the text when the request fails", async () => {
    browser.signOut = () => Promise.reject(new Error("network"));
    const tab = browser.openTab();
    await tab.type("Alex draft");
    await tab[signOut]();
    await debounce();
    expect(tab.path()).toBe(CHANNEL);
    expect(tab.text()).toBe("Alex draft");
    expect(stored()).toContain("Alex draft");
    tab.close();
    expect(await browser.openTab().composer()).toBe("Alex draft");
  });
});

it.each(["fails", "works"])("a send in progress that %s after sign-out writes nothing", async (end) => {
  let finish!: () => void;
  browser.post = () =>
    new Promise((resolve, reject) => (finish = () => (end === "works" ? resolve() : reject(new Error("network")))));
  const tab = browser.openTab();
  await tab.type("Alex unsent");
  await tab.send();
  expect(stored()).toContain("Alex unsent");
  await tab.signOutFromMenu();
  await tab.signIn("sam@example.com");
  await tab.composer();
  await act(async () => finish());
  await debounce();
  expect(stored()).not.toContain("Alex");
  expect(tab.text()).toBe("");
  expect(tab.page.queryByRole("alert")).toBeNull();
});

it("a session that ends without sign-out shows the text only to the same User", async () => {
  browser.post = () => Promise.reject(new Error("network"));
  const alex = browser.openTab();
  await alex.type("Alex unsent");
  await alex.send();
  await alex.page.findByText("Could not send your message");
  await debounce();
  alex.close();

  browser.session = null;
  const tab = browser.openTab();
  await tab.signIn("sam@example.com");
  expect(await tab.composer()).toBe("");
  expect(tab.page.queryByRole("alert")).toBeNull();
  await tab.type("Sam draft");
  // The sign-out of Sam does not delete the text of Alex.
  await tab.signOutFromMenu();
  await tab.signIn("alex@example.com");
  expect(await tab.composer()).toBe("Alex unsent");
});

it("a log out on another device opens the sign-in page at the next request, and keeps the text", async () => {
  browser.post = () => Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
  const tab = browser.openTab();
  await tab.type("Alex draft");
  await debounce();
  browser.session = null;
  // The server refuses the message. The page itself did not load again.
  await tab.send();
  await tab.page.findByRole("button", { name: "Sign in" });
  await tab.signIn("alex@example.com");
  expect(await tab.composer()).toBe("Alex draft");
});

it("keeps the notifications of the browser for the same User only", async () => {
  let on = true;
  const unsubscribe = vi.fn(async () => {
    on = false;
    return "https://push.test/1";
  });
  browser.push = {
    permission: () => "granted",
    isSubscribed: async () => on,
    subscribe: async () => ({ endpoint: "https://push.test/1", keys: { p256dh: "p", auth: "a" } }),
    unsubscribe,
  };
  const tab = browser.openTab();
  await waitFor(() => expect(browser.savePush).toHaveBeenCalledTimes(1));
  await tab.signOutFromMenu();
  await tab.signIn("alex@example.com");
  await waitFor(() => expect(browser.savePush).toHaveBeenCalledTimes(2));
  expect(unsubscribe).not.toHaveBeenCalled();
  await tab.signOutFromMenu();
  await tab.signIn("sam@example.com");
  await waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
  expect(browser.savePush).toHaveBeenCalledTimes(2);
});

describe("the page after sign-in", () => {
  const COS = "/chat/chief-of-staff";
  /** Alex opens the Channel, and then the session ends without sign-out. */
  async function endSession() {
    const alex = browser.openTab();
    await alex.composer();
    await waitFor(() => expect([...browser.values.values()]).toContain(CHANNEL));
    alex.close();
    browser.session = null;
  }

  it.each(["/", "/sign-in"])("from %s is the last conversation of this User", async (start) => {
    await endSession();
    const tab = browser.openTab(start);
    await tab.logIn("alex@example.com");
    expect(tab.path()).toBe(CHANNEL);
  });

  it("is the Chief of Staff for another User", async () => {
    await endSession();
    const tab = browser.openTab("/");
    await tab.logIn("sam@example.com");
    expect(tab.path()).toBe(COS);
  });

  it("is the page of the redirect", async () => {
    await endSession();
    const tab = browser.openTab("/tasks");
    await tab.logIn("alex@example.com");
    expect(tab.path()).toBe("/tasks");
  });

  it.each(["signOutFromMenu", "signOutFromAccount", "signOutFromSettings"] as const)(
    "is the Chief of Staff after %s, for each User",
    async (signOut) => {
      const tab = browser.openTab();
      await tab.composer();
      await tab[signOut]();
      await tab.logIn("sam@example.com");
      expect(tab.path()).toBe(COS);
    },
  );
});

it("deletes the text in memory also when the browser has no storage", () => {
  const storage: UiStorage = { get: () => null, set: () => {}, keys: () => [] };
  const text = userTextFor(storage, "u_1");
  const onClose = vi.fn();
  text.onClose(onClose);
  deleteUserText(storage, "u_1");
  expect(onClose).toHaveBeenCalledOnce();
  expect(text.isOpen).toBe(false);
  expect(userTextFor(storage, "u_1")).not.toBe(text);
});

it("deletes old keys without a User and never shows them", async () => {
  browser.values.set("duckbot.draft.channel.pricing-desk", "Old draft");
  browser.values.set(
    "duckbot.draft.channel.pricing-desk.outbox",
    JSON.stringify([{ key: "msg_old", markdown: "Old unsent", text: "Old unsent" }]),
  );
  browser.values.set("duckbot.draft.bot.chief-of-staff", "Old draft");
  const tab = browser.openTab();
  expect(await tab.composer()).toBe("");
  expect(tab.page.queryByRole("alert")).toBeNull();
  expect(stored()).not.toContain("Old");
});

describe("a second open tab", () => {
  it("signs out too, and does not write its text back", async () => {
    let fail!: () => void;
    browser.post = () => new Promise((_, reject) => (fail = () => reject(new Error("network"))));
    const [first, second] = [browser.openTab(), browser.openTab()];
    await second.type("Alex unsent");
    await second.send();
    await second.type("Alex draft");
    await first.signOutFromMenu();
    await waitFor(() => expect(second.path()).toBe("/sign-in"));
    await act(async () => fail());
    await debounce();
    expect(stored()).not.toContain("Alex");
  });

  it("writes and sends nothing when it gets no event", async () => {
    const [first, second] = [browser.openTab(), browser.openTab()];
    await second.type("Alex draft");
    await debounce();
    browser.events = false;
    await first.signOutFromMenu();
    await first.signIn("sam@example.com");
    await second.type(" and more");
    await debounce();
    await second.send();
    second.close();
    expect(stored()).not.toContain("Alex");
    expect(stored()).not.toContain("and more");
    expect(browser.posts).toEqual([]);
  });

  it("goes to the new User when the session ended without sign-out", async () => {
    const second = browser.openTab();
    await second.type("Alex draft");
    await debounce();
    browser.session = null;
    const first = browser.openTab();
    await first.signIn("sam@example.com");
    await waitFor(() => expect(second.text()).toBe(""));
    await second.composer();
    // The text of Alex waits for Alex, also after Sam signs out.
    expect(stored()).toContain("Alex draft");
    await first.signOutFromMenu();
    await waitFor(() => expect(second.path()).toBe("/sign-in"));
    await second.signIn("alex@example.com");
    expect(await second.composer()).toBe("Alex draft");
    await second.type("Newer ");
    await debounce();
    expect(stored()).toContain("Newer ");
  });
});
