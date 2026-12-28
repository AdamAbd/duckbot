// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", async () => {
  const mock = await import("../../test/rn-mock.native");
  return {
    ...mock,
    Pressable: ({ hitSlop, ...props }: Record<string, unknown>) => (
      <mock.Pressable {...props} data-slop={JSON.stringify(hitSlop)} />
    ),
  };
});
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// Its ES module does not load in Node.
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));

const { AccessibilityInfo } = await import("../../test/rn-mock.native");
const { BoardColumn, TaskBoard, TaskStatusSelect } = await import("./tasks.native");

afterEach(cleanup);

const board = (column: number, onColumnChange = vi.fn()) => (
  <TaskBoard column={column} onColumnChange={onColumnChange}>
    <BoardColumn label="To do" count={1}>
      First
    </BoardColumn>
    <BoardColumn label="Blocked" count={0} />
    <BoardColumn label="Done" count={2}>
      Last
    </BoardColumn>
  </TaskBoard>
);

it("each column has the width of the page, and only the visible one is for a screen reader", () => {
  render(board(1));
  const pages = [...screen.getByTestId("pager").firstElementChild!.children] as HTMLElement[];
  expect(pages.map((p) => p.style.width)).toEqual(["390px", "390px", "390px"]);
  expect(pages.map((p) => p.getAttribute("aria-hidden"))).toEqual(["true", "false", "true"]);
  expect(pages[1]!.textContent).toContain("No tasks in this column.");
});

it("the buttons change the column, stop at the ends, and have a touch area of 48", async () => {
  const change = vi.fn();
  const speak = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
  const { rerender } = render(board(0, change));
  expect(speak).not.toHaveBeenCalled();
  const [previous, next] = ["Previous column", "Next column"].map((name) => screen.getByLabelText(name));
  expect(previous!.hasAttribute("disabled")).toBe(true);
  fireEvent.click(next!);
  expect(change).toHaveBeenCalledExactlyOnceWith(1);
  const slop = JSON.parse(next!.dataset["slop"]!) as Record<string, number>;
  expect(next!.className).toContain("size-8");
  for (const side of ["top", "right", "bottom", "left"]) expect(slop[side]).toBeGreaterThanOrEqual(8);
  await act(async () => rerender(board(2, change)));
  expect(screen.getByLabelText("Next column").hasAttribute("disabled")).toBe(true);
  expect(speak.mock.calls).toEqual([["Done, column 3 of 3, 2 Tasks"]]);
  expect(screen.getByRole("heading").getAttribute("aria-label")).toBe("Done, column 3 of 3, 2 Tasks");
  expect(screen.getByTestId("pager").scrollLeft).toBe(780);
});

it("a swipe that returns to the same column changes nothing", () => {
  const change = vi.fn();
  render(board(1, change));
  const pager = screen.getByTestId("pager");
  // The finger is between two columns, and then goes back.
  for (const x of [600, 390]) {
    pager.scrollLeft = x;
    fireEvent.scroll(pager);
  }
  expect(change).not.toHaveBeenCalled();
  pager.scrollLeft = 0;
  fireEvent.scroll(pager);
  expect(change).toHaveBeenCalledExactlyOnceWith(0);
});

it("Android Back closes the status drawer and does not change the status", () => {
  const change = vi.fn();
  const options = [
    { value: "todo", label: "To do" },
    { value: "done", label: "Done" },
  ];
  render(<TaskStatusSelect title="Renew domain" options={options} value="todo" onValueChange={change} />);
  fireEvent.click(screen.getByLabelText("Status, To do"));
  expect(screen.getAllByRole("radio").map((r) => r.className.includes("min-h-12"))).toEqual([true, true]);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});
