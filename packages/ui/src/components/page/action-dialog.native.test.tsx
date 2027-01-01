// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { ActionDialog } = await import("./action-dialog.native");

afterEach(cleanup);

const names = () => screen.getAllByRole("button").map((b) => b.textContent || b.getAttribute("aria-label"));

it("shows the title, the content and the main action first, has no ×, and closes from outside", () => {
  const onOpenChange = vi.fn();
  const onAction = vi.fn();
  render(
    <ActionDialog
      open
      onOpenChange={onOpenChange}
      title="Morning brief"
      description="Every weekday at 09:00"
      error="Could not start."
      primaryAction={{ label: "Run now", onAction }}
    >
      <span>Next Run</span>
    </ActionDialog>,
  );
  for (const text of ["Morning brief", "Every weekday at 09:00", "Next Run", "Could not start."])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Morning brief" })).toBeTruthy();
  // `Close` is the page behind the drawer.
  expect(names()).toEqual(["Close", "Run now", "Cancel"]);
  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  expect(onAction).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onOpenChange.mock.calls).toEqual([[false], [false]]);
});

it("waits for the answer while the main action shows Loading", () => {
  const onOpenChange = vi.fn();
  render(
    <ActionDialog
      open
      danger
      onOpenChange={onOpenChange}
      title="Delete Bot?"
      primaryAction={{ label: "Delete", loading: true, onAction: () => {} }}
    />,
  );
  expect(screen.getByRole("button", { name: "Close" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: /Delete/ }).getAttribute("aria-busy")).toBe("true");
  for (const button of screen.getAllByRole("button")) fireEvent.click(button);
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("keeps the warning under the title beside a Bot avatar", () => {
  render(
    <ActionDialog
      open
      onOpenChange={vi.fn()}
      media={<span>Bot</span>}
      title="Delete Bot?"
      description="You can't undo this."
    />,
  );
  const title = screen.getByRole("heading", { name: "Delete Bot?" });
  expect(title.parentElement).toBe(screen.getByText("You can't undo this.").parentElement);
  expect(title.parentElement?.contains(screen.getByText("Bot"))).toBe(false);
  expect(title.parentElement?.parentElement?.classList.contains("gap-3")).toBe(true);
  expect(title.parentElement?.classList.contains("gap-1")).toBe(false);
});
