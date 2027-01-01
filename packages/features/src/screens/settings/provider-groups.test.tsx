// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { AddModelDialog } from "./custom-provider";
import { stubDom, NOW } from "./test-utils";
import { AddProviderPage } from "./pages/add-provider";

vi.mock("@duckbot/ui", async (original) => ({
  ...(await original<typeof import("@duckbot/ui")>()),
  PLATFORM: "native",
}));
vi.mock("@duckbot/data", async (original) => ({
  ...(await original<typeof import("@duckbot/data")>()),
  useUpdateVendor: () => ({ reset: vi.fn() }),
  useVendors: () => ({ data: [] }),
}));

afterEach(cleanup);

it("groups providers by company, gateway and custom server on Android", () => {
  render(<AddProviderPage onAdded={vi.fn()} onCustom={vi.fn()} />);
  expect(screen.getByText("One company")).toBeTruthy();
  expect(screen.getByText("Many models, one key")).toBeTruthy();
  expect(screen.getByText("Your own")).toBeTruthy();
});

it("puts Add provider below Back on both phone routes", async () => {
  const { SETTINGS_TABS } = await import("./tabs");
  const pages = SETTINGS_TABS.find((tab) => tab.id === "models")!.pages;
  expect(pages.filter((page) => page.title === "Add provider").map((page) => page.narrowTitle)).toEqual([
    "below",
    "below",
  ]);
});

it("gives the selected Effort level a solid background in Add a model", async () => {
  stubDom();
  render(
    <AddModelDialog
      entry={{
        vendor: "openai-compatible",
        provider: "custom_aaaaaaaaaaaaaaaa",
        label: "Local",
        baseUrl: "https://example.com/v1",
        models: [],
        hasKey: true,
        keyHint: null,
        usedBySlots: [],
        createdAt: NOW,
      }}
      onClose={vi.fn()}
    />,
  );
  const low = await screen.findByRole("button", { name: "Low" });
  fireEvent.click(low);
  expect(low.classList.contains("bg-primary")).toBe(true);
  expect(screen.getByRole("button", { name: "High" }).classList.contains("bg-primary")).toBe(false);
});
