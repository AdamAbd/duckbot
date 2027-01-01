// @vitest-environment jsdom
import { PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { Toaster } from "@duckbot/ui";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, Providers, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const writer = {
  ...BOT,
  id: "bot_2",
  slug: "writer",
  name: "Writer",
  role: "specialist",
  description: "Check my drafts.",
};
function open(path: string, methods: Parameters<typeof fakeClient>[0] = {}, kind: "web" | "mobile" = "web") {
  const href = { current: "" };
  const client = fakeClient({
    listBots: async () => [BOT, writer],
    getShare: async () => null,
    getBotSettings: async () => ({ brain: {}, disabledSkills: ["review"] }),
    getModelSlots: async () => ({
      main: { model: { vendor: "openai", model: "gpt-5.5" }, effort: "high" },
      background: null,
      backup: null,
    }),
    listSkills: async () => [
      { slug: "review", name: "Code review" },
      { slug: "draft", name: "Draft edits" },
    ],
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    activeWork: async () => [],
    ...methods,
  });
  render(
    <Providers client={client}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind }}>
        <MemoryNavigation initial={path} hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  return href;
}

it("uses the same 36 px picture for each phone row and a round search field", async () => {
  open(
    "/desk?settings=bots&show=mine",
    {
      listBots: async () => [BOT, { ...writer, isCopy: true, makerName: "Sam Rivera" }],
      copyUpdate: async () => null,
    },
    "mobile",
  );
  await screen.findByText("Made by Sam Rivera");
  expect(document.querySelectorAll('[data-slot="duck-avatar"][width="36"]')).toHaveLength(2);
  const search = screen.getByRole("searchbox", { name: /^Search (your )?Bots$/ }).closest('[data-slot="input-group"]');
  expect(search?.classList.contains("rounded-full")).toBe(true);
  expect(search?.classList.contains("bg-track")).toBe(true);
});

it("opens Your Bots from the catalog and searches by name", async () => {
  open("/desk?settings=bots&show=mine");
  expect(await screen.findByText("Your Bots")).toBeTruthy();
  expect(await screen.findByText("Chief of Staff")).toBeTruthy();
  const search = screen.getByPlaceholderText("Search your Bots");
  const field = search.closest('[data-slot="input-group"]');
  expect(field?.classList.contains("bg-track")).toBe(true);
  expect(field?.classList.contains("border-transparent")).toBe(true);
  fireEvent.change(search, { target: { value: " WRIT " } });
  expect(screen.queryByText("Chief of Staff")).toBeNull();
  expect(screen.getByText("Writer")).toBeTruthy();
  fireEvent.change(search, { target: { value: "drafts" } });
  expect(screen.getByText("No Bots found")).toBeTruthy();
});

it("opens a Bot by its address and shows its own Skills and Routines", async () => {
  const listRoutines = vi.fn(async () => ({
    routines: [{ id: "r1", title: "Monday summary" }],
    triggers: [],
    agenda: [],
  }));
  const href = open("/desk?settings=bots&bot=writer", { listRoutines });
  expect(await screen.findByText("Check my drafts.")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Skills 1" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Routines 1" })).toBeTruthy();
  expect(listRoutines).toHaveBeenCalledWith({ bot: "writer" });
  fireEvent.click(await screen.findByRole("button", { name: "Open chat" }));
  expect(href.current).toBe("/chat/writer");
});

it("keeps empty Skills and Routines available without zero counters", async () => {
  open("/desk?settings=bots&bot=writer", { listSkills: async () => [] });
  await screen.findByText("Share this Bot");
  expect(screen.queryByRole("button", { name: "Skills 0" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Skills" })).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Routines" })).toBeTruthy();
});

