// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { MessageAttachment } from "./chat-message.web";

afterEach(cleanup);

const file = { id: "a", kind: "file" as const, name: "plan.txt", meta: "4 KB" };

it("shows the state of a sent file instead of its size", () => {
  const { rerender } = render(<MessageAttachment attachment={file} />);
  expect(screen.getByText("4 KB")).toBeTruthy();
  rerender(<MessageAttachment attachment={{ ...file, state: "missing" }} />);
  expect(screen.getByText("Not available")).toBeTruthy();
  rerender(<MessageAttachment attachment={{ ...file, state: "partial" }} />);
  expect(screen.getByText("Read in part")).toBeTruthy();
  expect(screen.queryByText("4 KB")).toBeNull();
});
