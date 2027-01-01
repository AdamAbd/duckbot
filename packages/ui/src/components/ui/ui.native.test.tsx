// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// Its ES module does not load in Node.
vi.mock("@rn-primitives/separator", () => ({ Root: () => null }));

const { cn } = await import("../../lib/rn");
const { Alert, AlertTitle, AlertDescription } = await import("./alert.native");
const { Card, CardContent, CardFooter } = await import("./card.native");
const { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } = await import("./select.native");
const { Questionnaire, QuestionnaireItem, QuestionnaireTitle, QuestionnaireChoices, QuestionnaireChoice } =
  await import("./questionnaire.native");
const { Tooltip, TooltipTrigger, TooltipContent } = await import("./tooltip.native");
const { Input } = await import("./input.native");
const { TaskBoard, BoardColumn } = await import("../tasks/tasks.native");
const { AppShell } = await import("../shell/app-shell.native");

afterEach(cleanup);

it("passes the final model ID to the shared blur handler", () => {
  const onBlur = vi.fn();
  render(<Input onBlur={onBlur} />);
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "sample-model" } });
  fireEvent.blur(field);
  expect(onBlur).toHaveBeenCalledWith(expect.objectContaining({ currentTarget: { value: "sample-model" } }));
});
it("keeps the last Task column in the horizontal scroll area", () => {
  render(
    <TaskBoard>
      <BoardColumn label="To do">First</BoardColumn>
      <BoardColumn label="Done">Last</BoardColumn>
    </TaskBoard>,
  );
  const scroll = screen.getByText("First").closest('[data-horizontal="true"]');
  expect(scroll?.contains(screen.getByText("Last"))).toBe(true);
});

/** Fails the test on React's "Maximum update depth exceeded" (logged, not thrown, from effects). */
function noUpdateLoop(run: () => void) {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    run();
    const loops = error.mock.calls.filter((c) => String(c[0]).includes("Maximum update depth"));
    expect(loops).toEqual([]);
  } finally {
    error.mockRestore();
  }
}

describe("native ui fixes (device sweep)", () => {
  it("cn keeps only the last radius per side (tailwind-merge skips the custom radius tokens)", () => {
    expect(cn("rounded-surface", "rounded-control")).toBe("rounded-control");
    expect(cn("rounded-none border-0", "rounded-surface")).toBe("border-0 rounded-surface");
    expect(cn("rounded-t-surface", "rounded-control")).toBe("rounded-t-surface rounded-control");
  });

  it("Alert stacks title and description in one column beside the icon", () => {
    render(
      <Alert variant="destructive">
        <span data-testid="icon" />
        <AlertTitle>Your model key was rejected</AlertTitle>
        <AlertDescription>Update it in Settings.</AlertDescription>
        <button type="button">Open Settings</button>
      </Alert>,
    );
    const title = screen.getByText("Your model key was rejected");
    const description = screen.getByText("Update it in Settings.");
    const column = title.closest("div")!;
    expect(column.contains(description)).toBe(true);
    expect(column.contains(screen.getByTestId("icon"))).toBe(false);
    expect(column.contains(screen.getByRole("button"))).toBe(true);
    expect(title.className).toContain("text-destructive");
    expect(description.className).not.toContain("text-destructive");
  });

  it("Card drops its bottom padding when a footer is the edge", () => {
    const { container, rerender } = render(
      <Card>
        <CardContent>Body</CardContent>
        <CardFooter>Edit</CardFooter>
      </Card>,
    );
    expect((container.firstChild as HTMLElement).className).toContain("pb-0");
    rerender(
      <Card>
        <CardContent>Body</CardContent>
      </Card>,
    );
    expect((container.firstChild as HTMLElement).className).not.toContain("pb-0");
  });

  it("Select shows the picked item's label without an update loop; the 32 px trigger has no vertical padding", () => {
    noUpdateLoop(() => {
      render(
        <Select defaultValue="jkt">
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="jkt">Jakarta (GMT+7)</SelectItem>
            <SelectItem value="sgp">Singapore (GMT+8)</SelectItem>
          </SelectContent>
        </Select>,
      );
    });
    // First match is the trigger's value (closed items still render so they can register their labels).
    const label = screen.getAllByText("Jakarta (GMT+7)")[0]!;
    expect(label.parentElement!.className).toContain("py-0");
  });

  it("Questionnaire registers its items without an update loop", () => {
    noUpdateLoop(() => {
      render(
        <Questionnaire>
          <QuestionnaireItem name="days" multiple>
            <QuestionnaireTitle>Which days work?</QuestionnaireTitle>
            <QuestionnaireChoices>
              <QuestionnaireChoice value="thu">Thursday</QuestionnaireChoice>
            </QuestionnaireChoices>
          </QuestionnaireItem>
          <QuestionnaireItem name="room">
            <QuestionnaireTitle>Which room?</QuestionnaireTitle>
          </QuestionnaireItem>
        </Questionnaire>,
      );
    });
    expect(screen.getByText("Which days work?")).toBeTruthy();
  });

  it("Tooltip hands the long press to a pressable child (an outer Pressable never gets the touch)", () => {
    let probe: { onLongPress?: () => void } = {};
    function Probe(props: { onLongPress?: () => void; children?: React.ReactNode }) {
      probe = props;
      return <div>{props.children}</div>;
    }
    const { container } = render(
      <Tooltip>
        <TooltipTrigger>
          <Probe>Tooltip (hold)</Probe>
        </TooltipTrigger>
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>,
    );
    expect(typeof probe.onLongPress).toBe("function");
    expect(container.querySelector("button")).toBeNull();
  });

  it("AppShell gives the right panel its own safe-area container outside the padded shell", () => {
    render(
      <AppShell sidebar={null} rightPanel={<span>Thread</span>}>
        <span>Chat</span>
      </AppShell>,
    );
    const panel = screen.getByText("Thread").closest(".absolute") as HTMLElement;
    expect(panel.className).toContain("inset-0");
    expect(panel.contains(screen.getByText("Chat"))).toBe(false);
  });
});

it("marks the current menu option and gives the trigger its setting name", async () => {
  render(
    <Select defaultValue="20">
      <SelectTrigger aria-label="Weekly limit">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="20">20% left</SelectItem>
        <SelectItem value="10">10% left</SelectItem>
      </SelectContent>
    </Select>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Weekly limit" }));
  const current = await screen.findByRole("option", { name: "20% left", selected: true });
  expect(current.className).toContain("bg-track");
  expect(current.className).toContain("min-h-12");
});

it("keeps the empty state description two dp below its title", async () => {
  const { InlineEmpty } = await import("../page/inline-empty.native");
  render(<InlineEmpty title="No runs yet" description="Runs from the last 7 days show here." />);
  expect(screen.getByText("No runs yet").parentElement!.className).toContain("gap-0.5");
});
