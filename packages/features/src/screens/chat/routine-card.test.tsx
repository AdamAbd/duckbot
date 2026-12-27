// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import type { Approval } from "@duckbot/domain";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient, stubDom } from "../settings/test-utils";
import { ApprovalBlock, useApprovalActions } from "./approval-block";

beforeAll(stubDom);
afterEach(cleanup);

/** Berlin changes its clocks on 28 March 2027 at 02:00. */
const NOW = Date.parse("2027-03-26T12:00:00Z");
const watchUrl = `https://example.org/${"long/".repeat(80)}end`;
const approval: Approval = {
  id: "apr_1",
  botId: "bot_1",
  threadId: "main",
  runId: "run_1",
  toolName: "create_routine",
  actionClass: "read",
  summary: "Create a Routine: Morning brief",
  input: {
    title: "Morning brief",
    prompt: "Email and calendar",
    schedule: "0 8 * * 1-5",
    timezone: "Europe/Berlin",
    execution: "cloud",
    watchUrl,
    choices: [
      { schedule: "0 8 * * 1-5", timezone: "Europe/Berlin", note: "Before your first meeting" },
      { schedule: "0 7 * * *", timezone: "Asia/Jakarta" },
      { schedule: "0 7 * * *", timezone: "Europe/Berlin" },
    ],
  },
  inputHash: "h",
  kind: "server-tool-approval",
  status: "pending",
  createdAt: new Date(NOW).toISOString(),
  expiresAt: new Date(NOW + 86_400_000).toISOString(),
  resolvedAt: null,
};
const routine = {
  id: "rtn_1",
  title: "Morning brief",
  schedule: "0 7 * * *",
  timezone: "Asia/Jakarta",
  status: "active",
  execution: "cloud",
  watch: { kind: "url-hash", target: watchUrl, lastHash: null },
  nextRunAt: "2027-03-27T00:00:00.000Z",
};

function Card({ item }: { item: Approval }) {
  const actions = useApprovalActions("chief");
  return (
    <ApprovalBlock
      bot="chief"
      approval={item}
      botName="Chief of Staff"
      busy={actions.busy[item.id] ?? null}
      error={actions.errors[item.id] ?? null}
      onAnswer={(approved, answer) => actions.answer(item.id, approved, answer)}
      now={NOW}
    />
  );
}
function show(item: Approval, methods: Parameters<typeof fakeClient>[0]) {
  const navigate = vi.fn();
  const client = fakeClient(methods);
  render(
    <Providers client={client}>
      <NavigationProvider value={{ pathname: "/chat/chief", search: {}, hash: "", navigate, back: vi.fn() }}>
        <Card item={item} />
      </NavigationProvider>
    </Providers>,
  );
  return navigate;
}
const text = () => document.body.textContent;

it("shows all values, and the next local time and timezone of the selected time", () => {
  show(approval, {});
  for (const value of [
    "Email and calendar",
    "Every day at 07:00 · Asia/Jakarta",
    "Before your first meeting",
    "Runs on: Cloud",
    watchUrl,
  ])
    expect(text()).toContain(value);
  // Friday 13:00 in Berlin: the next weekday is after the change to summer time.
  expect(text()).toContain("Next Run: Mon 29 Mar, 08:00 · Europe/Berlin (GMT+2)");
  fireEvent.click(screen.getAllByRole("radio")[1]!);
  expect(text()).toContain("Next Run: Sat 27 Mar, 07:00 · Asia/Jakarta (GMT+7)");
  fireEvent.click(screen.getAllByRole("radio")[2]!);
  expect(text()).toContain("Next Run: Sat 27 Mar, 07:00 · Europe/Berlin (GMT+1)");
});

it("sends the selected time one time for two clicks", async () => {
  let done!: (value: unknown) => void;
  const resolveApproval = vi.fn(() => new Promise((resolve) => (done = resolve)));
  show(approval, { resolveApproval });
  fireEvent.click(screen.getAllByRole("radio")[1]!);
  const create = screen.getByRole("button", { name: "Create routine" });
  fireEvent.click(create);
  fireEvent.click(create);
  await waitFor(() => expect(resolveApproval).toHaveBeenCalledTimes(1));
  expect(resolveApproval).toHaveBeenCalledWith(
    "chief",
    "apr_1",
    expect.objectContaining({ approved: true, choice: 1 }),
  );
  expect(text()).toContain("Creating…");
  expect(screen.queryByRole("button")).toBeNull();
  await act(async () => done({}));
});

it("shows an error on the card, keeps the choice, and lets the User try again", async () => {
  const limit = "A Bot can have at most 20 routines";
  const resolveApproval = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(409, "conflict", limit))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({});
  show(approval, { resolveApproval });
  fireEvent.click(screen.getAllByRole("radio")[1]!);
  for (const message of [limit, "Could not confirm that the Routine was created. Try again."]) {
    fireEvent.click(await screen.findByRole("button", { name: "Create routine" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(message));
    expect(screen.getAllByRole("radio")[1]!.getAttribute("aria-checked")).toBe("true");
  }
  fireEvent.click(await screen.findByRole("button", { name: "Create routine" }));
  await waitFor(() => expect(resolveApproval).toHaveBeenCalledTimes(3));
  expect(resolveApproval).toHaveBeenLastCalledWith("chief", "apr_1", expect.objectContaining({ choice: 1 }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("Not now creates nothing", async () => {
  const resolveApproval = vi.fn().mockResolvedValue({});
  show(approval, { resolveApproval });
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() =>
    expect(resolveApproval).toHaveBeenCalledWith("chief", "apr_1", expect.objectContaining({ approved: false })),
  );
});

it("shows the created Routine from the server, also after a reload", async () => {
  const getRoutine = vi.fn().mockResolvedValue({ routine, runs: [], missed: [] });
  const navigate = show({ ...approval, status: "approved" }, { getRoutine });
  await waitFor(() => expect(text()).toContain("Next Run: Sat 27 Mar, 07:00 · Asia/Jakarta (GMT+7)"));
  expect(getRoutine).toHaveBeenCalledWith("chief", "rtn_1");
  expect(text()).toContain("Routine created");
  expect(text()).toContain("Every day at 07:00 · Asia/Jakarta");
  expect(text()).toContain(watchUrl);
  expect(screen.queryByRole("button", { name: "Create routine" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open routine" }));
  expect(navigate).toHaveBeenCalledWith("/routines?routine=rtn_1&rbot=chief");
});

it("says when the created Routine is gone, when the card expired, and when the User refused it", async () => {
  const getRoutine = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "Routine not found"));
  show({ ...approval, status: "approved" }, { getRoutine });
  expect(await screen.findByText("This Routine is no longer available.")).toBeTruthy();
  cleanup();
  show({ ...approval, expiresAt: new Date(NOW).toISOString() }, {});
  expect(text()).toContain("No answer in 24 hours, so no Routine was created.");
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  show({ ...approval, status: "denied" }, {});
  expect(text()).toContain("No Routine was created");
});
