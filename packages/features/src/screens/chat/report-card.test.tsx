// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { Report, SurfaceCard } from "@duckbot/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { SurfaceCards, memberIndex } from "../bots/surface-parts";
import { NOW, Providers, fakeClient, stubDom } from "../settings/test-utils";

beforeAll(stubDom);
afterEach(cleanup);

const URL = "https://duckbot.example/api/r/token";
const on: Report = { id: "rpt_1", botId: "bot_1", title: "Pricing", url: "/api/r/", createdAt: NOW, revokedAt: null };
const off: Report = { ...on, url: null, revokedAt: NOW };
const card: SurfaceCard = { type: "report", reportId: on.id, title: "Pricing", url: URL };

const show = (methods: Parameters<typeof fakeClient>[0]) =>
  render(
    <Providers client={fakeClient(methods)}>
      <SurfaceCards cards={[card]} members={memberIndex([])} />
    </Providers>,
  );
const button = (name: string) => screen.getByRole("button", { name });
const ask = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Turn off link" }));
  return screen.findByRole("alertdialog");
};
const confirm = () => fireEvent.click(button("Turn off link"));

it("says that the link is on, and Cancel changes nothing", async () => {
  const revokeReport = vi.fn();
  show({ getReport: async () => on, revokeReport });
  expect(await screen.findByText(/^The link is on\./)).toBeTruthy();
  expect((await ask()).textContent).toContain("People with the link can no longer open this Report.");
  fireEvent.click(button("Cancel"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(revokeReport).not.toHaveBeenCalled();
  expect(screen.getByText(/^The link is on\./)).toBeTruthy();
});

it("turns the link off one time after the confirmation, also with a double click", async () => {
  let state = on;
  const revokeReport = vi.fn(async () => (state = off));
  show({ getReport: async () => state, revokeReport });
  await ask();
  const main = button("Turn off link");
  fireEvent.click(main);
  fireEvent.click(main);
  expect(await screen.findByText(/^The link is off\./)).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(revokeReport.mock.calls).toEqual([[on.id]]);
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows the state of the server after a reload: the link is off", async () => {
  show({ getReport: async () => off });
  expect(await screen.findByText(/^The link is off\./)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows a message after a failed request, keeps the link on, and permits a second try", async () => {
  const revokeReport = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(off);
  const getReport = vi.fn(async () => (revokeReport.mock.calls.length > 1 ? off : on));
  show({ getReport, revokeReport });
  await ask();
  confirm();
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't turn off the link. Try again.");
  expect(screen.getByText(/^The link is on\./)).toBeTruthy();
  confirm();
  expect(await screen.findByText(/^The link is off\./)).toBeTruthy();
});

it("shows that the link is off when only the answer of the server was lost", async () => {
  const getReport = vi.fn().mockResolvedValueOnce(on).mockResolvedValue(off);
  show({ getReport, revokeReport: vi.fn().mockRejectedValue(new Error("network")) });
  await ask();
  confirm();
  expect(await screen.findByText(/^The link is off\./)).toBeTruthy();
});

it("fails now and sends nothing later when the device is offline", async () => {
  const revokeReport = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  show({ getReport: async () => on, revokeReport });
  await ask();
  act(() => onlineManager.setOnline(false));
  try {
    confirm();
    expect(await screen.findByRole("alert")).toBeTruthy();
  } finally {
    act(() => onlineManager.setOnline(true));
  }
  expect(revokeReport).toHaveBeenCalledTimes(1);
});

it("does not say that the link is on or off before the server answers", async () => {
  const getReport = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(on);
  show({ getReport });
  expect(screen.queryByText(/^The link is/)).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/^The link is on\./)).toBeTruthy();
});

it("says that a deleted Report is no longer available", async () => {
  show({ getReport: () => Promise.reject(new ApiError(404, "not_found", "Report not found")) });
  expect(await screen.findByText("This Report is no longer available.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