it("preserves a Tasks filter when the User opens a different Bot in Settings", async () => {
  const href = open("/tasks?view=board&bot=chief-of-staff&settings=account");
  fireEvent.click(await screen.findByRole("button", { name: "Bots" }));
  fireEvent.click(await screen.findByText("Your 2 Bots"));
  fireEvent.click(await screen.findByText("Writer"));
  await screen.findByRole("button", { name: "Open chat" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(href.current).toBe("/tasks?view=board&bot=chief-of-staff");
});

it("offers the Bot Panel deletion dialog only for a specialist", async () => {
  const deleteBot = vi.fn(async () => ({ status: "deleted" }));
  const href = open("/chat/chief-of-staff?settings=bots&bot=chief-of-staff&delete=1", {
    deleteBot,
    listBots: async () => (deleteBot.mock.calls.length ? [BOT] : [BOT, writer]),
  });
  await screen.findByRole("button", { name: "Open chat" });
  expect(screen.queryByRole("button", { name: /Delete Bot/ })).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  fireEvent.click(await screen.findByText("Writer"));
  fireEvent.click(await screen.findByRole("button", { name: /Delete Bot/ }));
  const dialog = await screen.findByRole("alertdialog", { name: "Delete Writer?" });
  expect(href.current).toContain("delete=1");
  const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Delete Bot" });
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);
  await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff?settings=bots&show=mine"));
  expect(deleteBot).toHaveBeenCalledWith("writer", "bot_2");
  expect(screen.queryByText("Writer")).toBeNull();
});

it.each([
  ["Models openai", "/chat/writer?panel=profile&view=models"],
  ["Skills 1", "/chat/writer?panel=profile&view=skills"],
  ["Routines", "/routines?bot=writer"],
])("opens %s for the selected Bot", async (label, path) => {
  const href = open("/desk?settings=bots&bot=writer");
  fireEvent.click(await screen.findByRole("button", { name: label }));
  expect(href.current).toBe(path);
});

it("opens the New Bot dialog from Your Bots", async () => {
  const href = open("/desk?settings=bots&show=mine");
  fireEvent.click(await screen.findByRole("button", { name: "New Bot" }));
  expect(href.current).toBe("/chat?new=bot");
});

it("keeps one Bot search and creation button in a narrow window", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  try {
    open("/desk?settings=bots&show=mine&q=writ");
    await screen.findByText("Writer");
    expect(screen.getByRole("searchbox", { name: "Search Bots" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New Bot" })).toBeTruthy();
    expect(screen.queryByText("Chief of Staff")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(["web", "mobile"] as const)("Cancel while checking on %s does not create a link", async (kind) => {
  let finish!: () => void;
  const changeShare = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ action: "check", revision: "ok", issues: [] });
      }),
  );
  open("/desk?settings=bots&bot=writer", { changeShare, getShare: async () => null }, kind);
  fireEvent.click(await screen.findByText("Share this Bot"));
  expect(
    await screen.findByText("Anyone with the link can add a copy. People with the link can see your display name."),
  ).toBeTruthy();
  fireEvent.click(await screen.findByText("Create link"));
  const checking = await screen.findByRole("button", { name: "Checking…" });
  expect(checking.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(screen.getByText("Cancel"));
  finish();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Checking…" })).toBeNull());
  expect(changeShare).toHaveBeenCalledTimes(1);
  expect(changeShare).toHaveBeenCalledWith("writer", { action: "check" });
});

it("keeps the reviewed version in the dialog until the User accepts it", async () => {
  const update = {
    changes: "Checks the invoice date first.",
    version: "a".repeat(64),
    edited: true,
    instructions: "Read the invoice.",
    apps: ["gmail"],
    routines: [{ title: "Check the inbox" }],
    skills: [{ name: "Invoice review", slug: "invoices" }],
    removed: [],
  };
  let accepted = false;
  const copyUpdate = vi.fn(async (_bot: string, input: { action: string }) => {
    if (input.action === "accept") accepted = true;
    return accepted ? null : update;
  });
  open("/desk?settings=bots&show=mine", {
    listBots: async () => [{ ...writer, isCopy: true, makerName: "Sam Rivera" }],
    copyUpdate,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Update" }));
  const dialog = await screen.findByRole("dialog", { name: "Update Writer?" });
  expect(within(dialog).getByText("Checks the invoice date first.")).toBeTruthy();
  expect(within(dialog).getByText("Sam changed 4 things. Your chats and Memory stay.")).toBeTruthy();
  expect(within(dialog).getByText("Your own edits are replaced")).toBeTruthy();
  fireEvent.click(within(dialog).getByText("New instructions"));
  expect(within(dialog).getByText("Read the invoice.")).toBeTruthy();
  expect(within(dialog).getByText("New App: Gmail")).toBeTruthy();
  expect(within(dialog).getByText("New Routine: Check the inbox")).toBeTruthy();
  expect(within(dialog).getByText("Skill: Invoice review")).toBeTruthy();
  fireEvent.click(within(dialog).getByText("Not now"));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Update Writer?" })).toBeNull());
  expect(accepted).toBe(false);
  fireEvent.click(await screen.findByRole("button", { name: "Update" }));
  const again = await screen.findByRole("dialog", { name: "Update Writer?" });
  fireEvent.click(within(again).getByRole("button", { name: "Update" }));
  await waitFor(() =>
    expect(copyUpdate).toHaveBeenCalledWith("writer", { action: "accept", version: update.version, edited: true }),
  );
  await waitFor(() => expect(screen.queryByRole("button", { name: "Update" })).toBeNull());
});

it("opens only Shared Bot links from the selected Desktop server", async () => {
  const href = { current: "" };
  const apiOrigin = "https://duck.example:8443";
  const path = "/share/" + "b".repeat(64);
  render(
    <Providers client={fakeClient({ listBots: async () => [BOT] })}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "desktop", apiOrigin }}>
        <MemoryNavigation initial="/desk?settings=bots&show=mine" hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );
  const input = await screen.findByLabelText("Shared Bot link");
  const submit = (value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Open link" }));
  };
  for (const value of [
    "https://duck.example" + path,
    "https://duck.example:8443@evil.example" + path,
    "https://user@duck.example:8443" + path,
    apiOrigin + path + "?next=1",
    apiOrigin + path + "a",
    path,
  ]) {
    submit(value);
    expect(href.current).toBe("/desk?settings=bots&show=mine");
    expect(screen.getByText("Paste a Shared Bot link from this server.")).toBeTruthy();
  }
  submit(" " + apiOrigin + path + " ");
  expect(href.current).toBe(path);
});

it("previews a Shared Bot in Settings and confirms a renamed copy of that version", async () => {
  const id = "a".repeat(64);
  const version = "b".repeat(64);
  const addCopy = vi.fn(async () => ({ slug: "my-helper" }));
  const href = open("/chat/chief-of-staff?settings=bots&sharedBot=" + id, {
    readShare: async () => ({
      name: "Invoice Helper",
      makerName: "Sam Rivera",
      version,
      instructions: "Check invoices.",
      apps: ["gmail"],
      skills: [],
      routines: [{ title: "Weekly invoice check", schedule: "0 9 * * 1", timezone: "UTC" }],
    }),
    addCopy,
  });
  expect(await screen.findByText("Gmail")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add Bot" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Add Invoice Helper?" }));
  expect(screen.getByText("Made by Sam Rivera")).toBeTruthy();
  expect(screen.getByText("Every Monday at 09:00 · UTC")).toBeTruthy();
  expect(screen.getByText(/Check its instructions before you allow access/)).toBeTruthy();
  expect(dialog.getByText("You get your own copy. Sam can’t see your chats or data.")).toBeTruthy();
  expect(dialog.getByText("Ask for changes")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Edit Bot name" }));
  fireEvent.change(dialog.getByLabelText("Bot name"), { target: { value: "My Helper" } });
  fireEvent.click(dialog.getByRole("button", { name: "Add Bot" }));
  await waitFor(() => expect(href.current).toBe("/chat/my-helper"));
  expect(addCopy).toHaveBeenCalledWith(id, { name: "My Helper", version });
});

it("keeps selected Apps on update and clears the update notice when Stop sharing opens", async () => {
  const id = "c".repeat(64);
  const version = "d".repeat(64);
  const link = { id, version, apps: ["gmail"], copies: 1, url: "https://duck.example/share/" + id };
  const revision = "e".repeat(64);
  const changeShare = vi
    .fn()
    .mockResolvedValueOnce({ action: "check", revision, issues: [] })
    .mockResolvedValueOnce({ action: "saved", link: { ...link, version: "f".repeat(64) } });
  render(<Toaster />);
  open("/desk?settings=bots&bot=writer", { getShare: async () => link, changeShare });
  fireEvent.click(await screen.findByText("Update the shared version"));
  const update = within(await screen.findByRole("dialog", { name: "Update the shared version?" }));
  expect(update.getByText("Gmail")).toBeTruthy();
  fireEvent.click(update.getByRole("button", { name: "Update" }));
  await screen.findByText("Shared version updated");
  expect(changeShare).toHaveBeenCalledWith("writer", {
    action: "publish",
    revision,
    remove: [],
    apps: ["gmail"],
    update: { id, version },
  });
  fireEvent.click(screen.getByText("Stop sharing"));
  await screen.findByText("Stop sharing Writer?");
  expect(screen.getByText(/The person who added a copy keeps it/)).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Shared version updated")).toBeNull());
});

it("shows the fixed Skill source before adding a copy and clears the link on Back", async () => {
  const commitSha = "a".repeat(40);
  const href = open("/chat/chief-of-staff?settings=bots&sharedBot=" + "b".repeat(64), {
    readShare: async () => ({
      name: "Invoice Helper",
      version: "c".repeat(64),
      instructions: "",
      skills: [
        { name: "Find invoices", slug: "find", repo: "acme/tools", path: "skills/find", source: "github", commitSha },
      ],
      routines: [],
    }),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Find invoices/ }));
  expect(screen.getByText("Shared Bot")).toBeTruthy();
  expect(screen.getByText(commitSha)).toBeTruthy();
  expect(screen.getByText("skills/find")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(href.current).toBe("/chat/chief-of-staff?settings=bots");
});

it("puts Bots made by the User before copies even when a copy arrives first", async () => {
  open("/desk?settings=bots&show=mine", {
    listBots: async () => [{ ...writer, isCopy: true, makerName: "Sam Rivera" }, BOT],
    copyUpdate: async () => null,
  });
  const own = await screen.findByText("Chief of Staff");
  const copy = await screen.findByText("Writer");
  expect(own.compareDocumentPosition(copy)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getByText("Made by you")).toBeTruthy();
  expect(screen.getByText("Added from others")).toBeTruthy();
  expect(screen.getByText("Made by Sam Rivera")).toBeTruthy();
});

it("publishes the checked version without removals after Share anyway", async () => {
  const revision = "a".repeat(64);
  const issues = [{ section: "Instructions", kind: "Email address", required: false }];
  const changeShare = vi
    .fn()
    .mockResolvedValueOnce({ action: "check", revision, issues })
    .mockResolvedValueOnce({ action: "saved" });
  open("/desk?settings=bots&bot=writer", { changeShare });
  fireEvent.click(await screen.findByText("Share this Bot"));
  fireEvent.click(await screen.findByText("Create link"));
  expect(await screen.findByText("Email address")).toBeTruthy();
  expect(screen.getByText("In instructions")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Share anyway" }));
  expect(changeShare).toHaveBeenLastCalledWith("writer", { action: "publish", revision, remove: [] });
});

it("keeps the confirmation open and offers a retry when Add Bot fails", async () => {
  const path = "/chat/chief-of-staff?settings=bots&sharedBot=" + "a".repeat(64);
  const addCopy = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ slug: "helper" });
  const href = open(path, {
    readShare: async () => ({ name: "Helper", version: "b".repeat(64), instructions: "", skills: [], routines: [] }),
    addCopy,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Add Bot" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Add Helper?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Add Bot" }));
  await dialog.findByText("Could not add this Bot. Try again.");
  expect(href.current).toBe(path);
  fireEvent.click(dialog.getByRole("button", { name: "Add Bot" }));
  await waitFor(() => expect(href.current).toBe("/chat/helper"));
});

