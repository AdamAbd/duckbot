// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { DeskItemType } from "@duckbot/domain";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState, type ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider, parseSearch, resolveHref, type Navigation } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({
  AppPage: ({ children, topBar }: { children: ReactNode; topBar?: ReactNode }) => (
    <>
      {topBar}
      {children}
    </>
  ),
}));

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const CODE_BOT = { ...BOT, id: "bot_2", slug: "code-bot", name: "Code Bot", role: "specialist" as const };
const item = (type: string, title: string, state = "open", meta: Record<string, string> = {}) => ({
  id: `desk_${title}`,
  type,
  botId: BOT.id,
  refId: `ref_${title}`,
  title,
  body: "",
  state,
  meta,
  createdAt: NOW,
  updatedAt: NOW,
});
const REPLY = item("channel-reply", "New replies in #pricing", "open", {
  channel: "pricing",
  threadId: "t1",
  source: "#pricing · 2 replies",
});
const ROUTINE = item("routine", "Brief ready", "resolved");
const MISSED = item("missed-run", "Brief did not run");
const desk = (needsYou: unknown[], doneWhileAway: unknown[] = []) => ({ needsYou, doneWhileAway });

function open(href: string, methods: Parameters<typeof fakeClient>[0]) {
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT, CODE_BOT] }),
    listBots: async () => [BOT, CODE_BOT],
    ...methods,
  });
  const at = { href };
  function App() {
    const [url, setUrl] = useState(href);
    at.href = url;
    const nav = useMemo<Navigation>(() => {
      const u = new URL(url, "http://test");
      const state = { pathname: u.pathname, search: parseSearch(u.search), hash: "" };
      return { ...state, navigate: (to) => setUrl(resolveHref(state, to)), back: () => {} };
    }, [url]);
    return (
      <NavigationProvider value={nav}>
        <DeskScreen />
      </NavigationProvider>
    );
  }
  render(
    <Providers client={client}>
      <App />
    </Providers>,
  );
  return at;
}
/** The menu opens with the keyboard: jsdom has no pointer events. */
async function select(group: string, name: string) {
  const button = await screen.findByRole("button", { name: "Filter Desk" });
  fireEvent.click(button);
  const items = within(await screen.findByRole("group", { name: group }));
  fireEvent.click(items.getByRole("menuitemradio", { name }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
}

it("shows only Channel replies for `?type=channel-reply`", async () => {
  const listDesk = vi.fn(async ({ type }: { type?: string }) =>
    desk(
      [],
      [REPLY, ROUTINE].filter((i) => !type || i.type === type),
    ),
  );
  open("/desk?type=channel-reply", { listDesk });
  expect(await screen.findByText(REPLY.title)).toBeTruthy();
  expect(screen.getByText("#pricing · 2 replies")).toBeTruthy();
  expect(screen.queryByText(ROUTINE.title)).toBeNull();
  expect(listDesk.mock.calls).toEqual([[{ type: "channel-reply" }]]);
});

it("has all Bots and all types in one menu, and keeps both filters in the URL", async () => {
  const listDesk = vi.fn(async (_filter: unknown) => desk([MISSED]));
  const at = open("/desk?item=x", { listDesk });
  await screen.findByText(MISSED.title);
  const button = screen.getByRole("button", { name: "Filter Desk" });
  fireEvent.click(button);
  await waitFor(() => expect(screen.getAllByRole("menuitemradio")).toHaveLength(3 + 1 + DeskItemType.options.length));
  const names = screen.getAllByRole("menuitemradio").map((i) => i.textContent);
  expect(names.slice(0, 4)).toEqual(["All bots", "Chief of Staff", "Code Bot", "All types"]);
  expect(names).toContain("Channel replies");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

  await select("Bot", "Code Bot");
  await select("Type", "Missed runs");
  expect(at.href).toBe("/desk?bot=code-bot&type=missed-run");
  await waitFor(() => expect(listDesk).toHaveBeenLastCalledWith({ bot: "code-bot", type: "missed-run" }));
  await select("Type", "All types");
  expect(at.href).toBe("/desk?bot=code-bot");
  fireEvent.click(screen.getByRole("button", { name: "Remove filter: Code Bot" }));
  expect(at.href).toBe("/desk");
});

it("tells a filter with no result from an empty Desk", async () => {
  const at = open("/desk?type=routine", { listDesk: async () => desk([]) });
  expect(await screen.findByText("Nothing matches this filter")).toBeTruthy();
  expect(screen.queryByText("All caught up")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("All caught up")).toBeTruthy();
  expect(at.href).toBe("/desk");
});

it("can remove the filter of a Bot that does not exist", async () => {
  open("/desk?bot=gone", {
    listDesk: async ({ bot }: { bot?: string }) => {
      if (bot) throw new ApiError(404, "not_found", "Bot not found");
      return desk([MISSED]);
    },
  });
  expect(await screen.findByText("Nothing matches this filter")).toBeTruthy();
  expect(screen.queryByText("Could not load Desk")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove filter: gone" }));
  expect(await screen.findByText(MISSED.title)).toBeTruthy();
});

it("tells the User to check the connection, and keeps the filters after `Try again`", async () => {
  const listDesk = vi
    .fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValue(desk([MISSED]));
  const at = open("/desk?bot=code-bot&type=missed-run", { listDesk });
  expect(await screen.findByText("Check your connection, then try again.")).toBeTruthy();
  expect(screen.queryByText("Nothing matches this filter")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(MISSED.title)).toBeTruthy();
  expect(at.href).toBe("/desk?bot=code-bot&type=missed-run");
});

it("shows the error, not a spinner, when the device is offline", async () => {
  onlineManager.setOnline(false);
  const listDesk = vi.fn(async () => desk([MISSED]));
  open("/desk", { listDesk, me: async () => ({ user: USER, bots: [BOT] }) });
  expect(await screen.findByText("Check your connection, then try again.")).toBeTruthy();
  act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(MISSED.title)).toBeTruthy();
  expect(screen.queryByText("Could not load Desk")).toBeNull();
});

const APPROVAL = {
  id: "ref_Send",
  toolName: "calendar_create",
  actionClass: "write",
  summary: "Send",
  input: {},
  status: "pending",
  createdAt: NOW,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};
it.each([
  [item("approval", "Send"), "Approve", "resolveApproval", "Couldn't send your answer. Try again."],
  [item("approval", "Send"), "Deny", "resolveApproval", "Couldn't send your answer. Try again."],
  [MISSED, "Run now", "resolveMissedRun", "Couldn't start the Run. Try again."],
  [MISSED, "Skip", "resolveMissedRun", "Couldn't skip this Run. Try again."],
  [item("profile-proposal", "Hours"), "Approve", "resolveProposal", "Couldn't send your answer. Try again."],
  [item("profile-proposal", "Hours"), "Deny", "resolveProposal", "Couldn't send your answer. Try again."],
  [item("usage-warning", "Runs"), "Got it", "dismissDeskItem", "Couldn't close this item. Try again."],
] as const)("keeps the card %# and shows a message when `%s` fails", async (row, label, method, message) => {
  const answer = vi.fn().mockRejectedValue(new Error("network"));
  open("/desk", {
    listDesk: async () => desk([row]),
    listApprovals: async () => [APPROVAL],
    [method]: answer,
  });
  fireEvent.click(await screen.findByRole("button", { name: label }));
  expect((await screen.findByRole("alert")).textContent).toBe(message);
  const button = await screen.findByRole("button", { name: label });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByText(row.title)).toBeTruthy();
  // Only the User starts it again.
  expect(answer).toHaveBeenCalledTimes(1);
});

it("sends no answer later when the device was offline at the click", async () => {
  const resolveMissedRun = vi.fn().mockRejectedValue(new Error("offline"));
  open("/desk", { listDesk: async () => desk([MISSED]), resolveMissedRun });
  const run = await screen.findByRole("button", { name: "Run now" });
  act(() => onlineManager.setOnline(false));
  fireEvent.click(run);
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start the Run. Try again.");
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(screen.queryByText("Could not load Desk")).toBeNull());
  expect(resolveMissedRun).toHaveBeenCalledTimes(1);
});

