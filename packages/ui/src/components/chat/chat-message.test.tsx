// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { ChatMessage } from "./chat-message.web";

afterEach(cleanup);

it("shows only the header when a Bot message has cards and no text", () => {
  const header = { name: "Research Bot", character: "research-bot" as const };
  const { container } = render(<ChatMessage sender="bot" text="" header={header} />);
  expect(screen.getByText("Research Bot")).toBeTruthy();
  expect(container.querySelector('[data-slot="bubble-content"]')).toBeNull();
});
