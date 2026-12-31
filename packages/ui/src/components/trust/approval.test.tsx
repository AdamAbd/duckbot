// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ApprovalCard, DockedApproval } from "./approval";

afterEach(cleanup);

const props = {
  title: "Send reply to Dana Lee",
  description: "Gmail · dana@example.com",
  details: [{ label: "Subject", value: "Re: Launch" }],
};

describe("ApprovalCard", () => {
  it("shows a whole command, reachable by keyboard, and answers for one call only", () => {
    const value = `echo ${"x".repeat(9000)}\necho the-end`;
    render(<ApprovalCard {...props} details={[{ label: "Command", value, code: true }]} status="pending" />);
    const code = screen.getByRole("region", { name: "Command" });
    expect(code.textContent).toBe(value);
    expect(code.tabIndex).toBe(0);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Approve", "Deny"]);
  });

  it("never shows `Approved` from a local click: status comes from props", () => {
    const onApprove = vi.fn();
    render(<ApprovalCard {...props} status="pending" onApprove={onApprove} onDeny={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/approved/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("shows a spinner line while the server answers, without buttons", () => {
    render(<ApprovalCard {...props} status="approving" />);
    expect(screen.getByRole("status").textContent).toContain("Approving…");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/^approved/i)).toBeNull();
  });

  it("expired shows the badge and no actions", () => {
    render(<ApprovalCard {...props} status="expired" />);
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.getByText("No answer in 24 hours, so the action did not run.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

it("shows its orange status until the User answers, and an error with the buttons", () => {
  const { rerender } = render(<ApprovalCard {...props} status="pending" error="Try again." />);
  expect(screen.getByText("Needs your Approval").className).toContain("text-warning");
  expect(screen.getByRole("alert").textContent).toBe("Try again.");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Approve", "Deny"]);
  for (const status of ["denying", "expired"] as const) {
    rerender(<ApprovalCard {...props} status={status} />);
    expect(screen.queryByText("Needs your Approval")).toBeNull();
  }
});

it("the docked card has Approve, Deny, its status, and a way to all values", () => {
  const onShow = vi.fn();
  render(
    <DockedApproval meta="1 of 2" title="T" description="D" onShow={onShow} onApprove={() => {}} onDeny={() => {}} />,
  );
  expect(screen.getByText("Needs your Approval · 1 of 2").className).toContain("text-warning");
  const labels = screen.getAllByRole("button").map((b) => b.textContent);
  expect(labels).toEqual(["T", "Show all values", "Approve", "Deny"]);
  fireEvent.click(screen.getByRole("button", { name: "Show all values" }));
  expect(onShow).toHaveBeenCalledTimes(1);
});

it("the docked card offers Show when the User must read the card first", () => {
  const onShow = vi.fn();
  render(<DockedApproval meta="1 of 1" title="Create a Routine" description="" onShow={onShow} onDeny={() => {}} />);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(onShow).toHaveBeenCalledTimes(1);
});

it("frames the request and puts the status beside the title before the input values", () => {
  const { container } = render(
    <ApprovalCard
      title="Send reply"
      description="From Gmail"
      status="pending"
      details={[{ label: "Subject", value: "Launch" }]}
    />,
  );
  const frame = container.querySelector(".bg-subtle");
  expect(frame?.classList.contains("rounded-2xl")).toBe(true);
  expect(frame?.classList.contains("rounded-surface")).toBe(false);
  expect(frame?.textContent).toContain("Send replyNeeds your Approval");
  expect(frame?.querySelector(".bg-raised")?.textContent).toBe("Subject: Launch");
});
