// @vitest-environment jsdom
import { ApiError, createBrowserPlatform, PlatformProvider, type Platform, type PushPermission } from "@duckbot/data";
import {
  NotificationSettings,
  changeNotificationSettings,
  type UpdateNotificationSettingsInput,
} from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../../app/config";
import { MemoryNavigation, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";
import { useOverlayNavigation } from "../navigation";
import { NotificationsPage } from "./notifications";

beforeAll(stubDom);
beforeEach(() => void toast.dismiss());
afterEach(cleanup);

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

const DESKTOP = { id: "push_d", name: "MacBook Pro", app: "desktop", state: "on", current: false };
const PIXEL = { id: "push_p", name: "Pixel 9", app: "android", state: "on", current: false };
const CHROME = { id: "push_c", name: "Chrome on Mac", app: "web", state: "on", current: false };

/** `own`: the switch of this device on the server. */
type Own = { state: "on" | "off" | "blocked" | "unregistered" };

function open(
  platform: Partial<Platform> = {},
  methods: Parameters<typeof fakeClient>[0] = {},
  values = new Map(),
  own: Own = { state: "unregistered" },
  address = "",
) {
  let saved = NotificationSettings.parse({});
  const save = vi.fn(
    async (body: UpdateNotificationSettingsInput) => (saved = changeNotificationSettings(saved, body)),
  );
  const load = vi.fn(async () => saved);
  const app = platform.kind === "mobile" ? "android" : (platform.kind ?? "web");
  const name = platform.kind === "mobile" ? "Pixel 9" : "Chrome on macOS";
  render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [], hasModelKey: true }),
        getNotificationSettings: load,
        getTelegramSettings: async () => ({
          status: "disconnected",
          publicUrlReady: true,
          botUsername: null,
          account: null,
          answeringBotId: null,
          sendApprovals: true,
          sendFinishedWork: false,
          linkExpiresAt: null,
        }),
        updateNotificationSettings: save,
        listDevices: async () => [{ id: "d_1", name, app, lastUsedAt: NOW, current: true }],
        vapidKey: async () => ({ publicKey: "key" }),
        savePushSubscription: async ({ changed }: { changed?: boolean }) => {
          if (changed || own.state === "unregistered") own.state = "on";
          return { ok: true, enabled: own.state === "on" };
        },
        listNotificationDevices: async () => [],
        reportNotificationDevice: async (input: { surface: string } & Own & { changed?: boolean }) => {
          const { surface, state, changed } = input;
          if (state === "blocked" || state === "unregistered") own.state = state;
          else if (own.state !== "unregistered" ? changed : surface === "desktop") own.state = state;
          return { state: own.state };
        },
        removePushSubscription: async () => ({ ok: true }),
        ...methods,
      })}
    >
      <PlatformProvider platform={{ ...createBrowserPlatform(), push: undefined, ...platform } as Platform}>
        <MemoryNavigation initial={`/?settings=notifications${address}`}>
          <FeaturesRoot config={{ storage: fakeStorage(values) }}>
            <Page />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return { save, load };
}

function Page() {
  const { search, setParams } = useOverlayNavigation();
  return (
    <NotificationsPage
      params={Object.fromEntries(search)}
      open={(params) => setParams({ edit: params["edit"] ?? null })}
    />
  );
}

/** The notifications of a browser. `answer` is what the User selects in its question. */
function browser(permission: PushPermission, answer: PushPermission = "granted", on = false) {
  const state = { permission, on };
  const subscribe = vi.fn(async () => {
    if (state.permission === "default") state.permission = answer;
    state.on = state.permission === "granted";
    return state.on ? { endpoint: "https://push.test/1", keys: { p256dh: "p", auth: "a" } } : null;
  });
  const push = {
    permission: () => state.permission,
    isSubscribed: async () => state.on,
    subscribe,
    unsubscribe: async () => ((state.on = false), "https://push.test/1"),
  };
  return { push, state, subscribe };
}
const phone = (phonePush: NonNullable<Platform["phonePush"]>, more: Partial<Platform> = {}) =>
  open({ kind: "mobile", phonePush, ...more });

