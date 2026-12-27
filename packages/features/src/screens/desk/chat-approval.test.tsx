// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

const at = new Date().toISOString();
const note = `start ${"long ".repeat(200)}end`;

/** A server with one Approval from chat. A test changes `row` as a second session does. */
function server(
  input: unknown = { calendar: "Work", start_time: "09:00", place: "", guests: null, title: "Sync", note },
) {
  const row = {
    id: "apr_1",
    toolName: "calendar_create",
    actionClass: "write",
    summary: "Add Sync to the calendar",
    input,
    status: "pending",
    createdAt: at,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  } as Record<string, unknown>;
  const desk = { state: "open" };
  const item = () => ({
    id: "desk_1",
    type: "approval",
    botId: BOT.id,
    refId: "apr_1",
    title: "Add Sync to the calendar",
    body: "Approve or deny within 24 hours.",
    state: desk.state,
    meta: { source: "Chat", waitingSince: at },
    createdAt: at,
    updatedAt: at,
  });
  const resolveApproval = vi.fn();
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listDesk: async () => ({
      needsYou: desk.state === "open" ? [item()] : [],
      doneWhileAway: desk.state === "open" ? [] : [item()],
    }),
    listApprovals: async () => [{ ...row }],
    resolveApproval,
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
  return { row, desk, resolveApproval };
}
const text = () => document.body.textContent;

it("shows every field, and the first result after an answer from a second session", async () => {
  const s = server();
  const approve = await screen.findByRole("button", { name: "Approve" });
  for (const value of ["Calendar: Work", "Start time: 09:00", "Place: Empty", "Guests: None", "Title: Sync", note])
    expect(text()).toContain(value);
  s.resolveApproval.mockImplementation(async () => {
    Object.assign(s.row, { status: "denied" });
    s.desk.state = "resolved";
    throw new ApiError(409, "conflict", "Already answered");
  });
  fireEvent.click(approve);
  expect(await screen.findByText("You denied · Nothing changed")).toBeTruthy();
  await waitFor(() => expect(text()).toContain("Done while you were away"));
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getAllByText("Add Sync to the calendar")).toHaveLength(1);
  expect(s.resolveApproval).toHaveBeenCalledTimes(1);
});

it("shows an expired Approval with no answer buttons", async () => {
  const s = server();
  await screen.findByRole("button", { name: "Approve" });
  Object.assign(s.row, { status: "expired" });
  s.desk.state = "expired";
  fireEvent(window, new Event("visibilitychange"));
  expect(await screen.findByText("No answer in 24 hours, so nothing changed.")).toBeTruthy();
  expect(text()).toContain("Done while you were away");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).not.toContain("Deny");
  expect(text()).not.toContain("Approve or deny within 24 hours.");
});
