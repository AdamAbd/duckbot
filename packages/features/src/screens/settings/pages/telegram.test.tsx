// @vitest-environment jsdom
import { ApiError, createBrowserPlatform, PlatformProvider, type Platform } from "@duckbot/data";
import {
  NotificationSettings,
  TELEGRAM_TOKEN_ERROR,
  type ConnectTelegramInput,
  type TelegramSettingsView,
  type UpdateTelegramSettingsInput,
} from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../../app/config";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, fakeStorage, stubDom } from "../test-utils";
import { useOverlayNavigation } from "../navigation";
import { NotificationsPage } from "./notifications";
import { TelegramRoutePage } from "./telegram";

beforeAll(stubDom);
beforeEach(() => void toast.dismiss());
afterEach(cleanup);

const SECOND_BOT = {
  id: "bot_2",
  slug: "code-bot",
  name: "Code Bot",
  role: "specialist" as const,
  description: "Writes code.",
  status: "active" as const,
  createdAt: NOW,
};

function disconnected(publicUrlReady = true): TelegramSettingsView {
  return {
    status: "disconnected",
    publicUrlReady,
    botUsername: null,
    account: null,
    answeringBotId: null,
    sendApprovals: true,
    sendFinishedWork: false,
    linkExpiresAt: null,
  };
}

function connected(overrides: Partial<TelegramSettingsView> = {}): TelegramSettingsView {
  return {
    status: "connected",
    publicUrlReady: true,
    botUsername: "my_duck_bot",
    account: { username: "alex", firstName: "Alex", linkedAt: Date.now() },
    answeringBotId: BOT.id,
    sendApprovals: true,
    sendFinishedWork: false,
    linkExpiresAt: null,
    ...overrides,
  };
}

function openTelegram(options?: {
  initial?: TelegramSettingsView;
  address?: string;
  change?: (body: ConnectTelegramInput) => Promise<unknown>;
  update?: (body: UpdateTelegramSettingsInput) => Promise<TelegramSettingsView>;
}) {
  let current = options?.initial ?? disconnected();
  const getTelegramSettings = vi.fn(async () => current);
  const changeTelegramConnection = vi.fn(async (body: ConnectTelegramInput) => {
    if (options?.change) return options.change(body);
    if (body.action === "connect") {
      current = {
        ...disconnected(),
        status: "waiting",
        botUsername: "my_duck_bot",
        answeringBotId: BOT.id,
        linkExpiresAt: Date.now() + 600_000,
      };
      return { settings: current, linkUrl: "https://t.me/my_duck_bot?start=abc123def456" };
    }
    if (body.action === "new-code") {
      current = { ...current, linkExpiresAt: Date.now() + 600_000 };
      return { settings: current, linkUrl: "https://t.me/my_duck_bot?start=freshcode999" };
    }
    current = disconnected();
    return { settings: current, webhookRemoved: true };
  });
  const updateTelegramSettings = vi.fn(async (body: UpdateTelegramSettingsInput) => {
    if (options?.update) return options.update(body);
    current = {
      ...current,
      answeringBotId: body.answeringBotId ?? current.answeringBotId,
      sendApprovals: body.sendApprovals ?? current.sendApprovals,
      sendFinishedWork: body.sendFinishedWork ?? current.sendFinishedWork,
    };
    return current;
  });
  const openExternal = vi.fn(async () => {});

  render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [BOT, SECOND_BOT], hasModelKey: true }),
        listBots: async () => [BOT, SECOND_BOT],
        getNotificationSettings: async () => NotificationSettings.parse({}),
        listDevices: async () => [],
        listNotificationDevices: async () => [],
        getTelegramSettings,
        changeTelegramConnection,
        updateTelegramSettings,
      })}
    >
      <PlatformProvider platform={{ ...createBrowserPlatform(), openExternal } as Platform}>
        <MemoryNavigation initial={options?.address ?? "/?settings=notifications"}>
          <FeaturesRoot config={{ storage: fakeStorage() }}>
            <Harness />
          </FeaturesRoot>
        </MemoryNavigation>
      </PlatformProvider>
    </Providers>,
  );

  return {
    getTelegramSettings,
    changeTelegramConnection,
    updateTelegramSettings,
    openExternal,
    setState: (next: TelegramSettingsView) => {
      current = next;
    },
  };
}