const card = (name: string) => screen.findByRole("radio", { name });
const chosen = () =>
  screen.getAllByRole("radio").flatMap((r) => (r.getAttribute("aria-checked") === "true" ? r.ariaLabel : []));
const device = (name = "This browser") => screen.findByRole("switch", { name });
const isOn = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";
const isDisabled = (el: HTMLElement) => el.hasAttribute("disabled");
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
/** Without those of the page itself. */
const buttons = () =>
  screen
    .queryAllByRole("button")
    .flatMap((b) =>
      ["Send a test", "Edit", "Connect", "EmailEach Bot has its own address"].includes(b.textContent!)
        ? []
        : b.textContent,
    );
const focusApp = () => act(async () => focusManager.onFocus());

describe("Tell me about", () => {
  it("shows the choice at once and saves its two values", async () => {
    const { save } = open();
    await card("Needs you");
    expect(chosen()).toEqual(["Needs you"]);
    expect(screen.getByText("Approvals, Secret requests and missed Runs.")).toBeTruthy();
    fireEvent.click(await card("Everything"));
    await waitFor(() => expect(chosen()).toEqual(["Everything"]));
    expect(screen.getByText("Also Routine results and Channel replies.")).toBeTruthy();
    fireEvent.click(await card("Nothing"));
    await waitFor(() => expect(chosen()).toEqual(["Nothing"]));
    // The text of the card, and the text of Quiet hours.
    expect(screen.getAllByText("New items wait in Desk.")).toHaveLength(2);
    await waitFor(() =>
      expect(save.mock.calls.map(([body]) => body)).toEqual([
        { needsYou: true, doneWhileAway: true },
        { needsYou: false, doneWhileAway: false },
      ]),
    );
  });

  it("goes back after a failed save, and one Toast tries again", async () => {
    const answers = [offline, offline];
    let saved = { needsYou: true, doneWhileAway: false };
    const save = vi.fn(async (body: typeof saved) => (await answers.shift()?.(), (saved = body)));
    open({}, { updateNotificationSettings: save });
    fireEvent.click(await card("Nothing"));
    expect(await screen.findByText("Couldn’t save")).toBeTruthy();
    expect(screen.getByText("Your last choice is back.")).toBeTruthy();
    expect(chosen()).toEqual(["Needs you"]);
    fireEvent.click(await card("Everything"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(chosen()).toEqual(["Needs you"]));
    await waitFor(() => expect(screen.getAllByText("Couldn’t save")).toHaveLength(1));
    await press("Try again");
    await waitFor(() => expect(chosen()).toEqual(["Everything"]));
    expect(save).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(saved).toEqual({ needsYou: true, doneWhileAway: true }));
  });

  it("keeps the section titles while it loads and when it does not load, and loads again", async () => {
    let answer: () => Promise<unknown> = () => new Promise(() => {});
    const load = vi.fn(() => answer());
    const titles = () => screen.getAllByRole("heading").map((h) => h.textContent);
    open({}, { getNotificationSettings: load });
    expect(screen.getByRole("progressbar", { name: "Loading" })).toBeTruthy();
    expect(titles()).toEqual(["Tell me about", "Devices", "Quiet hours", "Chat in other apps"]);
    cleanup();

    answer = offline;
    open({ push: browser("granted", "granted", true).push }, { getNotificationSettings: load }, new Map(), {
      state: "on",
    });
    expect(await screen.findByText("Couldn’t load your notification settings")).toBeTruthy();
    expect(titles()).toEqual(["Tell me about", "Devices"]);
    // The device does not need the choice of the account.
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    answer = async () => ({ needsYou: false, doneWhileAway: false });
    await press("Try again");
    await waitFor(() => expect(chosen()).toEqual(["Nothing"]));
  });
});

