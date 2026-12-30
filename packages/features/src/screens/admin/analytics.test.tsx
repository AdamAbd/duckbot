// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";
import { adminRoutes } from "./index.web";

beforeAll(stubDom);
afterEach(cleanup);

it("keeps the catalogs available on error and retries without an empty chart", async () => {
  const call = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ total: 0, updatedAt: "2026-12-30T12:00:00Z" });
  const navigate = vi.fn();
  const Admin = adminRoutes.find((route) => route.path === "/admin")!.component;
  render(
    <Providers client={fakeClient({ call })}>
      <NavigationProvider value={{ pathname: "/admin", search: {}, hash: "", navigate, back: vi.fn() }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <Admin />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
  expect(screen.getByText("Loading the numbers")).toBeTruthy();
  const retry = await screen.findByRole("button", { name: "Try again" });
  for (const label of ["Skills", "Bots"]) {
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(navigate).toHaveBeenCalledWith("/admin/" + label.toLowerCase());
  }
  fireEvent.click(retry);
  expect(await screen.findByText("No numbers yet")).toBeTruthy();
  expect(screen.queryByText("0")).toBeNull();
  expect(screen.queryByText("Active Users each day")).toBeNull();
});
