// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { WorkStep } from "./model";
import { WorkedTrace } from "./worked-trace";

afterEach(cleanup);

const steps: WorkStep[] = [
  {
    id: "1",
    label: "Checked Gmail",
    status: "done",
    thinkingBefore: "Start with the inbox.",
    input: "{}",
    output: "3",
  },
  { id: "2", label: "Read the thread with Dana", status: "done" },
];

describe("WorkedTrace", () => {
  it("Working shows only the step and time, never thinking text", () => {
    render(
      <WorkedTrace
        state="working"
        elapsedMs={12_000}
        steps={[{ id: "1", label: "Checking Gmail", status: "running", thinkingBefore: "secret plan" }]}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("Checking Gmail · 12s");
    expect(screen.queryByText("secret plan")).toBeNull();
  });

  it("Done folds to `Worked for …` and opens on click", () => {
    render(<WorkedTrace state="done" elapsedMs={72_000} steps={steps} />);
    const trigger = screen.getByRole("button", { name: /Worked for 1m 12s/ });
    expect(screen.queryByText("Read the thread with Dana")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByText("Read the thread with Dana")).toBeTruthy();
    expect(screen.queryByText("Start with the inbox.")).toBeNull();
  });

  it("Stopped shows `You stopped after …`", () => {
    render(<WorkedTrace state="stopped" elapsedMs={40_000} steps={steps} />);
    expect(screen.getByText("You stopped after 40s")).toBeTruthy();
  });

  it("Failed stays open and shows the failed step", () => {
    render(
      <WorkedTrace
        state="failed"
        elapsedMs={5_000}
        steps={[...steps, { id: "3", label: "Couldn't reach Notion", status: "error" }]}
      />,
    );
    expect(screen.getByText("Couldn't finish · 1 step failed")).toBeTruthy();
    expect(screen.getByText("Couldn't reach Notion")).toBeTruthy();
  });

  it("Advanced shows thinking text between steps", () => {
    render(<WorkedTrace state="done" mode="advanced" defaultOpen elapsedMs={72_000} steps={steps} />);
    expect(screen.getByText("Start with the inbox.")).toBeTruthy();
  });
});
