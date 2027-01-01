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