it("keeps Add Bot below the preview in a narrow browser", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  try {
    open("/desk?settings=bots&sharedBot=" + "a".repeat(64), {
      readShare: async () => ({ name: "Helper", version: "b".repeat(64), instructions: "", skills: [], routines: [] }),
    });
    const add = await screen.findByRole("button", { name: "Add Bot" });
    expect(add.closest('[data-slot="action-bar"]')).toBeTruthy();
    fireEvent.click(add);
    await screen.findByText("Add Helper?");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("marks a Bot with an active link as Shared", async () => {
  open("/desk?settings=bots&show=mine", {
    listBots: async () => [{ ...writer, isShared: true }],
  });
  expect(await screen.findByText("Shared")).toBeTruthy();
});

const ready = {
  id: "sample",
  version: 1,
  topic: "Code",
  place: 1,
  description: "Reads reports",
  apps: [
    { toolkit: "gmail", need: "Needed" },
    { toolkit: "slack", need: "Optional" },
  ],
  questions: ["What changed?"],
  limits: ["Never deletes email"],
  snapshot: { name: "Reports", character: "code-bot", skills: [], routines: [] },
};

it("searches published Bots locally by name, topic and App and keeps Your Bots separate", async () => {
  const readyBots = vi.fn(async () => [ready]);
  const href = open("/desk?settings=bots", { readyBots });
  await screen.findByText("Reports");
  const search = screen.getByPlaceholderText("Search Bots");
  fireEvent.change(search, { target: { value: " rep CODE gmail " } });
  expect(screen.getByText("1 Bot")).toBeTruthy();
  fireEvent.change(search, { target: { value: "tax return" } });
  expect(screen.getByText("No Bot for “tax return”")).toBeTruthy();
  expect(readyBots).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Make a Bot"));
  expect(href.current).toBe("/chat?new=bot");
});

it("keeps Your Bots available when the catalog fails and can retry", async () => {
  const readyBots = vi.fn(async () => [ready]).mockRejectedValueOnce(new Error("offline"));
  open("/desk?settings=bots", { readyBots });
  fireEvent.click(await screen.findByText("Try again"));
  await screen.findByText("Reports");
  expect(screen.getByText("Your 2 Bots").closest("button")?.className).toContain("h-8");
  fireEvent.click(screen.getByText("Your 2 Bots"));
  await screen.findByText("Writer");
});

it("shows the publication and asks before adding a second copy", async () => {
  const addReadyBot = vi.fn(async () => writer);
  open("/desk?settings=bots&ready=sample", {
    readyBots: async () => [ready],
    listBots: async () => [{ ...writer, readyId: "sample" }],
    addReadyBot,
  });
  await screen.findByText("By Duck Bot");
  for (const label of ["Needed", "Optional", "What changed?", "Never deletes email", "Open chat"])
    expect(screen.getByText(label)).toBeTruthy();
  fireEvent.click(screen.getByText("Add another copy"));
  expect(addReadyBot).not.toHaveBeenCalled();
  const dialog = await screen.findByRole("dialog", { name: "Add another copy of Reports?" });
  fireEvent.click(within(dialog).getByText("Add Bot"));
  await waitFor(() =>
    expect(addReadyBot).toHaveBeenCalledWith({ id: "sample", name: "Reports", version: 1, after: writer.id }),
  );
});
