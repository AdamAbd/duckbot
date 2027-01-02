// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { Approval, SurfaceCard } from "@duckbot/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { SurfaceCards, memberIndex } from "../bots/surface-parts";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";

beforeAll(stubDom);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const CARD: SurfaceCard = { type: "approval", approvalId: "apr_1", bot: BOT.slug };

/** The card in a Group or a Channel. It is the same `ApprovalBlock` as in chat. */
function show(values: Partial<Approval> = {}) {
  const row = {
    id: "apr_1",
    toolName: "echo_delete",
    actionClass: "destructive",
    summary: "Delete the report",
    input: { id: "report-7" },
    status: "pending",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    ...values,
  } as Approval;
  const server = { row, readFails: false };
  const resolveApproval = vi.fn();
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    getEmailSettings: async () => ({ dailyLimitReached: false }),
    listApprovals: async () => {
      if (server.readFails) throw new ApiError(500, "internal", "No");
      return [{ ...server.row }];
    },
    getRoutine: async () => ({
      routine: { title: "Morning brief", schedule: "0 8 * * *", timezone: "UTC", execution: "cloud" },
      runs: [],
      missed: [],
    }),
    resolveApproval,
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/", search: {}, navigate: () => {} } as never}>
        <SurfaceCards cards={[CARD]} members={memberIndex([])} />
      </NavigationProvider>
    </Providers>,
  );
  return { server, resolveApproval };
}
const labels = () => screen.queryAllByRole("button").map((b) => b.textContent);

it("waits for the server, then shows the saved result, also when the next read fails", async () => {
  const { server, resolveApproval } = show();
  expect((await screen.findByText("Needs your Approval")).className).toContain("text-warning");
  expect(labels()).toEqual(["Approve", "Deny"]);
  const result = screen.getByRole("status");
  expect(result.textContent).toBe("");
  let confirm!: (saved: Approval) => void;
  resolveApproval.mockReturnValue(new Promise((resolve) => (confirm = resolve)));
  fireEvent.click(screen.getByRole("button", { name: "Deny" }));
  expect(await screen.findByText("Denying…")).toBeTruthy();
  expect(labels()).toEqual([]);
  expect(screen.queryByText(/You denied/)).toBeNull();
  server.readFails = true;
  await act(async () => confirm({ ...server.row, status: "denied" }));
  await waitFor(() => expect(result.textContent).toBe("You denied · Nothing was deleted"));
  expect(screen.getByRole("status")).toBe(result);
});

it("stays open with a message when the answer does not reach the server", async () => {
  const { resolveApproval } = show();
  resolveApproval.mockRejectedValue(new TypeError("Failed to fetch"));
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send your answer. Try again.");
  expect(labels()).toEqual(["Approve", "Deny"]);
  expect(resolveApproval).toHaveBeenCalledTimes(1);
});

it("shows the first answer of a second session", async () => {
  const { server, resolveApproval } = show();
  resolveApproval.mockImplementation(async () => {
    server.row = { ...server.row, status: "denied", closedBy: "message" };
    throw new ApiError(409, "conflict", "Approval is denied");
  });
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(await screen.findByText("Not approved · You sent a new message")).toBeTruthy();
  expect(labels()).toEqual([]);
});

it("reads an answer from a different Surface with no click", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { server } = show();
  await screen.findByRole("button", { name: "Approve" });
  server.row = { ...server.row, status: "denied" };
  await act(() => vi.advanceTimersByTimeAsync(10_500));
  await waitFor(() => expect(screen.getByText("You denied · Nothing was deleted")).toBeTruthy());
});

it("loses its buttons at the expiry", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show({ expiresAt: new Date(Date.now() + 5000).toISOString() });
  await screen.findByRole("button", { name: "Approve" });
  const result = screen.getByRole("status");
  await act(() => vi.advanceTimersByTimeAsync(5200));
  expect(screen.getByRole("status")).toBe(result);
  expect(result.textContent).toBe("Approval expired. No answer in 24 hours, so nothing was deleted.");
  expect(screen.getByText("Expired")).toBeTruthy();
  expect(screen.getByText("No answer in 24 hours, so nothing was deleted.")).toBeTruthy();
  expect(labels()).toEqual([]);
});

it("announces a new Routine in the same region only after the server confirms it", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2027-03-26T12:00:00Z") });
  const time = { schedule: "0 8 * * *", timezone: "UTC" };
  const { server, resolveApproval } = show({
    toolName: "create_routine",
    actionClass: "read",
    summary: "Create a Routine: Morning brief",
    input: { title: "Morning brief", prompt: "Check email", execution: "cloud", ...time, choices: [time] },
  });
  const create = await screen.findByRole("button", { name: "Create routine" });
  const result = screen.getAllByRole("status").find((region) => !region.textContent)!;
  let confirm!: (saved: Approval) => void;
  resolveApproval.mockReturnValue(new Promise((resolve) => (confirm = resolve)));
  fireEvent.click(create);
  await screen.findByText("Creating…");
  expect(result.textContent).toBe("");
  server.row = { ...server.row, status: "approved" };
  await act(async () => confirm(server.row));
  await screen.findByRole("button", { name: "Open routine" });
  expect(screen.getByRole("status")).toBe(result);
  expect(result.textContent).toBe("Routine created");
});

