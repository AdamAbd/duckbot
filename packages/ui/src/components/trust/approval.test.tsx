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
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Deny", "Approve"]);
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
    expect(screen.getByText("No answer in 24 hours, so nothing was sent.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

it("the docked card offers Show when the User must read the card first", () => {
  const onShow = vi.fn();
  render(<DockedApproval meta="1 of 1" title="Create a Routine" description="" onShow={onShow} onDeny={() => {}} />);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(onShow).toHaveBeenCalledTimes(1);
});
