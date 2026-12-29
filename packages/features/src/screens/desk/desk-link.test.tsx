// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { NavigationProvider, parseSearch, resolveHref } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

const at = new Date().toISOString();
const item = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  type: "approval",
  botId: BOT.id,
  refId: `apr_${id}`,
  title: `Send ${id}`,
  body: "Approve or deny within 24 hours.",
  state: "open",
  meta: { source: "Chat" },
  createdAt: at,
  updatedAt: at,
  ...more,
});
const approval = (id: string, status = "pending") => ({
  id: `apr_${id}`,
  toolName: "echo_send",
  actionClass: "send",
  summary: `Send ${id}`,
  input: {},
  status,
  createdAt: at,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
});

let server: {
  open: object[];
  done: object[];
  closed: Array<{ id: string }>;
  approvals: object[];
  failsToClose?: boolean;
};
beforeEach(() => void (server = { open: [], done: [], closed: [], approvals: [] }));

function openLink(href: string) {
  const resolveApproval = vi.fn();
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listDesk: async () => ({ needsYou: server.open, doneWhileAway: server.done }),
    listApprovals: async () => server.approvals,
    getDeskItem: async (id: string) => {
      const found = server.closed.find((i) => i.id === id);
      if (!found) throw new ApiError(404, "not_found", "Not found");
      return found;
    },
    dismissDeskItem: async (id: string) => {
      if (server.failsToClose) throw new Error("failed");
      server.closed.push(...(server.done as Array<{ id: string }>).filter((i) => i.id === id));
      server.done = (server.done as Array<{ id: string }>).filter((i) => i.id !== id);
      return { ok: true };
    },
    resolveApproval,
  });
  const url = { current: href };
  let open: (href: string) => void = () => {};
  function App() {
    const [now, setNow] = useState(href);
    url.current = now;
    open = setNow;
    const { pathname, search } = new URL(now, "http://test");
    const state = { pathname, search: parseSearch(search), hash: "" };
    return (
      <NavigationProvider value={{ ...state, navigate: (to) => setNow(resolveHref(state, to)), back: () => {} }}>
        <DeskScreen />
      </NavigationProvider>
    );
  }
  render(
    <Providers client={client}>
      <App />
    </Providers>,
  );
  return { url, open: (to: string) => open(to), resolveApproval };
}
const outlined = () => document.querySelector(".ring-2")?.textContent ?? null;
const text = () => document.body.textContent;

it("outlines the card of the link, and the link alone answers nothing", async () => {
  server.open = [item("a"), item("b")];
  server.approvals = [approval("a"), approval("b")];
  const { resolveApproval } = openLink("/desk?item=b");
  await waitFor(() => expect(outlined()).toContain("Send b"));
  expect(await screen.findAllByRole("button", { name: "Approve" })).toHaveLength(2);
  expect(outlined()).not.toContain("Send a");
  expect(resolveApproval).not.toHaveBeenCalled();
});

it("shows the result of an answered item that the User closed, also by the id of its Approval", async () => {
  server.closed = [item("a", { id: "apr_a", state: "resolved" })];
  server.approvals = [approval("a", "denied")];
  const { url } = openLink("/desk?item=apr_a");
  await waitFor(() => expect(outlined()).toContain("You denied"));
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  await waitFor(() => expect(url.current).toBe("/desk"));
  expect(await screen.findByText("All caught up")).toBeTruthy();
});

it.each([
  ["approval", "resolved", "This was already answered."],
  ["approval", "expired", "No answer in 24 hours."],
  ["profile-proposal", "resolved", "This was already answered."],
  ["missed-run", "resolved", "This was already answered."],
])("shows a clear message for a %s that is %s and has no saved result", async (type, state, message) => {
  server.closed = [item("a", { type, state })];
  openLink("/desk?item=a");
  expect(await screen.findByText(message)).toBeTruthy();
  expect(text()).not.toContain("Approve or deny");
});

it("keeps an item closed after Got it on its link", async () => {
  server.done = [item("a", { state: "resolved" })];
  server.approvals = [approval("a", "approved")];
  const { url, open } = openLink("/desk?item=a");
  await waitFor(() => expect(outlined()).toContain("You approved"));
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(await screen.findByText("All caught up")).toBeTruthy();
  await act(async () => new Promise((r) => setTimeout(r, 50)));
  expect(text()).not.toContain("Send a");
  // The same link later shows the result again.
  expect(url.current).toBe("/desk");
  act(() => open("/desk?item=a"));
  await waitFor(() => expect(outlined()).toContain("You approved"));
});

it("keeps the card and says it when Got it fails", async () => {
  server.closed = [item("a", { state: "resolved" })];
  server.approvals = [approval("a", "denied")];
  server.failsToClose = true;
  const { url } = openLink("/desk?item=a");
  await waitFor(() => expect(outlined()).toContain("You denied"));
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(await screen.findByText("Couldn't close this item. Try again.")).toBeTruthy();
  expect(url.current).toBe("/desk?item=a");
});

it("shows a message for an item that does not exist, above the rest of Desk", async () => {
  server.open = [item("b")];
  server.approvals = [approval("b")];
  const { url } = openLink("/desk?item=gone");
  expect(await screen.findByText("Item no longer available")).toBeTruthy();
  expect(await screen.findByText("Send b")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show all of Desk" }));
  await waitFor(() => expect(url.current).toBe("/desk"));
  expect(screen.queryByText("Item no longer available")).toBeNull();
});