function Harness() {
  const nav = useOverlayNavigation();
  const params = Object.fromEntries(nav.search.entries());
  const open = (next: Record<string, string | undefined>, options?: { replace?: boolean; tab?: string }) => {
    const update: Record<string, string | null> = { view: null, edit: null };
    if (options?.tab) update.settings = options.tab;
    for (const [k, v] of Object.entries(next)) update[k] = v ?? null;
    nav.setParams(update, { replace: options?.replace });
  };
  if (params["view"] === "telegram") {
    return <TelegramRoutePage params={params} open={open} onSignedOut={() => {}} />;
  }
  return <NotificationsPage params={params} open={open} />;
}

describe("Settings > Notifications > Telegram (M27-2)", () => {
  it("shows privacy notice before token step and activates nothing without Continue", async () => {
    const { changeTelegramConnection } = openTelegram();
    const connectBtn = await screen.findByRole("button", { name: "Connect" });
    expect(screen.getByText("Chat in other apps")).toBeTruthy();

    fireEvent.click(connectBtn);
    expect(await screen.findByText("Telegram can read what you write there.")).toBeTruthy();
    expect(screen.getByText("Payments, deletions and Vault")).toBeTruthy();
    expect(screen.getByText("Only you can use it")).toBeTruthy();
    expect(changeTelegramConnection).not.toHaveBeenCalled();

    // Cancel closes without calling server.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Telegram can read what you write there.")).toBeNull());
    expect(changeTelegramConnection).not.toHaveBeenCalled();
  });

  it("shows exact wrong-token error and keeps the typed token in the field", async () => {
    openTelegram({
      change: async () => {
        throw new ApiError(400, "bad_request", TELEGRAM_TOKEN_ERROR);
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));

    const input = (await screen.findByLabelText("Token")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "123456:WRONG_TOKEN_TEXT" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText(TELEGRAM_TOKEN_ERROR)).toBeTruthy();
    expect(input.value).toBe("123456:WRONG_TOKEN_TEXT");
  });

  it("renders local QR code after valid token, clears token, and opens Connected page after linking", async () => {
    const { setState } = openTelegram();
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));

    const input = (await screen.findByLabelText("Token")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Open it on your phone")).toBeTruthy();
    expect(screen.getByRole("img", { name: "QR code to open your Telegram bot" })).toBeTruthy();
    expect(screen.getByText("Waiting for Telegram…")).toBeTruthy();
    expect(document.body.textContent).not.toContain("AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw");

    // Simulate Telegram webhook linking the account; polling picks it up.
    setState(connected());
    expect(await screen.findByText("@alex", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText("Connected today")).toBeTruthy();
    expect(screen.getByText("Bot that answers")).toBeTruthy();
  });

  const openLinkStep = async () => {
    const page = openTelegram();
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Token"), {
      target: { value: "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Open it on your phone");
    return page;
  };

  it("removes the saved token when the User cancels before an account is connected", async () => {
    const { changeTelegramConnection } = await openLinkStep();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(changeTelegramConnection).toHaveBeenLastCalledWith({ action: "disconnect" }));
    await waitFor(() => expect(screen.queryByText("Open it on your phone")).toBeNull());
  });

  it("offers a new code when the code was used without a connection", async () => {
    const { setState } = await openLinkStep();
    setState({ ...disconnected(), status: "waiting", botUsername: "my_duck_bot", answeringBotId: BOT.id });
    expect(await screen.findByText("This code did not work.", {}, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New code" }));
    expect(await screen.findByText("Waiting for Telegram…")).toBeTruthy();
  });

  it("shows clear message when server has no public HTTPS address", async () => {
    openTelegram({ initial: disconnected(false) });
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    expect(await screen.findByText("Public HTTPS address required")).toBeTruthy();
    const cont = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(cont.disabled).toBe(true);
  });

  it("disconnect asks first and returns to Notifications", async () => {
    const { changeTelegramConnection } = openTelegram({
      initial: connected(),
      address: "/?settings=notifications&view=telegram",
    });
    const disconnectBtn = await screen.findByRole("button", { name: "Disconnect" });
    fireEvent.click(disconnectBtn);

    expect(await screen.findByText("Disconnect Telegram?")).toBeTruthy();
    expect(screen.getByText("You can connect again any time. Your chats stay in Duck Bot.")).toBeTruthy();
    expect(changeTelegramConnection).not.toHaveBeenCalled();

    const confirmButtons = screen.getAllByRole("button", { name: "Disconnect" });
    fireEvent.click(confirmButtons.at(-1)!);
    await waitFor(() => expect(changeTelegramConnection).toHaveBeenCalledWith({ action: "disconnect" }));
  });
});
