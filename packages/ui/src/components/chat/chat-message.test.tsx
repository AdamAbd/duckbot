// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { ChatMessage, MessageAttachment } from "./chat-message.web";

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

it("shows only the header when a Bot message has cards and no text", () => {
  const header = { name: "Research Bot", character: "research-bot" as const };
  const { container } = render(<ChatMessage sender="bot" text="" header={header} />);
  expect(screen.getByText("Research Bot")).toBeTruthy();
  expect(container.querySelector('[data-slot="bubble-content"]')).toBeNull();
});
