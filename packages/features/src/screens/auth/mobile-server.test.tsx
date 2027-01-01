// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { stubDom } from "../settings/test-utils";
import { MobileServer } from "./mobile-server";

beforeAll(stubDom);
afterEach(cleanup);

function open(probe: React.ComponentProps<typeof MobileServer>["probe"]) {
  const select = vi.fn(async () => {});
  render(
    <MobileServer
      disabled={false}
      current="https://a.test"
      defaultServer="https://a.test"
      probe={probe}
      select={select}
    />,
  );
  fireEvent.click(screen.getByText("Use your own server"));
  fireEvent.click(screen.getByText("Type an address"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "https://B.test/" } });
  fireEvent.click(screen.getByText("Check"));
  return select;
}

it("shows the checked origin and version before switching", async () => {
  const select = open(async () => ({ version: "1.4.0" }));
  expect(await screen.findByText("https://b.test")).toBeTruthy();
  expect(screen.getByText("Duck Bot 1.4.0")).toBeTruthy();
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Use this server"));
  expect(select).toHaveBeenCalledExactlyOnceWith("https://b.test");
});

it("cancels the probe without changing the server", () => {
  let request: AbortSignal | undefined;
  const select = open((_, signal) => {
    request = signal;
    return new Promise((resolve) => signal.addEventListener("abort", () => resolve({ error: "No answer" })));
  });
  fireEvent.click(screen.getByText("Cancel"));
  expect(request?.aborted).toBe(true);
  expect(select).not.toHaveBeenCalled();
});
