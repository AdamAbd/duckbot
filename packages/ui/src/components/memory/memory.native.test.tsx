// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));
vi.mock("@rn-primitives/radio-group", () => ({}));

const { ActivityLogRow, DreamingDiffCard } = await import("./memory.native");

afterEach(cleanup);

it("shows the count, one Undo for each change, and the error of a failed Undo", () => {
  const onUndo = vi.fn();
  const changes = [
    { id: "a", kind: "added" as const, text: "Likes tea" },
    { id: "b", kind: "removed" as const, text: "Old phone number" },
  ];
  render(<DreamingDiffCard count={2} changes={changes} error="Could not undo." onUndo={onUndo} />);
  expect(screen.getByText("2 changes")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Could not undo.");
  fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[1]!);
  expect(onUndo).toHaveBeenCalledWith("b");
});

it("shows an event with its time, and orange only while it waits", () => {
  const row = { kind: "approval" as const, time: "09:12", title: "Asked to send a reply" };
  const { rerender } = render(<ActivityLogRow {...row} detail="Needs your Approval" waiting />);
  expect(screen.getByText("09:12")).toBeTruthy();
  expect(screen.getByText("Needs your Approval").className).toContain("text-warning");
  rerender(<ActivityLogRow {...row} detail="Approved" />);
  expect(screen.getByText("Approved").className).not.toContain("text-warning");
});
