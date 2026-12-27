// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { AgendaRow, AgendaSection } = await import("./routines.native");
const { TopBar } = await import("../shell/top-bar.native");

afterEach(cleanup);

it("puts the rows of one day in one card with a line between them", () => {
  const open = vi.fn();
  const { container } = render(
    <AgendaSection label="Paused" count={2} hint="To resume a Routine, ask its Bot in chat.">
      <AgendaRow title="Weekly report" bot="Chief of Staff" character="chief-of-staff" onSelect={open} />
      <AgendaRow separator time="14:00" title="Repo watcher" bot="Code Bot" character="code-bot" detail="Every day" />
    </AgendaSection>,
  );
  const cards = container.querySelectorAll('[data-slot="agenda-card"]');
  expect(cards).toHaveLength(1);
  expect(cards[0]!.querySelectorAll('[data-slot="agenda-separator"]')).toHaveLength(1);
  expect(screen.getByText("Code Bot · Every day")).toBeTruthy();
  expect(screen.getByText("To resume a Routine, ask its Bot in chat.")).toBeTruthy();
  fireEvent.click(screen.getByText("Weekly report"));
  expect(open).toHaveBeenCalledOnce();
});

it("shows a section without rows without a card", () => {
  const { container } = render(<AgendaSection label="Today" hint="Nothing planned" />);
  expect(screen.getByText("Nothing planned")).toBeTruthy();
  expect(container.querySelector('[data-slot="agenda-card"]')).toBeNull();
});

it("shows the page title in the Top Bar", () => {
  render(<TopBar title="Routines" />);
  expect(screen.getByRole("heading").textContent).toBe("Routines");
});
