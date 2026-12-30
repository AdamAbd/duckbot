// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { RoutinesScreen } from "./routines-screen";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

const FILTERS = { week: "2026-03-02", day: "2026-03-04", bot: BOT.slug };
const OPEN = { ...FILTERS, routine: "rtn_1", rbot: BOT.slug };
const ROUTINE = {
  id: "rtn_1",
  botId: BOT.id,
  title: "Morning brief",
  schedule: "0 7 * * *",
  cadence: "Every day",
  timezone: "America/New_York",
  status: "active",
  nextRunAt: "2026-03-08T11:00:00.000Z",
};
const run = (startedAt: string, status: string) => ({ id: `run_${startedAt}`, startedAt, status });
const missed = (scheduledFor: string) => ({ id: `miss_${scheduledFor}`, scheduledFor, reason: "desktop-offline" });

function phone(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}

beforeAll(stubDom);
beforeEach(() => {
  phone(false);
  // The day before daylight saving time starts in New York.
  vi.setSystemTime(new Date("2026-03-07T15:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function show(detail: object, methods: Parameters<typeof fakeClient>[0] = {}, search: Record<string, string> = OPEN) {
  const client = fakeClient({
    me: async () => ({ user: { ...USER, timezone: "America/New_York" }, bots: [BOT] }),
    listBots: async () => [BOT],
    listRoutines: async () => ({ routines: [], triggers: [], agenda: [] }),
    getRoutine: async () => ({ routine: ROUTINE, runs: [], missed: [], ...detail }),
    ...methods,
  });
  const navigate = vi.fn();
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/routines", search, hash: "", navigate, back: vi.fn() }}>
        <RoutinesScreen />
      </NavigationProvider>
    </Providers>,
  );
  return navigate;
}

const runNow = () => screen.findByRole("button", { name: "Run now" });

describe("Routine details", () => {
  it("shows the full copied prompt before review and keeps the Routine paused", async () => {
    const prompt = "Check mail. " + "Details ".repeat(200) + "Send a report.";
    const routine = { ...ROUTINE, status: "paused", prompt, reviewRequired: true };
    const reviewRoutine = vi.fn(async () => ({ routine: { ...routine, reviewRequired: false }, runs: [], missed: [] }));
    const runRoutineNow = vi.fn();
    const navigate = show({ routine }, { reviewRoutine, runRoutineNow });
    expect(await screen.findByText(prompt)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve prompt" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(reviewRoutine).toHaveBeenCalledWith(BOT.slug, routine.id, { prompt });
    expect(runRoutineNow).not.toHaveBeenCalled();
  });

  it("shows the schedule and the next local time across a daylight saving change", async () => {
    show({});
    expect(await screen.findByText("Every day at 07:00 · America/New_York")).toBeTruthy();
    expect(await screen.findByText("Sunday, 07:00")).toBeTruthy();
    expect(screen.getByText("None yet")).toBeTruthy();
  });

  it("says that a time is in the time zone of the User when the Routine has a different one", async () => {
    show({ routine: { ...ROUTINE, timezone: "Asia/Jakarta", nextRunAt: "2026-03-08T00:00:00.000Z" } });
    expect(await screen.findByText("Every day at 07:00 · Asia/Jakarta")).toBeTruthy();
    expect(await screen.findByText("Saturday, 19:00 your time")).toBeTruthy();
  });

  it("shows that a paused Routine is paused", async () => {
    show({ routine: { ...ROUTINE, status: "paused", nextRunAt: null } });
    expect(await screen.findByText("Paused")).toBeTruthy();
  });

  it.each([
    ["done", "Saturday, 07:00 · Done"],
    ["failed", "Saturday, 07:00 · Failed"],
    ["stopped", "Saturday, 07:00 · Stopped"],
    ["running", "Saturday, 07:00 · Running"],
    ["waiting", "Saturday, 07:00 · Needs your Approval"],
  ])("shows one last Run with the result %s", async (status, text) => {
    show({ runs: [run("2026-03-07T12:00:00.000Z", status), run("2026-03-06T12:00:00.000Z", "done")] });
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText(/Friday/)).toBeNull();
  });

  it("shows a newer Missed Run as the last Run, and the date when it is older than a week", async () => {
    show({ runs: [run("2026-02-25T12:00:00.000Z", "done")], missed: [missed("2026-02-26T12:00:00.000Z")] });
    expect(await screen.findByText("Thu 26 Feb, 07:00 · Missed")).toBeTruthy();
  });

  it("opens as a drawer with the same content on a phone", async () => {
    phone(true);
    show({ runs: [run("2026-03-07T12:00:00.000Z", "done")] });
    expect(await screen.findByText("Saturday, 07:00 · Done")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Morning brief" }).dataset["slot"]).toBe("drawer-content");
    for (const text of ["Every day at 07:00 · America/New_York", "Sunday, 07:00", "Run now", "Open chat"])
      expect(screen.getByText(text)).toBeTruthy();
  });
});

describe("Run now", () => {
  it.each([
    ["run-limit", /reached its Run Limit for today/],
    ["paused", /Bot is paused/],
    ["already-running", /already running/],
    ["desktop-offline", /Desktop is offline/],
    ["computer-unavailable", /Computer is not available/],
    ["no-executor", /No Desktop or Computer/],
  ])("keeps the details open and shows the reason for %s", async (status, reason) => {
    const navigate = show({}, { runRoutineNow: async () => ({ runId: "", status }) });
    fireEvent.click(await runNow());
    expect((await screen.findByRole("alert")).textContent).toMatch(reason);
    expect(screen.getByRole("dialog", { name: "Morning brief" })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("keeps the details open after a failed request, and closes them when the next try starts", async () => {
    const runRoutineNow = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue({ runId: "run_1", status: "started" });
    const navigate = show({}, { runRoutineNow });
    fireEvent.click(await runNow());
    expect((await screen.findByRole("alert")).textContent).toMatch(/before you try again/);
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(await runNow());
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(navigate.mock.calls[0]?.[0].search).toEqual({ ...FILTERS, routine: undefined, rbot: undefined });
  });

  it("sends one request for two clicks", async () => {
    let answer!: (value: object) => void;
    const runRoutineNow = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const navigate = show({}, { runRoutineNow });
    const button = await runNow();
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(runRoutineNow).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    await act(async () => answer({ runId: "run_1", status: "started" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  });
});

describe("Removed Routine", () => {
  const gone = async () => Promise.reject(new ApiError(404, "not_found", "Not found"));

  it("opens the removed page, and Back to routines opens the current week", async () => {
    const navigate = show({}, { getRoutine: gone });
    expect(await screen.findByText("Routine no longer available")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to routines" }));
    expect(navigate.mock.calls[0]?.[0].search).toEqual({
      bot: BOT.slug,
      week: undefined,
      day: undefined,
      routine: undefined,
      rbot: undefined,
    });
  });

  it("opens the removed page when Run now finds that the Routine is gone", async () => {
    const getRoutine = vi
      .fn()
      .mockResolvedValueOnce({ routine: ROUTINE, runs: [], missed: [] })
      .mockImplementation(gone);
    show({}, { getRoutine, runRoutineNow: gone });
    fireEvent.click(await runNow());
    expect(await screen.findByText("Routine no longer available")).toBeTruthy();
  });
});
