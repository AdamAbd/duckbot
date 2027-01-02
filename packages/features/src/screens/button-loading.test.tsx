// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Toaster } from "@duckbot/ui";
import { NavigationProvider } from "../navigation";
import { NewOverlay } from "./bots/new-dialog";
import { ConsentScreen } from "./control-plane/consent-screen";
import { KeyDialog } from "./settings/key-guide";
import { ConfirmDialog, ErrorState } from "./settings/parts";
import { AccountPage } from "./settings/pages/account";
import { EmailSection } from "./settings/pages/email";
import { BOT, Providers, USER, fakeClient, stubDom } from "./settings/test-utils";
import { NewTaskDialog } from "./tasks/new-task-dialog";

beforeAll(stubDom);
afterEach(cleanup);

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const never = () => new Promise<never>(() => {});

describe("a dialog whose request cannot stop", () => {
  it("shows Loading, locks Cancel and Esc, and confirms one time", () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    const props = { title: "Remove?", description: "", confirmLabel: "Remove", pendingLabel: "Removing…" };
    render(<ConfirmDialog open pending onConfirm={onConfirm} onOpenChange={onOpenChange} {...props} />);
    fireEvent.click(button("Removing…"));
    fireEvent.click(button("Cancel"));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(button("Cancel").disabled).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("New task sends one request for a click and a second Enter", async () => {
    const createTask = vi.fn(never);
    const onOpenChange = vi.fn();
    render(
      <Providers client={fakeClient({ listBots: async () => [BOT], createTask })}>
        <NewTaskDialog open onOpenChange={onOpenChange} defaultBot={BOT.slug} />
      </Providers>,
    );
    const title = screen.getByRole("textbox", { name: "Title" });
    fireEvent.change(title, { target: { value: "Write the plan" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "Creating…" })).toBeTruthy();
    fireEvent.keyDown(title, { key: "Enter" });
    fireEvent.click(button("Creating…"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(createTask).toHaveBeenCalledOnce();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

it("a form that failed sends one request for a second Enter, then the button comes back", async () => {
  let fail!: (error: Error) => void;
  const updateMe = vi.fn(() => new Promise((_, reject) => (fail = reject)));
  render(
    <Providers client={fakeClient({ me: async () => ({ user: USER, bots: [BOT] }), updateMe })}>
      <NavigationProvider value={{ pathname: "/", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <AccountPage params={{ edit: "name" }} open={() => {}} onSignedOut={() => {}} />
      </NavigationProvider>
    </Providers>,
  );
  await screen.findByText(USER.name);
  const name = await screen.findByRole("textbox", { name: "Name" });
  fireEvent.change(name, { target: { value: "Ada" } });
  for (const calls of [1, 2]) {
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(updateMe).toHaveBeenCalledTimes(calls));
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeTruthy();
    fireEvent.keyDown(name, { key: "Enter" });
    fail(new Error("The server did not answer."));
    expect(await screen.findByText("The server did not answer.")).toBeTruthy();
    await waitFor(() => expect(button("Save").hasAttribute("aria-busy")).toBe(false));
    expect(updateMe).toHaveBeenCalledTimes(calls);
  }
});

it("Account stays open when its refresh fails without a network", async () => {
  const me = vi
    .fn()
    .mockResolvedValueOnce({ user: USER, bots: [BOT] })
    .mockRejectedValue(new TypeError("Failed to fetch"));
  render(
    <Providers client={fakeClient({ me })}>
      <NavigationProvider value={{ pathname: "/", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <AccountPage params={{}} open={() => {}} onSignedOut={() => {}} />
      </NavigationProvider>
    </Providers>,
  );
  await screen.findByText(USER.name);
  act(() => onlineManager.setOnline(false));
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(screen.getByText(USER.name)).toBeTruthy();
});

it("Allow stays locked after the answer, until the browser leaves the page", async () => {
  const decideConsent = vi.fn(async () => ({ url: "https://agent.example/callback" }));
  const openInPlace = vi.fn();
  const search = { client_id: "agent", ba_param: "client_id", sig: "signed" };
  render(
    <Providers
      client={fakeClient({
        consentInfo: async () => ({ name: "Codex", never: "It never reads Secrets.", scopes: [] }),
        decideConsent,
      })}
    >
      <NavigationProvider
        value={{ pathname: "/oauth/consent", search, hash: "", navigate: openInPlace, back: vi.fn() }}
      >
        <ConsentScreen />
      </NavigationProvider>
    </Providers>,
  );
  expect(await screen.findByText("Allow Codex to use Duck Bot?")).toBeTruthy();
  fireEvent.click(button("Deny"));
  expect(await screen.findByRole("button", { name: "Denying…" })).toBeTruthy();
  fireEvent.click(button("Denying…"));
  expect(button("Allow").disabled).toBe(true);
  expect(decideConsent).toHaveBeenCalledOnce();
});

it.each([
  ["an expired link", async () => Promise.reject(new ApiError(400, "bad_request", "x")), "This link has expired"],
  ["Deny without a safe address", async () => ({ url: null }), "Access denied"],
])("the consent page stays open after %s, and offers no second answer", async (_name, decideConsent, title) => {
  const navigate = vi.fn();
  const search = { client_id: "agent", ba_param: "client_id", sig: "signed" };
  const consentInfo = async () => ({ name: "Codex", never: "It never reads Secrets.", scopes: [] });
  render(
    <Providers client={fakeClient({ consentInfo, decideConsent })}>
      <NavigationProvider value={{ pathname: "/oauth/consent", search, hash: "", navigate, back: vi.fn() }}>
        <ConsentScreen />
      </NavigationProvider>
    </Providers>,
  );
  await screen.findByText("Allow Codex to use Duck Bot?");
  fireEvent.click(button("Deny"));
  expect(await screen.findByText(title)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});

it("a key dialog shows Loading and locks Cancel", () => {
  const onClose = vi.fn();
  render(
    <Providers client={fakeClient({})}>
      <KeyDialog service="openai" label="Key" pending onClose={onClose} onSubmit={() => {}} />
    </Providers>,
  );
  expect(button("Saving…").getAttribute("aria-busy")).toBe("true");
  expect(button("Cancel").disabled).toBe(true);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
});

it("a failed key dialog reads its error with the field", () => {
  render(
    <Providers client={fakeClient({})}>
      <KeyDialog service="openai" label="Key" error="The key was refused." onClose={() => {}} onSubmit={() => {}} />
    </Providers>,
  );
  const field = screen.getByLabelText("Key");
  expect(document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "The key was refused.",
  );
});

it("New Bot stays open and locked while it waits", async () => {
  const navigate = vi.fn();
  const createBot = vi.fn(never);
  render(
    <Providers client={fakeClient({ listBots: async () => [BOT], createBot })}>
      <NavigationProvider value={{ pathname: "/", search: { new: "bot" }, hash: "", navigate, back: vi.fn() }}>
        <NewOverlay />
      </NavigationProvider>
    </Providers>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Ada" } });
  fireEvent.click(button("Create"));
  expect(await screen.findByRole("button", { name: "Creating…" })).toBeTruthy();
  fireEvent.click(button("Close"));
  expect(button("Cancel").disabled).toBe(true);
  expect(navigate).not.toHaveBeenCalled();
});

it("a key dialog sends the key once and shows it nowhere", () => {
  const onSubmit = vi.fn();
  render(
    <Providers client={fakeClient({})}>
      <KeyDialog service="openai" label="OpenAI key" onClose={() => {}} onSubmit={onSubmit} />
    </Providers>,
  );
  const field = screen.getByLabelText<HTMLInputElement>("OpenAI key");
  expect([field.type, document.activeElement]).toEqual(["password", field]);
  fireEvent.change(field, { target: { value: "sk-secret-value-1234" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(onSubmit.mock.calls).toEqual([["sk-secret-value-1234"]]);
  expect(screen.getByLabelText<HTMLInputElement>("OpenAI key").value).toBe("");
  expect(document.body.innerHTML).not.toContain("sk-secret-value-1234");
});

it("a retry shows Loading, then the button comes back", async () => {
  let answer!: () => void;
  const onRetry = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
  render(<ErrorState error={new Error("Offline")} onRetry={onRetry} />);
  fireEvent.click(button("Try again"));
  expect(await screen.findByRole("button", { name: "Loading…" })).toBeTruthy();
  fireEvent.click(button("Loading…"));
  expect(onRetry).toHaveBeenCalledOnce();
  answer();
  await waitFor(() => expect(button("Try again").hasAttribute("aria-busy")).toBe(false));
});

it("a failed Remove in Email comes back after the User adds a sender, and shows the error", async () => {
  const settings = {
    configured: true,
    accountEmail: "me@example.test",
    allowedSenders: ["me@example.test", "a@example.test"],
    addresses: [],
    dailyLimitReached: false,
  };
  let fail!: (error: Error) => void;
  const updateEmailSettings = vi.fn(() => new Promise((_, reject) => (fail = reject)));
  render(
    <Providers
      client={fakeClient({ listBots: async () => [BOT], getEmailSettings: async () => settings, updateEmailSettings })}
    >
      <EmailSection params={{}} open={vi.fn()} onSignedOut={vi.fn()} />
      <Toaster />
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  expect(await screen.findByRole("button", { name: "Removing…" })).toBeTruthy();
  expect(button("Add a sender").disabled).toBe(true);
  fail(new Error("The server did not answer."));
  expect(await screen.findByText("The server did not answer.")).toBeTruthy();
  expect(button("Remove").hasAttribute("aria-busy")).toBe(false);
});
