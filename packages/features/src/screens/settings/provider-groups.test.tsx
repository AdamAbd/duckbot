// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { AddProviderPage } from "./pages/add-provider";

vi.mock("@duckbot/ui", async (original) => ({
  ...(await original<typeof import("@duckbot/ui")>()),
  PLATFORM: "native",
}));
vi.mock("@duckbot/data", async (original) => ({
  ...(await original<typeof import("@duckbot/data")>()),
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
