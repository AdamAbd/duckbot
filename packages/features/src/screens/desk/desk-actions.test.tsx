// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

const item = (type: string, state: string, title: string, meta = {}) => ({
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

it("keeps each Desk action, with the main action first", async () => {
  const dismissDeskItem = vi.fn(async () => ({}));
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    dismissDeskItem,
    listApprovals: async () => [
      {
        id: "ref_Approval",
        toolName: "calendar_create",
        actionClass: "write",
        summary: "Approval",
        input: {},
        status: "pending",
        createdAt: NOW,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
      {
        id: "ref_Old approval",
        toolName: "calendar_create",
        actionClass: "write",
        summary: "Old approval",
        input: {},
        status: "expired",
        createdAt: NOW,
        expiresAt: NOW,
      },
    ],
    listDesk: async () => ({
      needsYou: [
        item("approval", "open", "Approval", { toolName: "calendar_create" }),
        item("missed-run", "open", "Missed"),
        item("profile-proposal", "open", "Proposal"),
        item("usage-warning", "open", "Runs"),
        item("usage-warning", "open", "Agent limit", { source: "coding-agent" }),
      ],
      doneWhileAway: [
        item("approval", "expired", "Old approval"),
        item("routine", "done", "Routine"),
        item("dreaming", "done", "Dream"),
        item("data-download", "open", "Your file is ready", { result: "ready" }),
        item("data-download", "expired", "Old file", { result: "ready" }),
        item("data-download", "open", "Could not prepare your file", { result: "failed" }),
      ],
    }),
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
  const card = async (title: string) =>
    within((await screen.findByText(title)).closest<HTMLElement>('[data-slot="thread-card"]')!);
  for (const [title, labels] of [
    ["Approval", ["Approve", "Deny"]],
    ["Missed", ["Run now", "Skip"]],
    ["Proposal", ["Approve", "Deny"]],
    ["Runs", ["Change limit", "Got it"]],
    ["Agent limit", ["View usage", "Got it"]],
    ["Old approval", ["Open chat", "Got it"]],
    ["Routine", ["Open chat", "Got it"]],
    ["Dream", ["See changes", "Got it"]],
    ["Your file is ready", ["Download", "Got it"]],
    ["Old file", ["Prepare a new file", "Got it"]],
    ["Could not prepare your file", ["Try again", "Got it"]],
  ] as const)
    expect((await card(title)).getAllByRole("button").map((b) => b.textContent)).toEqual(labels);
  expect(screen.getByRole("heading", { name: "Needs you" }).parentElement?.textContent).toBe("Needs you5");
  fireEvent.click((await card("Routine")).getByRole("button", { name: "Got it" }));
  await waitFor(() => expect(dismissDeskItem).toHaveBeenCalled());
});
