// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      target: { value: "github.com/acme/release-notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    // The first `Install` only fetches files for review.
    await waitFor(() =>
      expect(reviewSkill).toHaveBeenCalledWith({ source: "github", repo: "acme/release-notes", path: "" }),
    );
    expect(installSkill).not.toHaveBeenCalled();
    await screen.findByTestId("skill-review");
    expect(href.current).toContain("review=release-notes");
    expect(screen.getByText("SKILL.md")).toBeTruthy();
    expect(screen.getByText("scripts/collect_prs.py")).toBeTruthy();
    expect(screen.getByText("Runs a script")).toBeTruthy();
    expect(screen.getByText(/pinned to commit 4f2a9c1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() => expect(installSkill).toHaveBeenCalledWith({ reviewId: "rev_1" }));
    await waitFor(() => expect(href.current).toContain("settings=skills"));
    expect(href.current).not.toContain("review=");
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
    expect(await screen.findByText("This review ended")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });

  it("opens Vault without a render loop and the header action still works (D13)", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: "Refresh models" }));
    expect(await screen.findByText(/Live list unavailable/)).toBeTruthy();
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
      listAccounts: async () => linked,
      me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    });
    render(
      <Providers client={client}>
        <MemoryNavigation initial="/?settings=account">
          <SettingsHost />
        </MemoryNavigation>
      </Providers>,
    );
    expect(await screen.findByText("@alexdev")).toBeTruthy();
    expect(await screen.findByText("Account ID 123456")).toBeTruthy();
    expect(screen.getAllByText(USER.email)).toHaveLength(2);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink · GitHub" }));
    expect(unlinkAccount).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Unlink" }));
    await waitFor(() => expect(unlinkAccount).toHaveBeenCalledWith("github-row"));
    await waitFor(() => expect(screen.queryByText("@alexdev")).toBeNull());
    expect(
      ((await screen.findByRole("button", { name: "Linked · Email and password" })) as HTMLButtonElement).disabled,
    ).toBe(true);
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
