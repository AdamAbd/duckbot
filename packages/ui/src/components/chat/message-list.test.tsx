// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { MessageList } from "./message-list.web";

afterEach(cleanup);

it("follows new turns to the end without reserving space below the reply", async () => {
  const history = [{ id: "old", node: "History" }];
  const { rerender } = render(<MessageList label="Chat" items={history} />);
  const viewport = screen.getByRole("region", { name: "Chat" });
  const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
    viewport.scrollTop = top ?? 0;
  });
  Object.defineProperties(viewport, {
    clientHeight: { value: 400 },
    scrollHeight: { get: () => 400 + viewport.querySelectorAll("[data-message-id]").length * 80 },
    scrollTo: { value: scrollTo },
  });
  const sent = [...history, { id: "user", node: "Hello" }];
  rerender(<MessageList label="Chat" items={sent} />);
  await waitFor(() => expect(viewport.scrollTop).toBe(160));
  rerender(<MessageList label="Chat" items={[...sent, { id: "reply", node: "Hi" }]} />);
  await waitFor(() => expect(viewport.scrollTop).toBe(240));
  expect(viewport.querySelector("[data-message-scroller-spacer]")?.hasAttribute("hidden")).toBe(true);
});
