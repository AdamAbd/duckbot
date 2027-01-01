// @vitest-environment jsdom
import type { ComputersView, ComputerView, DesktopView, DetectedAgent } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const codex: DetectedAgent = { agent: "codex", installed: true, login: "signed_in", authMethods: [] };
const claude: DetectedAgent = { ...codex, agent: "claude-code" };
const desktop = (d: Partial<DesktopView>): DesktopView => ({
  id: "dsk_1",
  name: "MacBook Pro",
  color: "violet",
  platform: "macos",
  appVersion: null,
  presence: "online",
  pairedAt: NOW,
  lastSeenAt: NOW,
  folders: [],
  foldersUpdatedAt: null,
  agents: [codex],
  agentsCheckedAt: NOW,
  activeRuns: 0,
  ...d,
});
const box = (b: Partial<ComputerView> = {}): ComputerView => ({
  account: "PRIMARY",
  hasKey: true,
  status: "running",
  computer: { id: "cmp_1", name: "duckbot-box", color: "cyan", autoPauseMinutes: 30, createdAt: NOW },
  agents: [codex],
  checkedAt: NOW,
  ...b,
});
const NO_BOX = box({ hasKey: false, status: "none", computer: null, agents: [] });
const view = (desktops: DesktopView[], computer = NO_BOX): ComputersView => ({
  desktops,
  computer,
  sandboxes: [computer],
});

function open(search: string, computers: ComputersView | (() => Promise<ComputersView>), methods: object = {}) {
  const href = { current: "" };
  const client = fakeClient({
    listVendors: async () => [],
    getModelSlots: async () => ({ main: null, background: null, backup: null, codex: { model: "gpt-6-sol" } }),
    getModelFavorites: async () => [],
    listMcpServers: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    getComputers: typeof computers === "function" ? computers : async () => computers,
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/?settings=models${search}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}
const rows = async (name: RegExp) =>
  (await screen.findAllByRole("button", { name })).map((row) => row.textContent?.replace(/\s+/g, " "));

it("shows one row for each Coding Agent on each computer, with the name and color of the computer", async () => {
  const href = open(
    "",
    view([desktop({ agents: [codex, claude, { ...claude, agent: "agy", installed: false }] })], box()),
  );
  expect(await rows(/^(Claude Code|Codex|Antigravity)/)).toEqual([
    "Claude CodeMacBook Pro",
    "CodexMacBook Pro",
    "Codexduckbot-box",
  ]);
  const row = screen.getByRole("button", { name: /^Codex.*duckbot-box/ });
  expect(row.querySelector("[data-color]")?.getAttribute("data-color")).toBe("cyan");
  fireEvent.click(row);
  expect(await screen.findByText("Coding agent from OpenAI")).toBeTruthy();
  expect(href.current).toContain("settings=models");
  expect(href.current).toContain("agent=codex");
  expect(href.current).toContain("computer=cmp_1");
});

it("has no row without a paired computer, and opens Computers", async () => {
  const href = open("", view([]));
  expect(await screen.findByText("No coding agent yet")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Codex/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open Computers" }));
  expect(href.current).toContain("settings=computers");
});

it.each([
  ["an offline Desktop", view([desktop({ presence: "offline" })]), "CodexMacBook Pro· Offline"],
  ["a sleeping Desktop", view([desktop({ presence: "asleep" })]), "CodexMacBook Pro· Asleep"],
  [
    "a Computer that does not answer",
    view([], box({ status: "error", problem: "unreachable" })),
    "Codexduckbot-box· Offline",
  ],
  ["a Computer without its key", view([], box({ hasKey: false })), "Codexduckbot-box· Offline"],
  ["a paused Computer", view([], box({ status: "paused" })), "Codexduckbot-box· Paused"],
])("shows the state of %s", async (_name, computers, text) => {
  open("", computers);
  expect(await rows(/^Codex/)).toEqual([text]);
});

it("opens Computers from the Coding Agent options", async () => {
  const href = open("&agent=codex&computer=dsk_2", view([desktop({ id: "dsk_2" })]));
  const options = await screen.findByRole("button", { name: "Codex options" });
  fireEvent.keyDown(options, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Open Computers" }));
  expect(href.current).toContain("settings=computers");
});

it("shows one computer, its sign-in state, and its Models", async () => {
  const detectDesktopAgents = vi.fn(async () => desktop({}));
  const other = desktop({ id: "dsk_2", name: "Mac mini", agents: [{ ...codex, login: "signed_out" }] });
  open("&agent=codex&computer=dsk_2", view([desktop({}), other]), { detectDesktopAgents });
  expect(await screen.findByRole("heading", { name: "Codex" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Mac mini.*Not signed in/ })).toBeTruthy();
  expect(screen.queryByText("MacBook Pro")).toBeNull();
  expect(screen.getByText("CLI default")).toBeTruthy();
  expect(await screen.findByText("gpt-6-sol")).toBeTruthy();
  expect(screen.getByText("Chat only")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(detectDesktopAgents).toHaveBeenCalledWith("dsk_2"));
});

it("tells the User about a paired computer that nobody checked", async () => {
  open("", view([], box({ agents: [], checkedAt: null })));
  expect(await screen.findByText(/A computer is not checked yet/)).toBeTruthy();
});

it("checks a Computer that runs, and never asks the server to wake it", async () => {
  const computerAction = vi.fn(async () => box());
  open("&agent=codex&computer=cmp_1", view([], box()), { computerAction });
  fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(computerAction).toHaveBeenCalled());
  expect(computerAction.mock.calls[0]).toEqual([{ action: "detect", account: "PRIMARY", wake: false }]);
});

it("does not wake a paused Computer when the User refreshes", async () => {
  const computerAction = vi.fn();
  const getComputers = vi.fn(async () => view([], box({ status: "paused", agents: [claude] })));
  open("&agent=claude-code&computer=cmp_1", getComputers, { computerAction });
  expect(await screen.findByText("Paused · Signed in")).toBeTruthy();
  for (const model of ["Sonnet", "Opus", "Haiku"]) expect(screen.getByText(model)).toBeTruthy();
  const before = getComputers.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(getComputers.mock.calls.length).toBeGreaterThan(before));
  expect(computerAction).not.toHaveBeenCalled();
});

it.each([
  "&agent=codex",
  "&agent=codex&computer=dsk_other",
  "&agent=nothing&computer=dsk_1",
  "&agent=agy&computer=dsk_1",
])("shows the same way back to Models for %s", async (address) => {
  const href = open(address, view([desktop({})]));
  const text = await screen.findByText("This address does not open a coding agent of yours.");
  expect(within(text.closest("[role=dialog]")!).queryByText("MacBook Pro")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back to Models" }));
  expect(await screen.findByRole("button", { name: /^Codex.*MacBook Pro/ })).toBeTruthy();
  expect(href.current).not.toMatch(/agent=|computer=/);
});
