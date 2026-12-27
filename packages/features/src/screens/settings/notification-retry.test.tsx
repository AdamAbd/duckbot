// @vitest-environment jsdom
import { createBrowserPlatform, PlatformProvider, type Platform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient } from "./test-utils";
import { NotificationsSection } from "./pages/account";

afterEach(cleanup);

function phone(phonePush: NonNullable<Platform["phonePush"]>, more: Partial<Platform> = {}) {
  const client = fakeClient({
    getNotificationSettings: async () => ({
      needsYou: true,
      doneWhileAway: true,
      runStartedOnDesktop: true,
    }),
  });
  render(
    <Providers client={client}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "mobile", phonePush, ...more }}>
        <NotificationsSection standalone focus={false} />
      </PlatformProvider>
    </Providers>,
  );
}

it.each([
  ["denied", "Allow notifications in your phone settings."],
  ["unsupported", "Push notifications are unavailable on this phone."],
] as const)("keeps events available without Retry for %s push", async (state, message) => {
  phone(async () => state);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry device update" })).toBeNull();
  expect(screen.getByRole("switch", { name: "Needs you" }).hasAttribute("disabled")).toBe(false);
});

it("opens the phone settings when notifications are blocked", async () => {
  const openNotificationSettings = vi.fn(async () => {});
  phone(async () => "denied", { openNotificationSettings });
  fireEvent.click(await screen.findByRole("button", { name: "Open settings" }));
  expect(openNotificationSettings).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("tells the User when the phone settings do not open", async () => {
  const error = vi.spyOn(toast, "error");
  phone(async () => "denied", { openNotificationSettings: () => Promise.reject(new Error("no settings app")) });
  fireEvent.click(await screen.findByRole("button", { name: "Open settings" }));
  await waitFor(() => expect(error).toHaveBeenCalledWith("Could not open the phone settings. Try again."));
});

it("shows one action when the browser blocks notifications, and removes it after the User allows them", async () => {
  let permission: "denied" | "granted" = "denied";
  const push = { permission: () => permission, isSubscribed: async () => false } as unknown as Platform["push"];
  phone(async () => "off", { kind: "web", push });
  expect(await screen.findByText("Notifications are blocked")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  const device = screen.getByRole("switch", { name: "This browser" });
  expect(device.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(screen.getByText("Notifications are blocked")).toBeTruthy();
  permission = "granted";
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(screen.queryByText("Notifications are blocked")).toBeNull());
  await waitFor(() => expect(device.hasAttribute("disabled")).toBe(false));
});

it("retries the failed device change and clears the error", async () => {
  const push = vi
    .fn()
    .mockResolvedValueOnce("off")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce("on");
  phone(push);
  const device = await screen.findByRole("switch", { name: "This phone" });
  await waitFor(() => expect(device.hasAttribute("disabled")).toBe(false));
  fireEvent.click(device);
  fireEvent.click(await screen.findByRole("button", { name: "Retry device update" }));
  await waitFor(() => expect(device.getAttribute("aria-checked")).toBe("true"));
  expect(push.mock.calls.map((call) => call[1])).toEqual(["sync", "enable", "enable"]);
  expect(screen.queryByRole("button", { name: "Retry device update" })).toBeNull();
});

it("checks the device again without enabling push after a failed status check", async () => {
  const push = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("off");
  phone(push);
  fireEvent.click(await screen.findByRole("button", { name: "Retry device update" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry device update" })).toBeNull());
  expect(push.mock.calls.map((call) => call[1])).toEqual(["sync", "sync"]);
});