describe("a browser", () => {
  it("offers `Turn on` the first time, and asks for the permission only then", async () => {
    const b = browser("default");
    const values = new Map<string, string>();
    open({ push: b.push }, {}, values);
    expect(await screen.findByText("Turn on this browser")).toBeTruthy();
    expect(await screen.findByText("Chrome on macOS")).toBeTruthy();
    expect(isOn(await device())).toBe(false);
    expect(b.subscribe).not.toHaveBeenCalled();
    await press("Turn on");
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    expect(b.subscribe).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Turn on this browser")).toBeNull();
    // The User turns it off. The offer does not come back.
    fireEvent.click(await device());
    await waitFor(async () => expect(isOn(await device())).toBe(false));
    expect(screen.queryByText("Turn on this browser")).toBeNull();
    cleanup();
    open({ push: b.push }, {}, values);
    await card("Needs you");
    await device();
    expect(screen.queryByText("Turn on this browser")).toBeNull();
  });

  it("does not offer it with `Nothing`", async () => {
    open(
      { push: browser("default").push },
      { getNotificationSettings: async () => ({ needsYou: false, doneWhileAway: false }) },
    );
    await card("Nothing");
    expect(isDisabled(await device())).toBe(false);
    expect(screen.queryByText("Turn on this browser")).toBeNull();
  });

  it("stays off without an error when the User closes the question", async () => {
    open({ push: browser("default", "default").push });
    await press("Turn on");
    await waitFor(async () => expect(isDisabled(await device())).toBe(false));
    expect(isOn(await device())).toBe(false);
    expect(screen.queryByText("Couldn’t turn on")).toBeNull();
    expect(screen.getByText("Turn on this browser")).toBeTruthy();
  });

  it("shows one action when it blocks notifications, and removes it after the User allows them", async () => {
    const b = browser("default", "denied");
    const own: Own = { state: "unregistered" };
    open({ push: b.push }, {}, new Map(), own);
    await press("Turn on");
    expect(await screen.findByText("Chrome blocks notifications")).toBeTruthy();
    expect(screen.getByText("Allow them in the site settings of Chrome.")).toBeTruthy();
    expect(screen.getByText("Blocked")).toBeTruthy();
    // The other devices show it too.
    await focusApp();
    await waitFor(() => expect(own.state).toBe("blocked"));
    expect(screen.queryByText("Couldn’t turn on")).toBeNull();
    fireEvent.click(await device());
    expect([isOn(await device()), isDisabled(await device())]).toEqual([false, true]);
    expect(buttons()).toEqual(["Check again"]);
    await press("Check again");
    expect(await screen.findByText("Chrome still blocks notifications")).toBeTruthy();
    expect(screen.getByText("Chrome blocks notifications")).toBeTruthy();
    // The User can still choose for the account.
    fireEvent.click(await card("Everything"));
    await waitFor(() => expect(chosen()).toEqual(["Everything"]));
    b.state.permission = "granted";
    await focusApp();
    await waitFor(() => expect(screen.queryByText("Chrome blocks notifications")).toBeNull());
    expect(isDisabled(await device())).toBe(false);
  });

  it("says when it cannot show notifications, without a retry", async () => {
    open();
    expect(await screen.findByText("This browser can’t show notifications")).toBeTruthy();
    expect(isDisabled(await device())).toBe(true);
    expect(buttons()).toEqual([]);
  });

  it("offers a retry on its row when the registration fails", async () => {
    const b = browser("granted");
    const answers = [offline];
    const { save } = open(
      { push: b.push },
      { savePushSubscription: async () => (await answers.shift()?.(), { ok: true, enabled: true }) },
    );
    fireEvent.click(await device());
    expect(await screen.findByText("Couldn’t turn on")).toBeTruthy();
    fireEvent.click(await card("Nothing"));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ needsYou: false, doneWhileAway: false }));
    expect(chosen()).toEqual(["Nothing"]);
    // The server does not know this browser, so a later check does not show `on`.
    expect(b.state.on).toBe(false);
    await focusApp();
    expect(screen.getByText("Couldn’t turn on")).toBeTruthy();
    await press("Try again on this browser");
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    expect(screen.queryByText("Couldn’t turn on")).toBeNull();
  });

  it("says that it failed when the server has no Web Push", async () => {
    const b = browser("default");
    open({ push: b.push }, { vapidKey: async () => ({ publicKey: null }) });
    await press("Turn on");
    expect(await screen.findByText("Couldn’t turn on")).toBeTruthy();
    expect(b.subscribe).not.toHaveBeenCalled();
  });
});

