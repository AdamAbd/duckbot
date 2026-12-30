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

it("shows only observed activity and compares signups during the first month", async () => {
  const call = vi.fn().mockResolvedValue({
    activitySince: "2026-12-30",
    total: 5,
    active: 1,
    joined: 3,
    runs: 2,
    failed: 0,
    updatedAt: "2026-12-30T12:00:00Z",
    previous: { active: 0, joined: 2, runs: 0, failed: 0 },
    days: [
      { date: "2026-12-29", active: 0, joined: 2 },
      { date: "2026-12-30", active: 1, joined: 1 },
    ],
    cohorts: [],
  });
  const Admin = adminRoutes.find((route) => route.path === "/admin")!.component;
  render(
    <Providers client={fakeClient({ call })}>
      <NavigationProvider value={{ pathname: "/admin", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <Admin />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
  expect(await screen.findByText("50% more than before")).toBeTruthy();
  expect(screen.queryByText("Previously 0")).toBeNull();
  expect(screen.queryByText("2026-12-29")).toBeNull();
  expect(screen.getByText("2026-12-30")).toBeTruthy();
});

it("opens Health from the most important problem and shows its measured delay and failure shares", async () => {
  const call = vi.fn().mockResolvedValue({
    activitySince: "2026-12-30",
    total: 1,
    active: 1,
    joined: 1,
    runs: 4,
    failed: 2,
    updatedAt: "2026-12-30T12:00:00Z",
    previous: { active: 0, joined: 0, runs: 0, failed: 0 },
    days: [{ date: "2026-12-30", active: 1, joined: 1, failed: 2 }],
    cohorts: [],
    services: [
      { label: "Email", state: "Slow", duration: 360000 },
      { label: "Chat", state: "Slow", duration: 12000 },
    ],
    reasons: [
      { label: "Model limit reached", count: 1 },
      { label: "Other", count: 1 },
    ],
  });
  const navigate = vi.fn();
  const Admin = adminRoutes.find((route) => route.path === "/admin")!.component;
  const page = (pathname: string) => (
    <Providers client={fakeClient({ call })}>
      <NavigationProvider value={{ pathname, search: {}, hash: "", navigate, back: vi.fn() }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <Admin />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>
  );
  const view = render(page("/admin"));
  expect(await screen.findByText("Email is slow")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(navigate).toHaveBeenCalledWith("/admin/health");
  view.rerender(page("/admin/health"));
  expect(await screen.findByText("Email is slow")).toBeTruthy();
  expect(screen.getByText(/6 minutes/)).toBeTruthy();
  expect(screen.getByText("Model limit reached")).toBeTruthy();
  expect(screen.getAllByText("50%")).toHaveLength(2);
  expect(screen.getByLabelText("Peak · Dec 30 · 2 failed Runs").textContent).toBe("2");
  expect(screen.getByText("Dec 30 · 2")).toBeTruthy();
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    fireEvent.click(screen.getByRole("button", { name: "Open logs" }));
    expect(open).toHaveBeenCalledWith(
      "https://dash.cloudflare.com/?to=/:account/workers-and-pages/observability",
      "_blank",
      "noopener,noreferrer",
    );
  } finally {
    open.mockRestore();
  }
});
