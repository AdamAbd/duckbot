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

it("tints the Bot bubble only with a Bot Tint, and never the User bubble", () => {
  const { container } = render(
    <>
      <ChatMessage sender="bot" text="Tinted" tint="blue" />
      <ChatMessage sender="bot" text="Grey" />
      <ChatMessage sender="user" text="Mine" tint="blue" />
    </>,
  );
  const [tinted, grey, mine] = [...container.querySelectorAll('[data-slot="bubble"]')].map((b) => b.className);
  expect(tinted).toContain("bg-tint-blue");
  expect(tinted).not.toContain("bubble-content]:bg-secondary");
  expect(grey).toContain("bubble-content]:bg-secondary");
  expect(grey).not.toContain("bg-tint");
  expect(mine).not.toContain("bg-tint");
});
