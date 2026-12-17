// @vitest-environment jsdom
import { createBrowserPlatform, PlatformProvider, type Platform } from "@duckbot/data";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { Providers, fakeClient } from "./test-utils";
import { NotificationsSection } from "./pages/account";

afterEach(cleanup);

function phone(phonePush: NonNullable<Platform["phonePush"]>) {
  const client = fakeClient({
    getNotificationSettings: async () => ({
      needsYou: true,
      doneWhileAway: true,
      runStartedOnDesktop: true,
    }),
  });
  render(
    <Providers client={client}>
      <PlatformProvider platform={{ ...createBrowserPlatform(), kind: "mobile", phonePush }}>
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
