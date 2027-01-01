// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient, stubDom } from "../settings/test-utils";
import { BotEditor } from "./bot-editor.web";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import inbox from "../../../../../catalog/inbox-helper.json";
import { loadBot } from "./load-bot";

beforeAll(stubDom);
afterEach(cleanup);

const skills = inbox.skills.map((slug, i) => ({
  id: String(i),
  repo: "adamabd/duckbot",
  path: "catalog/skills/" + slug,
  slug,
  status: "live" as const,
  checks: [{ date: "2026-12-31", name: "Socket" as const, result: "pass" as const }],
}));

it("loads an owner draft only with the checked Duck Bot Skills", () => {
  expect(loadBot(inbox, skills)).toMatchObject({
    name: "Inbox Helper",
    skills: ["0", "1", "2", "3"],
    details: expect.stringContaining("follow up"),
  });
  for (const patch of [
    { repo: "other/duckbot" },
    { path: "other" },
    { checks: [] },
    { status: "draft" as const },
    { checks: [{ date: "2026-12-31", name: "Socket" as const, result: "warn" as const }] },
  ]) {
    expect(() => loadBot(inbox, [{ ...skills[0]!, ...patch }, ...skills.slice(1)])).toThrow();
  }
});

it("lets the owner review a local file before Save creates a draft", async () => {
  const call = vi.fn(async (route: string) => (route === "adminSkills" ? skills : { id: "new-id" }));
  const navigate = vi.fn();
  render(
    <Providers client={fakeClient({ call })}>
      <NavigationProvider value={{ navigate, pathname: "/admin/bots/new", search: {}, hash: "", back: vi.fn() }}>
        <BotEditor />
      </NavigationProvider>
    </Providers>,
  );
  const input = screen.getByLabelText<HTMLInputElement>("Load a Duck Bot draft");
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { files: [{ text: async () => JSON.stringify(inbox) }] } });
  await screen.findByDisplayValue("Inbox Helper");
  expect(call).not.toHaveBeenCalledWith("changeReadyBot", expect.anything());
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/admin/bots/new-id"));
  expect(call).toHaveBeenCalledWith("changeReadyBot", {
    body: { action: "create", draft: { ...inbox, skills: ["0", "1", "2", "3"] } },
  });
});
