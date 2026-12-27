// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { WorkStep } from "./model";
import { CodingAgentRun } from "../run/run.web";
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
  it("keeps the agent steps and output under one toggle from start to failure", () => {
    const props = {
      agent: { name: "Codex", logo: "codex" as const },
      elapsedMs: 3000,
      output: ["Checking dependencies"],
    };
    const { rerender } = render(
      <CodingAgentRun
        {...props}
        state="working"
        steps={[...steps, { id: "3", label: "Running tests", status: "running" }]}
      />,
    );
    const toggle = screen.getByRole("button", { name: /Running tests/ });
    expect(screen.queryByText("Checking dependencies")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("Checking dependencies")).toBeTruthy();
    expect(screen.getByText("Checked Gmail")).toBeTruthy();
    rerender(
      <CodingAgentRun
        {...props}
        state="failed"
        steps={[...steps, { id: "3", label: "Running tests", status: "error" }]}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /1 step failed/ }));
    expect(screen.queryByText("Checking dependencies")).toBeNull();
    expect(screen.getByText("Running tests")).toBeTruthy();
  });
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

  it("opens when a step fails while the row shows, until the User folds it", () => {
    const { rerender } = render(<WorkedTrace state="working" elapsedMs={1_000} steps={steps} />);
    rerender(
      <WorkedTrace
        state="failed"
        elapsedMs={5_000}
        steps={[...steps, { id: "3", label: "Couldn't reach Notion", status: "error" }]}
      />,
    );
    expect(screen.getByText("Checked Gmail")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /1 step failed/ }));
    expect(screen.queryByText("Checked Gmail")).toBeNull();
    expect(screen.getByText("Couldn't reach Notion")).toBeTruthy();
  });

  it("hides only the row of a Coding Agent, and opens it on request", () => {
    const props = { agent: { name: "Codex", logo: "codex" as const }, state: "done" as const, steps, elapsedMs: 3000 };
    const { rerender } = render(<CodingAgentRun {...props} place="MacBook Pro · ~/Code" traceDisplay="hidden" />);
    expect(screen.queryByText(/Worked for/)).toBeNull();
    expect(screen.getByText("MacBook Pro · ~/Code")).toBeTruthy();
    rerender(<CodingAgentRun {...props} place="MacBook Pro · ~/Code" traceDisplay="open" />);
    expect(screen.getByText("Worked for 3s")).toBeTruthy();
    expect(screen.getByText("Checked Gmail")).toBeTruthy();
  });

  it("Advanced shows thinking text between steps", () => {
    render(<WorkedTrace state="done" mode="advanced" defaultOpen elapsedMs={72_000} steps={steps} />);
    expect(screen.getByText("Start with the inbox.")).toBeTruthy();
  });
});
