// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { DeskScreen } from "./desk-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

it("shows the command and the computer of a Coding Agent Approval in Desk before the User can approve it", async () => {
  const at = new Date().toISOString();
  const command = `echo ${"long ".repeat(900)}&& echo the-end`;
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
          title: "Claude Code: Run the tests",
          body: "Approve or deny within 24 hours.",
          state: "open",
          meta: { source: "Coding Agent", toolName: "coding_agent" },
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
        toolName: "coding_agent",
        actionClass: "execute",
        summary: "Claude Code: Run the tests",
        input: {
          tool: "Bash",
          detail: command,
          complete: true,
          place: {
            agent: "claude-code",
            computer: "MacBook Pro",
            folder: "/Users/sam/Code/duckbot",
            branch: { kind: "name", name: "duckbot/run_1" },
            account: "api_key",
          },
        },
        inputHash: "h",
        kind: "generic",
        status: "pending",
        createdAt: at,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        resolvedAt: null,
      },
    ],
  });
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
  expect(await screen.findByRole("button", { name: "Approve" })).toBeTruthy();
  for (const text of [command, "MacBook Pro", "/Users/sam/Code/duckbot", "duckbot/run_1", "Your API key"]) {
    expect(document.body.textContent).toContain(text);
  }
});
