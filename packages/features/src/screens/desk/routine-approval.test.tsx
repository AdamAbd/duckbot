// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

const watchUrl = `https://example.org/${"long/".repeat(60)}end`;
const ROUTINE = {
  toolName: "create_routine",
  summary: "Create a Routine: Morning brief",
  input: {
    title: "Morning brief",
    prompt: "Summarize my inbox",
    schedule: "0 7 * * 1-5",
    timezone: "Asia/Jakarta",
    execution: "cloud",
    watchUrl,
  },
  shown: ["Summarize my inbox", "Every weekday at 07:00", "Asia/Jakarta", watchUrl],
};
const TRIGGER = {
  toolName: "create_trigger",
  summary: "Add a Trigger: New issue",
  input: {
    app: "github",
    event: "GITHUB_ISSUE_ADDED",
    title: "New issue",
    prompt: `Read it. ${"More. ".repeat(100)}The end`,
    debounceMs: 60_000,
  },
  shown: ["GitHub", "GITHUB_ISSUE_ADDED", BOT.name, "What the Bot does", `${"More. ".repeat(100)}The end`],
};

it.each([
  ["Routine", ROUTINE],
  ["Trigger", TRIGGER],
])("shows every value of a %s change in Desk before the User can approve it", async (_name, change) => {
  const { toolName, summary, input } = change;
  const at = new Date().toISOString();
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const resolveApproval = vi.fn().mockResolvedValue({});
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listDesk: async () => ({
      needsYou: [
        {
          id: "desk_1",
          type: "approval",
          botId: BOT.id,
          refId: "apr_1",
          title: summary,
          body: "Approve or deny within 24 hours.",
          state: "open",
          meta: { toolName },
          createdAt: at,
          updatedAt: at,
        },
      ],
      doneWhileAway: [],
    }),
    listApprovals: async () => [
      {
        id: "apr_1",
        botId: BOT.id,
        threadId: "main",
        runId: "run_1",
        toolName,
        actionClass: "read",
        summary,
        input,
        inputHash: "h",
        kind: "server-tool-approval",
        status: "pending",
        createdAt: at,
        expiresAt: later,
        resolvedAt: null,
      },
    ],
    resolveApproval,
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
  const approve = await screen.findByRole("button", { name: "Approve" });
  for (const text of change.shown) {
    expect(document.body.textContent).toContain(text);
  }
  fireEvent.click(approve);
  await waitFor(() =>
    expect(resolveApproval).toHaveBeenCalledWith(BOT.slug, "apr_1", expect.objectContaining({ approved: true })),
  );
});
