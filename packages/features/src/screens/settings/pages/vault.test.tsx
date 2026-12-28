// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { lastUse } from "../catalog";
import { SettingsHost } from "../settings-host";
import { MemoryNavigation, NOW, Providers, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const HINT = "••••a1b2";
const secret = (name: string, more: object = {}) => ({
  id: `sec_${name}`,
  name,
  kind: "tool",
  vendor: null,
  backend: "built-in",
  binding: { host: "api.example.com", header: "authorization", scheme: "Bearer " },
  hint: HINT,
  lastUsedOn: null as string | null,
  available: true,
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});
const ANTHROPIC = secret("ANTHROPIC_API_KEY", { kind: "model-key", vendor: "anthropic", backend: "infisical" });
const COMPOSIO = secret("COMPOSIO_API_KEY", { kind: "composio-key", backend: "infisical" });
const ACME = secret("ACME_TOKEN");
const infisical = { siteUrl: "https://app.infisical.com", projectId: "project-a" };

function open(secrets: object[], connected: boolean, methods: Parameters<typeof fakeClient>[0] = {}) {
  const client = fakeClient({
    listSecrets: async () => secrets,
    getVaultStatus: async () => ({ defaultBackend: "built-in", infisical: connected ? infisical : null }),
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    listMcpServers: async () => [],
    listVendors: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial="/?settings=vault">
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const choose = async (options: string, item: string) => {
  fireEvent.click(await screen.findByRole("button", { name: options }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const row = (title: string) =>
  screen
    .getAllByText(title)
    .map((el) => el.closest('[role="listitem"]')?.textContent)
    .find(Boolean);

it("shows what uses each Secret and the last use, and Infisical as one row", async () => {
  open([{ ...ANTHROPIC, lastUsedOn: "2020-01-02" }, ACME], true);
  await screen.findByText("Anthropic key");
  expect(row("Anthropic key")).toContain("Models · Used 2 Jan 2020");
  expect(row("ACME_TOKEN")).toContain("Tools · Not used yet");
  expect(row("Infisical")).toContain("Connected");
  expect(screen.getByRole("radio", { name: "Duck Bot Vault" })).toBeTruthy();
  // Not even the last characters of a value.
  expect(document.body.textContent).not.toContain("a1b2");
});

it("writes the last use as a date of the User", () => {
  const now = new Date(2026, 11, 28, 0, 30);
  expect(lastUse(null, now)).toBe("Not used yet");
  expect(lastUse("2026-12-29", now)).toBe("Used today");
  expect(lastUse("2026-12-28", now)).toBe("Used today");
  expect(lastUse("2026-12-27", now)).toBe("Used yesterday");
  expect(lastUse("2026-12-26", now)).toBe("Used 2 days ago");
  expect(lastUse("2026-11-01", now)).toBe("Used 1 Nov");
});

it("searches by name and by what uses the Secret, never by a value", async () => {
  open([ANTHROPIC, ACME], false);
  fireEvent.click(await screen.findByRole("button", { name: "Search Secrets" }));
  const search = (value: string) =>
    fireEvent.change(screen.getByRole("searchbox", { name: /^Search Secrets/ }), { target: { value } });
  search("models");
  expect(screen.getByText("Anthropic key")).toBeTruthy();
  expect(screen.queryByText("ACME_TOKEN")).toBeNull();
  search("a1b2");
  expect(screen.getByText("No Secrets found")).toBeTruthy();
});

it("has its own state for an empty Vault", async () => {
  open([], false);
  expect(await screen.findByText("No Secrets yet")).toBeTruthy();
  fireEvent.click(button("Add secret"));
  expect(await screen.findByRole("dialog", { name: "Add secret" })).toBeTruthy();
});

it("changes nothing after Cancel, and keeps the row with a retry when Infisical does not delete", async () => {
  const reason = "Infisical did not answer. Try again.";
  const deleteSecret = vi.fn(async (_id: string, _keepValue?: boolean) => {
    if (deleteSecret.mock.calls.length === 1) throw new ApiError(409, "conflict", reason);
    return { ok: true };
  });
  open([ANTHROPIC], true, { deleteSecret });
  await choose("Anthropic key options", "Delete");
  let dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("from Vault and from Infisical");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(deleteSecret).not.toHaveBeenCalled();

  await choose("Anthropic key options", "Delete");
  dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  expect((await within(dialog).findByRole("alert")).textContent).toBe(reason);
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(row("Anthropic key")).toContain(`Not deleted. ${reason}`));
  expect(deleteSecret).toHaveBeenCalledOnce();

  fireEvent.click(await screen.findByRole("button", { name: "Try to delete Anthropic key again" }));
  dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(deleteSecret.mock.calls).toEqual([
    [ANTHROPIC.id, false],
    [ANTHROPIC.id, false],
  ]);
});

it("names the Secrets that stop before it disconnects Infisical", async () => {
  const disconnectInfisical = vi.fn(async () => ({ defaultBackend: "built-in", infisical: null }));
  const gone = secret("OLD_TOKEN", { backend: "infisical", available: false });
  open([ANTHROPIC, COMPOSIO, ACME, gone], true, { disconnectInfisical });
  await choose("Infisical options", "Disconnect");
  const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Infisical?" });
  expect(dialog.textContent).toContain("Anthropic key and Composio key stop working. Their values stay in Infisical.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  await waitFor(() => expect(row("Infisical")).toContain("Not connected"));
  expect(disconnectInfisical).toHaveBeenCalledOnce();
});

it("removes only the row of a Secret that is not available", async () => {
  const deleteSecret = vi.fn(async () => ({ ok: true }));
  open([{ ...ANTHROPIC, available: false }], false, { deleteSecret });
  await screen.findByText("Anthropic key");
  expect(row("Anthropic key")).toContain("Not available");
  await choose("Anthropic key options", "Remove from list");
  const dialog = await screen.findByRole("alertdialog", { name: "Remove Anthropic key?" });
  expect(dialog.textContent).toContain("Its value stays in Infisical.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(deleteSecret).toHaveBeenCalledWith(ANTHROPIC.id, true));
});

it.each([
  [true, "infisical"],
  [false, undefined],
])("replaces a value (available: %s)", async (available, backend) => {
  const saveSecret = vi.fn(async (_body: object) => ({}));
  open([{ ...ANTHROPIC, available }], available, { saveSecret });
  await choose("Anthropic key options", "Replace value");
  fireEvent.change(await screen.findByLabelText("New value"), { target: { value: "sk-new-fake-0001" } });
  fireEvent.click(button("Save"));
  await waitFor(() => expect(screen.queryByLabelText("New value")).toBeNull());
  const { name, kind, vendor, binding } = ANTHROPIC as Record<string, unknown>;
  expect(saveSecret.mock.calls[0]![0]).toEqual({
    name,
    kind,
    vendor,
    binding,
    value: "sk-new-fake-0001",
    ...(backend ? { backend } : {}),
  });
  expect(document.body.innerHTML).not.toContain("sk-new-fake-0001");
});