it("shows the reason of a refusal, and the saved result when another answer was first", async () => {
  let handled = false;
  const resolveMissedRun = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(409, "conflict", "Today's Run limit is reached"))
    .mockImplementation(async () => {
      handled = true;
      throw new ApiError(409, "conflict", "This Missed Run is already handled");
    });
  open("/desk", {
    listDesk: async () => (handled ? desk([], [{ ...MISSED, state: "resolved" }]) : desk([MISSED])),
    resolveMissedRun,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Run now" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Today's Run limit is reached");
  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  expect(await screen.findByRole("button", { name: "Got it" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows the source on an email and on a Secret request too", async () => {
  const email = {
    ...APPROVAL,
    toolName: "email_send",
    actionClass: "send",
    input: { to: "a@b.co", subject: "Hi", body: "Hello" },
  };
  const resolveApproval = vi.fn().mockRejectedValue(new Error("network"));
  open("/desk", {
    listDesk: async () =>
      desk([item("approval", "Send", "open", { source: "Inbox", waitingSince: NOW }), item("secret-request", "Key")]),
    listApprovals: async () => [email],
    getEmailSettings: async () => ({ dailyLimitReached: false }),
    getSecretRequest: async () => ({
      id: "ref_Key",
      name: "GITHUB_TOKEN",
      kind: "custom",
      vendor: null,
      binding: { host: "api.github.com" },
      status: "pending",
    }),
    resolveApproval,
  });
  expect(await screen.findByText("Inbox · Waiting since 09:00")).toBeTruthy();
  expect(await screen.findByText("Key · Waiting since 09:00")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send your answer. Try again.");
});

it("hides Got it immediately but waits for the server to answer an Approval", async () => {
  let refuse!: (error: Error) => void;
  const pending = new Promise<never>((_, reject) => (refuse = reject));
  const resolveApproval = vi.fn(() => pending);
  open("/desk", {
    listDesk: async () => desk([item("usage-warning", "Runs"), item("approval", "Send")]),
    listApprovals: async () => [APPROVAL],
    dismissDeskItem: () => pending,
    resolveApproval,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
  await waitFor(() => expect(screen.queryByText("Runs")).toBeNull());
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  await waitFor(() => expect(resolveApproval).toHaveBeenCalledOnce());
  expect(screen.queryByText(/You approved/)).toBeNull();
  expect(screen.getByText("Send")).toBeTruthy();
  await act(async () => refuse(new Error("network")));
  expect(await screen.findByRole("button", { name: "Got it" })).toBeTruthy();
  expect(await screen.findAllByText("Couldn't close this item. Try again.")).toHaveLength(1);
});
