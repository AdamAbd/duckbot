// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { DetailDialog } = await import("./detail-dialog.native");

afterEach(cleanup);

it("shows the title, the content and the main action first, and closes from outside", () => {
  const onOpenChange = vi.fn();
  render(
    <DetailDialog
      open
      onOpenChange={onOpenChange}
      title="Morning brief"
      description="Every weekday at 09:00"
      primaryAction={<button>Run now</button>}
      secondaryAction={<button>Open chat</button>}
    >
      <span>Next Run</span>
    </DetailDialog>,
  );
  for (const text of ["Morning brief", "Every weekday at 09:00", "Next Run"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getAllByRole("button").map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual([
    "Close",
    "Run now",
    "Open chat",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