describe("a phone", () => {
  it.each([
    ["denied", "Android blocks notifications", ["Check again"]],
    ["unsupported", "This phone can’t show notifications", []],
  ] as const)("keeps the cards for %s push", async (state, message, actions) => {
    phone(async () => state);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(buttons()).toEqual(actions);
    expect(isDisabled(await device("This phone"))).toBe(true);
    fireEvent.click(await card("Everything"));
    await waitFor(() => expect(chosen()).toEqual(["Everything"]));
  });

  it("opens the phone settings when it blocks notifications", async () => {
    const openNotificationSettings = vi.fn(async () => {});
    phone(async () => "denied", { openNotificationSettings });
    await press("Open settings");
    expect(openNotificationSettings).toHaveBeenCalledTimes(1);
    cleanup();
    phone(async () => "denied", { openNotificationSettings: offline });
    await press("Open settings");
    expect(await screen.findByText("Could not open the phone settings. Try again.")).toBeTruthy();
  });

  it("tries the failed change again", async () => {
    const push = vi.fn().mockResolvedValueOnce("off").mockImplementationOnce(offline).mockResolvedValueOnce("on");
    phone(push);
    fireEvent.click(await device("This phone"));
    await press("Try again on this phone");
    await waitFor(async () => expect(isOn(await device("This phone"))).toBe(true));
    expect(push.mock.calls.map((call) => call[1])).toEqual(["sync", "enable", "enable"]);
  });

  it("keeps its switch when it comes back without a network", async () => {
    const push = vi.fn().mockResolvedValueOnce("on").mockImplementation(offline);
    phone(push);
    await waitFor(async () => expect(isOn(await device("This phone"))).toBe(true));
    await focusApp();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    expect(isOn(await device("This phone"))).toBe(true);
    expect(screen.queryByText("Couldn’t check")).toBeNull();
  });

  it("only checks again after a check that failed", async () => {
    const push = vi.fn().mockImplementationOnce(offline).mockResolvedValueOnce("off");
    phone(push);
    expect(await screen.findByText("Couldn’t check")).toBeTruthy();
    await press("Try again on this phone");
    expect(isOn(await device("This phone"))).toBe(false);
    expect(push.mock.calls.map((call) => call[1])).toEqual(["sync", "sync"]);
  });
});

it("keeps the switch of a Desktop that an earlier version saved", async () => {
  const values = new Map([["duckbot.deviceEnabled", "off"]]);
  open({ kind: "desktop" }, {}, values);
  expect(isOn(await device("This Desktop"))).toBe(false);
  await card("Needs you");
  expect(screen.queryByText("Turn on this Desktop")).toBeNull();
  fireEvent.click(await device("This Desktop"));
  await waitFor(async () => expect(isOn(await device("This Desktop"))).toBe(true));
  expect(values.get("duckbot.deviceEnabled")).toBe("on");
});

