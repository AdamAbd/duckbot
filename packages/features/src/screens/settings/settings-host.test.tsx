// @vitest-environment jsdom
import { useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { SecretInput } from "./parts";
import { SettingsHost } from "./settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "./test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const SHA = "4f2a9c1".padEnd(40, "0");
const REVIEW = {
  reviewId: "rev_1",
  slug: "release-notes",
  name: "Release notes",
  description: "Writes notes",
  source: "github" as const,
  repo: "acme/release-notes",
  path: "",
  commitSha: SHA,
  files: [
    { path: "SKILL.md", size: 10, isScript: false, content: "# Release notes\nSteps" },
    { path: "scripts/collect_prs.py", size: 20, isScript: true, content: "print('prs')" },
  ],
  actionClasses: ["read" as const, "execute" as const],
  updatesCommitSha: null,
  expiresAt: "2099-01-01T00:00:00.000Z",
};

describe("SecretInput", () => {
  it("sends the value once, clears the field, and never renders it back", () => {
    const onSubmit = vi.fn();
    const { container } = render(<SecretInput label="Anthropic key" onSubmit={onSubmit} />);
    const input = screen.getByLabelText("Anthropic key") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.change(input, { target: { value: "sk-ant-secret-value-1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith("sk-ant-secret-value-1234");
    expect((screen.getByLabelText("Anthropic key") as HTMLInputElement).value).toBe("");
    expect(container.innerHTML).not.toContain("sk-ant-secret-value-1234");
  });

  it("does not submit a value shorter than a key", () => {
    const onSubmit = vi.fn();
    render(<SecretInput label="Key" onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "short" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("SettingsHost", () => {
  it("renders nothing without `?settings`", () => {
    const { container } = render(
      <Providers client={fakeClient({})}>
        <MemoryNavigation initial="/chat/chief-of-staff">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("installs a Skill only from the review page, after every file is shown", async () => {
    const reviewSkill = vi.fn(async () => REVIEW);
    const installSkill = vi.fn(async () => ({
      id: "s1",
      slug: REVIEW.slug,
      name: REVIEW.name,
      description: "",
      source: "github",
      repo: REVIEW.repo,
      path: "",
      commitSha: SHA,
      files: [],
      actionClasses: [],
      installedAt: NOW,
    }));
    const client = fakeClient({
      reviewSkill,
      installSkill,
      listSkills: async () => [],
      listBots: async () => [BOT],
      listVendors: async () => [],
      listMcpServers: async () => [],
      me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    });
    const href = { current: "" };
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/chat/chief-of-staff?settings=skills&add=skill" hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    fireEvent.change(await screen.findByLabelText("GitHub link"), {
      target: { value: "github.com/acme/release-notes/tree/main/notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    // The first `Install` only fetches files for review.
    await waitFor(() =>
      expect(reviewSkill).toHaveBeenCalledWith({
        source: "github",
        repo: "acme/release-notes",
        ref: "main",
        path: "notes",
      }),
    );
    expect(installSkill).not.toHaveBeenCalled();
    await screen.findByTestId("skill-review");
    expect(href.current).toContain("review=release-notes");
    expect(screen.getByText("SKILL.md")).toBeTruthy();
    expect(screen.getByText("scripts/collect_prs.py")).toBeTruthy();
    expect(screen.getByText("Run code")).toBeTruthy();
    expect(screen.getByText(/pinned to commit 4f2a9c1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() => expect(installSkill).toHaveBeenCalledWith({ reviewId: "rev_1" }));
    await waitFor(() => expect(href.current).toContain("settings=skills"));
    expect(href.current).not.toContain("review=");
  });

  it("removes Install when the open Skill review expires", async () => {
    const client = fakeClient({
      reviewSkill: async () => ({ ...REVIEW, expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=skills&add=skill">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    fireEvent.change(await screen.findByLabelText("GitHub link"), {
      target: { value: "github.com/acme/release-notes/tree/main/notes" },
    });
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Install" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.getByTestId("skill-review")).toBeTruthy();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(screen.getByText("Skill review expired")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an ended review instead of an Install button when the review is gone", async () => {
    const client = fakeClient({ listVendors: async () => [], listMcpServers: async () => [] });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=skills&add=skill&review=ghost">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    expect(await screen.findByText("Skill review expired")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Skill" }));
    await waitFor(() => expect(screen.queryByText("Skill review expired")).toBeNull());
  });

  it("opens Vault without a render loop, and `+` works (D13)", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = fakeClient({
      listSecrets: async () => [],
      getVaultStatus: async () => ({ defaultBackend: "built-in" as const, infisical: null }),
    });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=vault">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    const add = await screen.findByRole("button", { name: "Add secret" });
    await new Promise((r) => setTimeout(r, 50));
    const loops = errors.mock.calls.filter((c) => String(c[0]).includes("Maximum update depth"));
    errors.mockRestore();
    expect(loops).toHaveLength(0);
    fireEvent.click(add);
    expect(await screen.findByRole("dialog", { name: /secret/i })).toBeTruthy();
  });

  it("keeps saved models and offers disabled suggestions after a failed refresh", async () => {
    const updateVendor = vi.fn(async () => {
      throw new Error("Catalog unavailable");
    });
    const client = fakeClient({
      updateVendor,
      listVendors: async () => [
        { vendor: "openai", label: "OpenAI", hasKey: true, models: [{ id: "gpt-5.5", enabled: true }] },
      ],
      getModelSlots: async () => ({ main: null, background: null, backup: null }),
      listMcpServers: async () => [],
    });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=models&provider=openai">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    const refresh = await screen.findByRole("button", { name: "Refresh models" });
    expect(refresh.closest("header")).toBeTruthy();
    const replace = screen.getByRole("button", { name: "Replace key" });
    const search = screen.getByPlaceholderText("Search models");
    expect(replace.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(refresh);
    expect(await screen.findByText(/Live list unavailable/)).toBeTruthy();
    // The server does not answer either: the snapshot supplies the list.
    expect(screen.getByRole("switch", { name: "gpt-6.3-astra" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "GPT-5.5" }).getAttribute("aria-checked")).toBe("true");
    const luna = screen.getByRole("switch", { name: "GPT-6 Luna" });
    expect(luna.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(luna);
    await waitFor(() =>
      expect(updateVendor).toHaveBeenCalledWith("openai", {
        models: [
          { id: "gpt-5.5", enabled: true },
          { id: "gpt-6-luna", enabled: true },
        ],
      }),
    );
  });
  it("confirms unlink and keeps the last sign-in method", async () => {
    let linked = [
      { id: "password-row", providerId: "credential" },
      { id: "github-row", providerId: "github" },
      { id: "google-row", providerId: "google", accountId: "123456" },
    ];
    const unlinkAccount = vi.fn(async (id: string) => {
      linked = linked.filter((a) => a.id !== id);
    });
    const client = fakeClient({
      accountLabel: async (id: string) => (id === "github-row" ? "@alexdev" : null),
      unlinkAccount,
      checkSignIn: async () => ({ ok: true }),
      listAccounts: async () => linked,
      me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=account&show=sign-in">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    expect(await screen.findByText("@alexdev", {}, { timeout: 5000 })).toBeTruthy();
    expect(await screen.findByText("Account ID 123456")).toBeTruthy();
    expect(screen.getByText(USER.email)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "GitHub options" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Unlink" }));
    expect(unlinkAccount).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Unlink" }));
    await waitFor(() => expect(unlinkAccount).toHaveBeenCalledWith("github-row"));
    await waitFor(() => expect(screen.queryByText("@alexdev")).toBeNull());
    // No provider is on, so the password is the last method that works.
    fireEvent.click(await screen.findByRole("button", { name: "Email and password options" }));
    expect(await screen.findByRole("menuitem", { name: "Change password" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Unlink" })).toBeNull();
  });
  it("saves a Model key straight to Vault and never shows it", async () => {
    const saveSecret = vi.fn(async (body: { value: string }) => ({
      id: "sec_1",
      name: "ANTHROPIC_API_KEY",
      kind: "model-key",
      backend: "built-in",
      vendor: "anthropic",
      binding: { host: "api.anthropic.com", header: "x-api-key", scheme: "" },
      hint: `••••${body.value.slice(-4)}`,
      createdAt: NOW,
      updatedAt: NOW,
    }));
    const vendor = {
      vendor: "anthropic",
      label: "Anthropic",
      baseUrl: null,
      models: [{ id: "claude-opus-5-5", enabled: true }],
      hasKey: false,
      keyHint: null,
      usedBySlots: [],
      createdAt: NOW,
    };
    const client = fakeClient({
      saveSecret,
      listVendors: async () => [vendor],
      getModelSlots: async () => ({ main: null, background: null, backup: null }),
      listMcpServers: async () => [],
      listSecrets: async () => [],
      me: async () => ({ user: USER, bots: [BOT], hasModelKey: false }),
    });
    const { container } = render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=models&provider=anthropic">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add key" }));
    expect(await screen.findByRole("button", { name: "Open Anthropic" })).toBeTruthy();
    const input = (await screen.findByLabelText("Anthropic key")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "sk-ant-api-key-9876" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(saveSecret).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "ANTHROPIC_API_KEY",
          kind: "model-key",
          vendor: "anthropic",
          value: "sk-ant-api-key-9876",
        }),
      ),
    );
    expect(container.ownerDocument.body.innerHTML).not.toContain("sk-ant-api-key-9876");
  });
});

it.each([
  ["models", "provider=removed", "Back to Models"],
  ["apps", "mcp=gone", "Back to Apps"],
])("returns to %s after a stale link", async (tab, param, action) => {
  const href = { current: "" };
  const client = fakeClient({
    listMcpServers: async () => [],
    listVendors: async () => [],
    getModelSlots: async () => ({ main: null, backup: null, background: null }),
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    getComputers: async () => ({ desktops: [], sandboxes: [] }),
    listBots: async () => [BOT],
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/?settings=${tab}&${param}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  fireEvent.click(await screen.findByRole("button", { name: action }));
  await waitFor(() => expect(href.current).toBe("/?settings=" + tab));
});

it("preserves the main OpenRouter Model across a filtered search", async () => {
  const vendor = "openrouter";
  const model = "meta-llama/llama-4-maverick";
  const updateVendor = vi.fn();
  const client = fakeClient({
    listVendors: async () => [
      {
        vendor,
        label: "OpenRouter",
        hasKey: true,
        models: [
          { id: model, enabled: true },
          { id: "meta-llama/llama-4-scout", enabled: false },
        ],
      },
    ],
    getModelSlots: async () => ({ main: { model: { vendor, model } }, backup: null, background: null }),
    updateVendor,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial="/?settings=models&provider=openrouter">
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  const search = await screen.findByPlaceholderText("Search models");
  expect(await screen.findByText("In use")).toBeTruthy();
  fireEvent.change(search, { target: { value: "gemini" } });
  expect(screen.getByText("No models match “gemini”.")).toBeTruthy();
  fireEvent.change(search, { target: { value: "SCOUT" } });
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  fireEvent.change(search, { target: { value: "" } });
  expect(screen.getByText("In use")).toBeTruthy();
  // A Model in use has no switch.
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  expect(updateVendor).not.toHaveBeenCalled();
});
it("reviews all six MCP Action Classes before the User confirms access", async () => {
  const tools = ["read", "write", "send", "execute", "spend", "destructive"].map((c) => ({
    name: "test_" + c,
    actionClass: null,
    suggestedActionClass: c,
  }));
  const confirmMcpTools = vi.fn(async () => ({}));
  const client = fakeClient({
    listMcpServers: async () => [
      { id: "test", name: "Test", url: "https://example.test/mcp", status: "connected", tools },
    ],
    confirmMcpTools,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial="/?settings=apps&mcp=test">
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  fireEvent.click(await screen.findByText("Show 2 more"));
  for (const tool of tools) expect(screen.getByLabelText(tool.name + " action class")).toBeTruthy();
  expect(confirmMcpTools).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(confirmMcpTools).toHaveBeenCalledWith("test", {
      tools: tools.map((t) => ({ name: t.name, actionClass: t.suggestedActionClass })),
    }),
  );
});

describe("the Settings shell", () => {
  const app = (status: string) => ({ toolkit: "gmail", name: "Gmail", status, accountLabel: null });
  function openAt(initial: string, status = "connected", methods: Parameters<typeof fakeClient>[0] = {}) {
    const href = { current: "" };
    render(
      <Providers
        client={fakeClient({
          me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
          listAccounts: async () => [],
          listApps: async () => ({ configured: true, catalog: [], connections: [app(status)] }),
          listMcpServers: async () => [],
          listVendors: async () => [],
          ...methods,
        })}
      >
        <MemoryNavigation initial={initial} hrefRef={href}>
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    return href;
  }
  const narrowWindow = () => {
    const wide = window.matchMedia;
    window.matchMedia = (() => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    return () => void (window.matchMedia = wide);
  };

  it("marks Apps for an expired sign-in, with a text", async () => {
    openAt("/?settings=account", "needs-sign-in");
    expect(await screen.findByRole("button", { name: /^Apps ?, 1 needs sign-in$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Vault" })).toBeTruthy();
  });

  it("asks only for what the dots need", async () => {
    const other = vi.fn(async () => []);
    openAt("/?settings=account", "connected", { listSkills: other, listSecrets: other, getComputers: other });
    await screen.findByRole("button", { name: "Apps" });
    await act(async () => {});
    expect(other).not.toHaveBeenCalled();
  });

  it("finds a setting on another tab, opens its page, and keeps the text out of the address", async () => {
    const href = openAt("/?settings=account");
    const field = await screen.findByRole("searchbox", { name: "Search settings" });
    fireEvent.change(field, { target: { value: "add provider" } });
    expect(href.current).toBe("/?settings=account");
    const result = screen.getByRole("button", { name: /Add provider\s*Models/ });
    expect(result.getAttribute("aria-current")).toBeNull();
    fireEvent.click(result);
    expect(href.current).toBe("/?settings=models&add=provider");
    expect(screen.getByRole("dialog", { name: "Add provider" })).toBeTruthy();
    // The results stay, so the User can open the next one.
    expect(screen.getByRole("button", { name: /Add provider\s*Models/ }).getAttribute("aria-current")).toBe("page");
  });

  it("does not find a Desktop setting on web", async () => {
    openAt("/?settings=account");
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search settings" }), {
      target: { value: "open at login" },
    });
    expect(screen.getByText("No settings found")).toBeTruthy();
  });

  it("closes only the city list with Escape and with a click outside", async () => {
    const href = openAt("/?settings=general");
    const list = () => screen.queryByPlaceholderText("Search a city");
    const trigger = await screen.findByRole("combobox", { name: "Time zone" });
    fireEvent.click(trigger);
    await waitFor(() => expect(list()).toBeTruthy());
    fireEvent.keyDown(list()!, { key: "Escape" });
    await waitFor(() => expect(list()).toBeNull());
    fireEvent.click(trigger);
    await waitFor(() => expect(list()).toBeTruthy());
    const outside = document.querySelector('[data-slot="combobox-content"]')!.parentElement!.previousElementSibling!;
    fireEvent.pointerDown(outside);
    fireEvent.mouseDown(outside);
    fireEvent.click(outside);
    await waitFor(() => expect(list()).toBeNull());
    expect(href.current).toBe("/?settings=general");
  });

  it("goes back from a detail page one level at a time", async () => {
    const href = openAt("/?settings=skills&add=skill&review=ghost", "connected", { listSkills: async () => [] });
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(href.current).toBe("/?settings=skills&add=skill");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(href.current).toBe("/?settings=skills");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("in a narrow window, goes from the list to a page and back, and logs out", async () => {
    const restore = narrowWindow();
    try {
      const signOut = vi.fn(async () => undefined);
      const href = openAt("/desk?settings", "needs-sign-in", { signOut, listSkills: async () => [] });
      const dialog = await screen.findByRole("dialog", { name: "Settings" });
      expect(await screen.findByText("1 needs sign-in")).toBeTruthy();
      expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Settings", "You", "Bots"]);
      fireEvent.click(screen.getByRole("button", { name: "Skills" }));
      expect(href.current).toBe("/desk?settings=skills");
      expect(dialog.querySelector("nav")).toBeNull();
      expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(href.current).toBe("/desk?settings");
      fireEvent.click(screen.getByRole("button", { name: "Log out" }));
      await waitFor(() => expect(signOut).toHaveBeenCalled());
      await waitFor(() => expect(href.current).toBe("/sign-in"));
    } finally {
      restore();
    }
  });
});

it("leaves Set up email when a background check verifies the domain", async () => {
  const href = { current: "" };
  let status = "waiting";
  const client = fakeClient({
    listBots: async () => [BOT],
    listVendors: async () => [],
    listMcpServers: async () => [],
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    getEmailSettings: async () => ({
      connection: {
        status,
        domain: "mail.example.com",
        records: [],
        inUse: status === "verified",
        receiving: status === "verified",
      },
      addresses: [],
      accountEmail: "alex@example.com",
      allowedSenders: ["alex@example.com"],
      provider: "resend",
    }),
  });
  let refresh: () => Promise<void>;
  function BackgroundCheck() {
    const cache = useQueryClient();
    refresh = () => cache.invalidateQueries();
    return null;
  }
  render(
    <Providers client={client}>
      <BackgroundCheck />
      <MemoryNavigation initial="/chat/chief-of-staff?settings=email&show=setup" hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  await screen.findByText("Check again");
  expect(href.current).toContain("show=setup");
  status = "verified";
  await act(async () => refresh());
  await screen.findByText(/Sends and receives/);
  await waitFor(() => expect(href.current).not.toContain("show=setup"));
  expect(href.current).toContain("settings=email");
  expect(screen.queryByText("Set up email")).toBeNull();
});