it("keeps the exact email on a Live Call Approval", async () => {
  const input = { to: "a@b.c", subject: "Hi", body: "Original", emailThreadId: "t1" };
  show({ runId: "run_live_1", toolName: "send_email", actionClass: "send", input });
  await screen.findByRole("button", { name: "Approve send" });
  expect(labels()).not.toContain("Edit");
  expect(labels()).toContain("Deny");
});

it("sends the edited email only", async () => {
  const input = { to: "a@b.c", subject: "Hi", body: "Old", emailThreadId: "t1" };
  const { server, resolveApproval } = show({ toolName: "send_email", actionClass: "send", input });
  resolveApproval.mockImplementation(async () => ({ ...server.row, status: "approved" }));
  const edit = await screen.findByRole("button", { name: "Edit" });
  expect(edit.closest(".bg-subtle")?.querySelector(".bg-raised")?.textContent).toContain("Subject: Hi");
  expect(edit.className).toContain("ml-auto");
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Email body" }), { target: { value: "New" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(resolveApproval).toHaveBeenCalledTimes(1));
  expect(resolveApproval.mock.calls[0]!.slice(1)).toEqual([
    "apr_1",
    { approved: true, editedArgs: { ...input, body: "New" } },
  ]);
});

it("shows why the server refused a Trigger, and keeps the buttons", async () => {
  const input = {
    app: "github",
    event: "GITHUB_ISSUE_ADDED",
    title: "New issue",
    prompt: "Read it",
    debounceMs: 60_000,
  };
  const summary = "Add a Trigger: New issue";
  const { server, resolveApproval } = show({ toolName: "create_trigger", actionClass: "read", summary, input });
  const text = "GitHub is not connected. Connect it in Settings, then approve again.";
  resolveApproval.mockRejectedValueOnce(new ApiError(400, "bad_request", text));
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect((await screen.findByRole("alert")).textContent).toBe(text);
  expect(labels()).toEqual(["Approve", "Deny"]);
  resolveApproval.mockImplementation(async () => (server.row = { ...server.row, status: "approved" }));
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(`You approved · ${summary}`));
});

const QUESTION = {
  toolkit: "gmail",
  app: "Gmail",
  accounts: [
    { id: "acc_1", name: "Work", identity: "alex@example.com", path: "composio" },
    { id: "acc_2", name: null, identity: "alex.adams@example.com", path: "composio" },
    { id: "acc_3", name: null, identity: null, path: "mcp" },
  ],
};
const question: Partial<Approval> = {
  toolName: "choose_app_account",
  actionClass: "send",
  summary: "Which Gmail should I use?",
  input: QUESTION,
};

it("asks which account, sends the ID of the selected one, and shows the saved answer (#233)", async () => {
  const { server, resolveApproval } = show(question);
  expect(await screen.findByText("Send from")).toBeTruthy();
  expect(screen.getByText("Which Gmail should I use?")).toBeTruthy();
  expect(screen.getByText("Work").closest(".bg-subtle")?.textContent).toContain("Send from");
  expect(labels()).toEqual(["Workalex@example.com", "alex.adams@example.com", "Gmail accountThrough its MCP server"]);
  resolveApproval.mockRejectedValueOnce(new ApiError(400, "bad_request", "This account is not available."));
  fireEvent.click(screen.getByRole("button", { name: /Work/ }));
  expect((await screen.findByRole("alert")).textContent).toBe("This account is not available.");
  resolveApproval.mockImplementation(async () => {
    server.row = { ...server.row, status: "approved", input: { ...QUESTION, account: "acc_1" } };
    return server.row;
  });
  fireEvent.click(screen.getByRole("button", { name: /Work/ }));
  expect(await screen.findByText("You selected Work · alex@example.com")).toBeTruthy();
  expect(resolveApproval.mock.lastCall?.[2]).toMatchObject({ approved: true, account: "acc_1" });
  expect(labels()).toEqual([]);
});

it("an old question has no accounts to select", async () => {
  show({ ...question, expiresAt: new Date(Date.now() - 1000).toISOString() });
  expect(await screen.findByText("No answer in 24 hours, so nothing was sent.")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
  expect(labels()).toEqual([]);
});

it("the Approval card shows the one account that the call uses, and hidden characters as codes (#233)", async () => {
  const accountOf = { app: "Gmail", name: "Work", identity: "alex@example.com\u202E" };
  const input = { slug: "GMAIL_SEND_EMAIL", arguments: { subject: "Hi" }, account: "acc_1", accountOf };
  show({ toolName: "use_app_tool_with_approval", actionClass: "send", input });
  expect(await screen.findByText("From Work · alex@example.com\\u{202e}")).toBeTruthy();
  expect(screen.queryByText(/acc_1/)).toBeNull();
  expect(screen.getByText("Send email").parentElement?.querySelector('[data-slot="app-logo"]')).toBeTruthy();
  expect(labels()).toEqual(["Approve", "Deny"]);
});