describe("the other devices (#232)", () => {
  const list = (...devices: object[]) => ({ listNotificationDevices: async () => devices });
  const names = () => screen.getAllByRole("switch").map((s) => s.ariaLabel);

  it("shows each device with its type, this one first", async () => {
    const mine = { id: "push_me", name: "Chrome on macOS", app: "web", state: "on", current: true };
    open({ push: browser("granted", "granted", true).push }, list(mine, DESKTOP, PIXEL, CHROME), new Map(), {
      state: "on",
    });
    await device("Pixel 9");
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    expect(names()).toEqual(["This browser", "MacBook Pro", "Pixel 9", "Chrome on Mac", "Quiet hours"]);
    for (const text of ["Chrome on macOS", "Desktop app", "Android app", "Chrome", "On Mac"])
      expect(screen.getByText(text)).toBeTruthy();
  });

  it("turns a phone off and on", async () => {
    let state = "on";
    const change = vi.fn(async (_id: string, on: boolean) => void (state = on ? "on" : "off"));
    open({}, { listNotificationDevices: async () => [{ ...PIXEL, state }], switchNotificationDevice: change });
    for (const on of [false, true]) {
      fireEvent.click(await device("Pixel 9"));
      await waitFor(async () =>
        expect([isOn(await device("Pixel 9")), isDisabled(await device("Pixel 9"))]).toEqual([on, false]),
      );
    }
    expect(change.mock.calls).toEqual([
      ["push_p", false],
      ["push_p", true],
    ]);
  });

  it("shows a failed change on its row, and tries the same change again", async () => {
    let state = "on";
    const answers = [offline];
    const switchNotificationDevice = vi.fn(async (_id: string, on: boolean) => {
      await answers.shift()?.();
      state = on ? "on" : "off";
    });
    open({}, { listNotificationDevices: async () => [DESKTOP, { ...PIXEL, state }], switchNotificationDevice });
    fireEvent.click(await device("Pixel 9"));
    expect(await screen.findByText("Couldn’t turn off")).toBeTruthy();
    expect(isOn(await device("MacBook Pro"))).toBe(true);
    await press("Try again on Pixel 9");
    await waitFor(async () => expect(isOn(await device("Pixel 9"))).toBe(false));
    expect(screen.queryByText("Couldn’t turn off")).toBeNull();
    expect(switchNotificationDevice.mock.calls).toEqual([
      ["push_p", false],
      ["push_p", false],
    ]);
  });

  it("shows `Blocked`, and does not change it here", async () => {
    open({}, list({ ...PIXEL, state: "blocked" }));
    expect(isDisabled(await device("Pixel 9"))).toBe(true);
    expect(screen.getByText("Blocked")).toBeTruthy();
  });

  it.each([
    [404, "not_found"],
    [409, "conflict"],
  ] as const)("shows the state of the server without an error after a %i", async (status, code) => {
    let devices: object[] = [PIXEL];
    open(
      {},
      {
        listNotificationDevices: async () => devices,
        switchNotificationDevice: async () => {
          devices = code === "conflict" ? [{ ...PIXEL, state: "blocked" }] : [];
          throw new ApiError(status, code, "No");
        },
      },
    );
    fireEvent.click(await device("Pixel 9"));
    if (code === "conflict") expect(await screen.findByText("Blocked")).toBeTruthy();
    else await waitFor(() => expect(screen.queryByText("Pixel 9")).toBeNull());
    expect(screen.queryByText("Couldn’t turn off")).toBeNull();
  });

  it("says when the other devices do not load, and this device continues to work", async () => {
    let answer: () => Promise<unknown> = offline;
    open({ push: browser("default").push }, { listNotificationDevices: () => answer() });
    expect(await screen.findByText("Couldn’t load your other devices")).toBeTruthy();
    fireEvent.click(await device());
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    answer = async () => [PIXEL];
    await press("Try again");
    expect(isOn(await device("Pixel 9"))).toBe(true);
  });

  it("shows this browser off after another device turned it off, without the first-time notice", async () => {
    const mine = { id: "push_me", name: "Chrome on macOS", app: "web", state: "on", current: true };
    const own: Own = { state: "on" };
    const b = browser("granted", "granted", true);
    open({ push: b.push }, { listNotificationDevices: async () => [{ ...mine, state: own.state }] }, new Map(), own);
    await waitFor(async () => expect(isOn(await device())).toBe(true));
    own.state = "off";
    await focusApp();
    await waitFor(async () => expect(isOn(await device())).toBe(false));
    expect(screen.queryByText("Turn on this browser")).toBeNull();
    fireEvent.click(await device());
    await waitFor(() => expect(own.state).toBe("on"));
    fireEvent.click(await device());
    await waitFor(() => expect(own.state).toBe("off"));
    // The browser keeps its registration, so another device can turn it on again.
    expect(b.state.on).toBe(true);
  });
});

describe("quiet hours (#237)", () => {
  /** 23:30 in Jakarta. */
  const NIGHT = new Date("2026-12-11T16:30:00Z");
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NIGHT }));
  afterEach(() => void vi.useRealTimers());
  const JAKARTA = { me: async () => ({ user: { ...USER, timezone: "Asia/Jakarta" }, bots: [], hasModelKey: true }) };

  it("shows `On now` and the end only in the range, at once after the switch", async () => {
    const { save } = open({}, JAKARTA);
    fireEvent.click(await device("Quiet hours"));
    expect(await screen.findByText("On now, until 07:00. New items wait in Desk.")).toBeTruthy();
    await waitFor(() => expect(save).toHaveBeenCalledWith({ quietHours: { enabled: true } }));
    cleanup();

    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
    open(
      {},
      {
        ...JAKARTA,
        getNotificationSettings: async () =>
          NotificationSettings.parse({ quietHours: { start: "22:00", end: "07:00" } }),
      },
    );
    expect(isOn(await device("Quiet hours"))).toBe(true);
    expect(screen.getByText("New items wait in Desk.")).toBeTruthy();
  });

  it("opens the times from the address, and saves only them", async () => {
    const { save } = open({}, JAKARTA, new Map(), undefined, "&edit=quiet-hours");
    expect(await screen.findByText("Time zone: Jakarta. Change it in General.")).toBeTruthy();
    const select = async (name: string, time: string) => {
      const field = screen.getByRole("combobox", { name });
      fireEvent.pointerDown(field, { button: 0, pointerType: "mouse" });
      fireEvent.mouseDown(field, { button: 0 });
      fireEvent.click(field);
      const option = await screen.findByRole("option", { name: time });
      fireEvent.pointerDown(option);
      fireEvent.pointerUp(option);
      fireEvent.click(option);
      await waitFor(() => expect(screen.getByRole("combobox", { name }).textContent).toContain(time));
    };
    await select("From", "07:00");
    expect(await screen.findByText("Select two different times.")).toBeTruthy();
    expect(isDisabled(screen.getByRole("button", { name: "Save" }))).toBe(true);
    await select("From", "23:30");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ quietHours: { start: "23:30", end: "07:00" } }));
    expect(await screen.findByText("23:30 to 07:00")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Time zone: Jakarta. Change it in General.")).toBeNull());
    expect(isOn(await device("Quiet hours"))).toBe(false);
  });

  it("shows its controls only after the parts above have their size", async () => {
    let answer: (devices: unknown[]) => void = () => {};
    open({}, { listNotificationDevices: () => new Promise((resolve) => (answer = resolve)) });
    await card("Needs you");
    expect(screen.queryAllByRole("switch")).toEqual([]);
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Send a test" })).toBeNull();
    await act(async () => answer([PIXEL]));
    expect(await device("Pixel 9")).toBeTruthy();
    expect(await device("Quiet hours")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send a test" })).toBeTruthy();
  });
});

describe("`Send a test` (#237)", () => {
  const send = (answer: () => Promise<unknown>, devices: unknown[] = []) =>
    open({}, { sendTestNotification: answer, listNotificationDevices: async () => devices });

  it.each([
    [{ sent: 3, closed: 0, failed: 0 }, "Test sent to 3 devices", "Nothing there? Check the device settings."],
    [{ sent: 1, closed: 1, failed: 0 }, "Test sent to 1 device", "A Desktop is not open."],
    [{ sent: 0, closed: 2, failed: 1 }, "No device got the test", "2 Desktops are not open. 1 device did not get it."],
    [{ sent: 0, closed: 0, failed: 0 }, "No device is on", "Turn on a device first."],
  ])("says how many devices got it: %j", async (result, title, description) => {
    send(async () => result);
    await press("Send a test");
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByText(description)).toBeTruthy();
  });

  it("says that another Desktop can take some time", async () => {
    send(async () => ({ sent: 2, closed: 0, failed: 0 }), [DESKTOP]);
    await press("Send a test");
    expect(await screen.findByText("A Desktop can take 30 seconds.")).toBeTruthy();
  });

  it("shows the limit of the server, and one test at a time", async () => {
    let refuse: (error: Error) => void = () => {};
    const answer = vi.fn(() => new Promise((_, reject) => (refuse = reject)));
    send(answer);
    await press("Send a test");
    fireEvent.click(await screen.findByRole("button", { name: /Sending…/ }));
    expect(answer).toHaveBeenCalledTimes(1);
    await act(async () => refuse(new ApiError(429, "rate_limited", "Too many tries. Wait 9 minutes.")));
    expect(await screen.findByText("Couldn’t send a test")).toBeTruthy();
    expect(screen.getByText("Too many tries. Wait 9 minutes.")).toBeTruthy();
  });

  it("is not there with `Nothing`", async () => {
    open();
    expect(await screen.findByRole("button", { name: "Send a test" })).toBeTruthy();
    fireEvent.click(await card("Nothing"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send a test" })).toBeNull());
    expect(await device("Quiet hours")).toBeTruthy();
  });
});
